-- 005 · Clientes y cuentas por cobrar (ventas a crédito / fiado)
-- Correr DESPUÉS de 001, 002, 003 y 004.

-- ---------- Clientes ----------
create table customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  address text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
-- Un teléfono no se puede repetir (ignorando los vacíos)
create unique index customers_phone_key on customers (phone) where phone is not null and phone <> '';

alter table orders add column customer_id uuid references customers(id);
create index on orders (customer_id);

-- ---------- Abonos ----------
create table customer_payments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id),
  amount numeric(10,2) not null check (amount > 0),
  method text not null check (method in ('efectivo', 'transferencia')),
  notes text,
  cash_session_id uuid references cash_sessions(id),
  created_at timestamptz not null default now()
);
create index on customer_payments (customer_id);

-- Seguridad: mismo esquema de un solo usuario autenticado
alter table customers enable row level security;
alter table customer_payments enable row level security;
create policy "solo_autenticado" on customers for all to authenticated using (true) with check (true);
create policy "solo_autenticado" on customer_payments for all to authenticated using (true) with check (true);

-- ---------- Saldo ----------
-- Saldo = ventas a crédito (sin pedidos cancelados) − abonos
create or replace function fn_customer_balance(p_customer uuid) returns numeric
language sql stable as $$
  select
    coalesce((select sum(p.amount) from payments p join orders o on o.id = p.order_id
              where o.customer_id = p_customer and p.method = 'credito' and o.status <> 'cancelado'), 0)
    - coalesce((select sum(amount) from customer_payments where customer_id = p_customer), 0)
$$;

-- ---------- Abono: validaciones y efectivo a caja ----------
create or replace function trg_cpay_before_fn() returns trigger
language plpgsql as $$
declare v_balance numeric;
begin
  v_balance := fn_customer_balance(new.customer_id);
  if new.amount > v_balance + 0.005 then
    raise exception 'El abono es mayor que la deuda actual del cliente (%).', v_balance;
  end if;

  if new.method = 'efectivo' then
    new.cash_session_id := fn_open_session();
    if new.cash_session_id is null then
      raise exception 'No hay caja abierta. Abre la caja para recibir abonos en efectivo.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_cpay_before on customer_payments;
create trigger trg_cpay_before before insert on customer_payments
  for each row execute function trg_cpay_before_fn();

-- El abono en efectivo entra a la caja del día como "entrada"
create or replace function trg_cpay_after_fn() returns trigger
language plpgsql as $$
declare v_name text;
begin
  if new.method = 'efectivo' then
    select name into v_name from customers where id = new.customer_id;
    insert into cash_movements (cash_session_id, type, concept, amount, ref_type, ref_id)
    values (new.cash_session_id, 'entrada', 'Abono de ' || coalesce(v_name, 'cliente'),
            new.amount, 'customer_payment', new.id);
  end if;
  return new;
end $$;

drop trigger if exists trg_cpay_after on customer_payments;
create trigger trg_cpay_after after insert on customer_payments
  for each row execute function trg_cpay_after_fn();

-- Deshacer un abono también lo quita de la caja
create or replace function trg_cpay_delete_fn() returns trigger
language plpgsql as $$
begin
  delete from cash_movements where ref_type = 'customer_payment' and ref_id = old.id;
  return old;
end $$;

drop trigger if exists trg_cpay_delete on customer_payments;
create trigger trg_cpay_delete after delete on customer_payments
  for each row execute function trg_cpay_delete_fn();

-- ---------- Vistas ----------
create view v_customer_balances with (security_invoker = true) as
select c.id, c.name, c.phone, c.address, c.notes, c.is_active, c.created_at,
       coalesce(cr.total, 0) as credit_total,
       coalesce(pg.total, 0) as paid_total,
       coalesce(cr.total, 0) - coalesce(pg.total, 0) as balance,
       cr.last_credit, pg.last_payment
from customers c
left join (
  select o.customer_id, sum(p.amount) as total, max(o.created_at) as last_credit
  from payments p join orders o on o.id = p.order_id
  where p.method = 'credito' and o.status <> 'cancelado' and o.customer_id is not null
  group by o.customer_id
) cr on cr.customer_id = c.id
left join (
  select customer_id, sum(amount) as total, max(created_at) as last_payment
  from customer_payments group by customer_id
) pg on pg.customer_id = c.id;

-- Bitácora: cada compra a crédito (cargo) y cada abono
create view v_customer_ledger with (security_invoker = true) as
  select o.customer_id, o.id as ref_id, 'cargo'::text as kind, o.created_at as at,
         p.amount as amount,
         'Pedido #' || upper(left(o.id::text, 4)) as description
  from payments p join orders o on o.id = p.order_id
  where p.method = 'credito' and o.status <> 'cancelado' and o.customer_id is not null
  union all
  select customer_id, id, 'abono', created_at, amount,
         'Abono en ' || method || coalesce(' · ' || notes, '')
  from customer_payments;

-- ---------- Crear pedido: ahora guarda el cliente y exige uno si es a crédito ----------
create or replace function fn_create_order(p jsonb) returns uuid
language plpgsql as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_channel uuid := (p->>'channel_id')::uuid;
  v_customer uuid := nullif(p->>'customer_id', '')::uuid;
  v_total numeric := (p->>'total')::numeric;
  v_created timestamptz := coalesce((p->>'created_at')::timestamptz, now());
  v_status text := coalesce(p->>'status', 'en_preparacion');
  v_pct numeric; v_session uuid;
  it jsonb; m jsonb; pay jsonb;
begin
  if v_status not in ('en_preparacion', 'entregado') then
    raise exception 'Estado inicial no válido: %', v_status;
  end if;

  if exists (select 1 from orders where id = v_id) then return v_id; end if;

  if v_customer is null and exists (
    select 1 from jsonb_array_elements(coalesce(p->'payments', '[]'::jsonb)) x where x->>'method' = 'credito'
  ) then
    raise exception 'La venta a crédito requiere elegir un cliente.';
  end if;

  select commission_pct into v_pct from sales_channels where id = v_channel;
  select id into v_session from cash_sessions
   where opened_at <= v_created and (closed_at is null or closed_at >= v_created)
   order by opened_at desc limit 1;

  insert into orders (id, channel_id, customer_id, external_ref, status, customer_name, customer_phone,
    delivery_address, subtotal, discount, delivery_fee, total, platform_commission,
    notes, cash_session_id, created_at, ready_at, delivered_at)
  values (v_id, v_channel, v_customer, p->>'external_ref', v_status, p->>'customer_name', p->>'customer_phone',
    p->>'delivery_address', (p->>'subtotal')::numeric,
    coalesce((p->>'discount')::numeric, 0), coalesce((p->>'delivery_fee')::numeric, 0),
    v_total, round(v_total * coalesce(v_pct, 0) / 100, 2),
    p->>'notes', v_session, v_created,
    case when v_status = 'entregado' then v_created end,
    case when v_status = 'entregado' then v_created end);

  for it in select value from jsonb_array_elements(p->'items') loop
    insert into order_items (id, order_id, parent_item_id, variant_id, combo_id,
      product_name, variant_name, unit_price, quantity, line_total, notes)
    values ((it->>'id')::uuid, v_id, nullif(it->>'parent_item_id','')::uuid,
      nullif(it->>'variant_id','')::uuid, nullif(it->>'combo_id','')::uuid,
      it->>'product_name', it->>'variant_name', (it->>'unit_price')::numeric,
      coalesce((it->>'quantity')::int, 1), (it->>'line_total')::numeric, it->>'notes');

    for m in select value from jsonb_array_elements(coalesce(it->'modifiers', '[]'::jsonb)) loop
      insert into order_item_modifiers (id, order_item_id, modifier_id, group_name, modifier_name, price_delta)
      values ((m->>'id')::uuid, (it->>'id')::uuid, nullif(m->>'modifier_id','')::uuid,
        m->>'group_name', m->>'modifier_name', coalesce((m->>'price_delta')::numeric, 0));
    end loop;
  end loop;

  for pay in select value from jsonb_array_elements(coalesce(p->'payments', '[]'::jsonb)) loop
    insert into payments (id, order_id, method, amount, cash_received, created_at)
    values ((pay->>'id')::uuid, v_id, pay->>'method', (pay->>'amount')::numeric,
      nullif(pay->>'cash_received','')::numeric, v_created);
  end loop;

  perform fn_consume_inventory(v_id);
  return v_id;
end $$;

-- 019 · Cobro al final: el pedido se comanda sin pago y se cobra al entregarlo
-- Correr DESPUÉS de 001–018. Es seguro volver a correrla.
--
-- Flujo nuevo (venta rápida APAGADA):
--   1. Comandar        -> el pedido entra "en preparación" SIN pago y sin ticket.
--   2. Marcar listo    -> "a espera de entregar".
--   3. Marcar entregado-> "por cobrar".
--   4. Cobrar          -> se elige método de pago, descuento, crédito o pago de la app; ahí se genera el ticket.
-- Venta rápida ENCENDIDA: igual que antes (cobra y entrega en un paso).
--
--  · orders.paid_at: cuándo se cobró (vacío = por cobrar). Se llena solo al registrar un pago.
--  · fn_collect_order: cobra un pedido ya comandado (descuento, método, crédito, caja y comisión de plataforma).

alter table orders add column if not exists paid_at timestamptz;

-- Cada pago registrado marca el pedido como cobrado (también el que se crea con venta rápida)
create or replace function trg_payment_paid_fn() returns trigger
language plpgsql as $$
begin
  update orders set paid_at = coalesce(paid_at, new.created_at) where id = new.order_id;
  return new;
end $$;

drop trigger if exists trg_payment_paid on payments;
create trigger trg_payment_paid after insert on payments
  for each row execute function trg_payment_paid_fn();

-- Pedidos que ya tenían pago: quedan como cobrados (no aparecerán en "Por cobrar")
update orders o set paid_at = (select min(p.created_at) from payments p where p.order_id = o.id)
where o.paid_at is null and exists (select 1 from payments p where p.order_id = o.id);

create index if not exists orders_unpaid_idx on orders (status) where paid_at is null;

-- ---------- Cobrar un pedido ----------
-- p = { order_id, discount?, customer_id?, customer_name?, customer_phone?,
--       payments: [{ id, method, amount, cash_received? }] }
create or replace function fn_collect_order(p jsonb) returns uuid
language plpgsql as $$
declare
  v_id uuid := (p->>'order_id')::uuid;
  o orders%rowtype;
  v_disc numeric;
  v_total numeric;
  v_pct numeric;
  v_session uuid;
  v_customer uuid;
  v_sum numeric := 0;
  pay jsonb;
begin
  select * into o from orders where id = v_id for update;
  if not found then raise exception 'El pedido no existe.'; end if;
  if o.status = 'cancelado' then raise exception 'El pedido está cancelado.'; end if;
  if o.paid_at is not null then raise exception 'Este pedido ya está cobrado.'; end if;

  v_disc := greatest(coalesce(nullif(p->>'discount', '')::numeric, o.discount), 0);
  if v_disc > o.subtotal then raise exception 'El descuento no puede ser mayor al subtotal.'; end if;
  v_total := round(o.subtotal - v_disc + o.delivery_fee, 2);

  v_customer := coalesce(nullif(p->>'customer_id', '')::uuid, o.customer_id);
  if v_customer is null and exists (
    select 1 from jsonb_array_elements(coalesce(p->'payments', '[]'::jsonb)) x where x->>'method' = 'credito'
  ) then
    raise exception 'La venta a crédito requiere elegir un cliente.';
  end if;

  select coalesce(sum((x->>'amount')::numeric), 0) into v_sum
  from jsonb_array_elements(coalesce(p->'payments', '[]'::jsonb)) x;
  if v_sum <= 0 or abs(v_sum - v_total) > 0.01 then
    raise exception 'Los pagos ($%) no coinciden con el total ($%).', v_sum, v_total;
  end if;

  select commission_pct into v_pct from sales_channels where id = o.channel_id;
  -- La venta entra a la caja que está abierta AHORA (cuando se cobra), no a la del momento de comandar
  select id into v_session from cash_sessions where closed_at is null order by opened_at desc limit 1;

  update orders set
    discount = v_disc,
    total = v_total,
    platform_commission = round(v_total * coalesce(v_pct, 0) / 100, 2),
    customer_id = v_customer,
    customer_name = coalesce(nullif(trim(p->>'customer_name'), ''), customer_name),
    customer_phone = coalesce(nullif(trim(p->>'customer_phone'), ''), customer_phone),
    cash_session_id = coalesce(v_session, cash_session_id)
  where id = v_id;

  for pay in select value from jsonb_array_elements(p->'payments') loop
    insert into payments (id, order_id, method, amount, cash_received, created_at)
    values ((pay->>'id')::uuid, v_id, pay->>'method', (pay->>'amount')::numeric,
            nullif(pay->>'cash_received', '')::numeric, now());
  end loop;

  return v_id;
end $$;

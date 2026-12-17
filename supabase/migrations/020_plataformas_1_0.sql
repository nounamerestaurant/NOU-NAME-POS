-- 020 · Plataformas 1.0
-- Correr DESPUÉS de 001–019. Es seguro volver a correrla.
--
--  1. Estado "nuevo": los pedidos de Rappi / Uber / DiDi entran como "nuevo" (con alerta) y se aceptan para pasar
--     a "en preparación". Flujo: nuevo -> en preparación -> listo para repartidor -> entregado (completado) | cancelado (con motivo).
--  2. Disponibilidad: pausar un tamaño o un combo, y marcar insumos agotados. Un insumo agotado pausa los platillos
--     cuya receta lo usa (se ve como "Agotado" en la terminal y no se puede vender).
--  3. orders.accepted_at: cuándo se aceptó el pedido nuevo.

-- ---------- 1. Estado "nuevo" ----------
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'orders'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table orders drop constraint %I', c);
  end loop;
end $$;

alter table orders add constraint orders_status_check
  check (status in ('nuevo', 'en_preparacion', 'listo', 'entregado', 'cancelado'));

alter table orders add column if not exists accepted_at timestamptz;

-- fn_create_order: ahora acepta el estado inicial "nuevo"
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
  if v_status not in ('nuevo', 'en_preparacion', 'entregado') then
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

-- ---------- 2. Disponibilidad ----------
alter table product_variants add column if not exists paused boolean not null default false;   -- pausado a mano
alter table combos add column if not exists paused boolean not null default false;
alter table ingredients add column if not exists out_of_stock boolean not null default false;  -- agotado: pausa lo que lo usa

-- Verificación: debe mostrar el estado "nuevo" en la lista
select pg_get_constraintdef(oid) as estados_validos from pg_constraint where conname = 'orders_status_check';

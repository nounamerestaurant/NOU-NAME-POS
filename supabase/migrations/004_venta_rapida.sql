-- 004 · Venta rápida: fn_create_order ahora acepta el estado inicial del pedido.
--   status = 'entregado'      -> venta rápida (se marca completado al instante)
--   status = 'en_preparacion' -> queda pendiente en "Pedidos en curso"
-- El inventario se descuenta en ambos casos, al crear el pedido.
-- Correr DESPUÉS de 001, 002 y 003.

create or replace function fn_create_order(p jsonb) returns uuid
language plpgsql as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_channel uuid := (p->>'channel_id')::uuid;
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

  select commission_pct into v_pct from sales_channels where id = v_channel;
  select id into v_session from cash_sessions
   where opened_at <= v_created and (closed_at is null or closed_at >= v_created)
   order by opened_at desc limit 1;

  insert into orders (id, channel_id, external_ref, status, customer_name, customer_phone,
    delivery_address, subtotal, discount, delivery_fee, total, platform_commission,
    notes, cash_session_id, created_at, ready_at, delivered_at)
  values (v_id, v_channel, p->>'external_ref', v_status, p->>'customer_name', p->>'customer_phone',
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

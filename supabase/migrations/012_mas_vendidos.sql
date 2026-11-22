-- 012 · Lo más vendido (para Reportes): productos, combos, salsas y dips del periodo
-- Correr DESPUÉS de 001–011.
create or replace function fn_top_sellers(p_from date, p_to date)
returns table (kind text, name text, units numeric, revenue numeric)
language sql stable as $$
  with o as (
    select id from orders
    where status <> 'cancelado'
      and (created_at at time zone 'America/Mexico_City')::date between p_from and p_to
  )
  -- Productos (incluye los que van dentro de un combo; el ingreso es solo de venta directa)
  select 'producto'::text, trim(oi.product_name || ' ' || coalesce(oi.variant_name, '')),
         sum(oi.quantity)::numeric,
         sum(case when oi.parent_item_id is null then oi.line_total else 0 end)::numeric
  from order_items oi join o on o.id = oi.order_id
  where oi.combo_id is null and oi.variant_id is not null
  group by 2
  union all
  -- Combos
  select 'combo', oi.product_name, sum(oi.quantity)::numeric, sum(oi.line_total)::numeric
  from order_items oi join o on o.id = oi.order_id
  where oi.combo_id is not null and oi.parent_item_id is null
  group by 2
  union all
  -- Salsas y dips elegidos (ingreso = solo extras cobrados)
  select lower(oim.group_name), oim.modifier_name,
         sum(oi.quantity)::numeric, sum(oim.price_delta * oi.quantity)::numeric
  from order_item_modifiers oim
  join order_items oi on oi.id = oim.order_item_id
  join o on o.id = oi.order_id
  where lower(oim.group_name) in ('salsa', 'dip')
  group by 1, 2;
$$;

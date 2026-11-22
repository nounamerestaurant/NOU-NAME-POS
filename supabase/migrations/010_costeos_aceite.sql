-- 010 · Costeos en tiempo real + aceite por orden
-- Correr DESPUÉS de 001–009.
--
--  · ingredients.last_cost: costo de la ÚLTIMA compra. Cada vez que registras una compra se actualiza solo,
--    y la pestaña Costeos recalcula todas las recetas con ese costo (o con el promedio, a tu elección).
--  · Aceite: se resta en cada orden frita. 15 órdenes por litro = 66.67 ml por charola; las órdenes grandes
--    usan más charolas (Pareja 2, Familiar 3, Jumbo 5, Boneless Familiar 4), así que restan más.
--  · costing_params y variant_costing: los datos de tu hoja PARAMETROS y RECETAS que no son insumos
--    (mano de obra, gas, luz, desgaste, charolas por tamaño, si se fríe).
--  · fn_save_recipe: guarda una receta completa de forma atómica (desde la pestaña Costeos).

alter table ingredients add column if not exists last_cost numeric(14,6) not null default 0;

-- Costo de la última compra ya registrada (si no hay compras, usa el costo promedio actual)
update ingredients i set last_cost = coalesce(
  (select pi.unit_cost
     from purchase_items pi join purchases p on p.id = pi.purchase_id
    where pi.ingredient_id = i.id
    order by p.purchase_date desc, pi.id desc limit 1),
  nullif(i.avg_cost, 0), 0)
where i.last_cost = 0;

-- Cada compra actualiza el costo promedio (como antes) Y el costo de la última compra
create or replace function trg_purchase_item_fn() returns trigger
language plpgsql as $$
declare v_stock numeric;
begin
  select coalesce(sum(quantity), 0) into v_stock
  from inventory_movements where ingredient_id = new.ingredient_id;

  update ingredients set
    last_cost = new.unit_cost,
    avg_cost =
      case when greatest(v_stock,0) + new.quantity > 0
        then (greatest(v_stock,0) * avg_cost + new.quantity * new.unit_cost)
             / (greatest(v_stock,0) + new.quantity)
        else new.unit_cost end
  where id = new.ingredient_id;

  insert into inventory_movements (ingredient_id, type, quantity, unit_cost, reference_type, reference_id)
  values (new.ingredient_id, 'compra', new.quantity, new.unit_cost, 'purchase', new.purchase_id);
  return new;
end $$;

-- ---------- Aceite ----------
insert into ingredients (name, unit, category, avg_cost, last_cost)
values ('Aceite', 'ml', 'abarrotes', 0.01905, 0.01905)       -- $381 por 20 L
on conflict (name) do nothing;

-- ---------- Parámetros del costeo (tu hoja PARAMETROS) ----------
create table if not exists costing_params (
  key text primary key,
  value numeric not null,
  label text not null,
  hint text,
  sort_order int not null default 0
);
alter table costing_params enable row level security;
drop policy if exists "solo_autenticado" on costing_params;
create policy "solo_autenticado" on costing_params for all to authenticated using (true) with check (true);

insert into costing_params (key, value, label, hint, sort_order) values
  ('oil_orders_per_liter', 15,     'Órdenes (charolas) por litro de aceite', 'Se resta del inventario en cada orden frita: 1000 ml ÷ este número por charola', 1),
  ('gas_per_order',        4,      'Gas por charola frita ($)',               '$600 ÷ 150 órdenes',                                                            2),
  ('labor_cost_min',       1.6667, 'Mano de obra por minuto ($)',             'Sueldo diario $500 ÷ 5 horas efectivas ÷ 60',                                    3),
  ('fridge_per_order',     0.30,   'Refrigeración por charola ($)',           '$180 de luz al mes ÷ 600 pedidos',                                               4),
  ('wear_per_order',       3.4946, 'Desgaste de equipo por charola ($)',      '$26,000 ÷ 24 meses ÷ 31 días ÷ 10 pedidos al día',                               5),
  ('target_margin',        0.40,   'Margen objetivo',                         'Cumple = margen igual o mayor a este',                                           6),
  ('floor_margin',         0.38,   'Margen piso',                             'Bajo = margen menor a este',                                                     7),
  ('platform_commission',  0.30,   'Comisión de plataformas',                 'Precio en apps = precio directo ÷ (1 − comisión)',                               8)
on conflict (key) do nothing;

-- ---------- Datos de producción por tamaño ----------
create table if not exists variant_costing (
  variant_id uuid primary key references product_variants(id) on delete cascade,
  units int not null default 1,            -- charolas / unidades de cocción (Pareja 2, Jumbo 5, ...)
  fries boolean not null default true,     -- ¿se fríe? (gas y aceite)
  labor_min numeric(6,2) not null default 0 -- minutos de mano de obra
);
alter table variant_costing enable row level security;
drop policy if exists "solo_autenticado" on variant_costing;
create policy "solo_autenticado" on variant_costing for all to authenticated using (true) with check (true);

insert into variant_costing (variant_id, units, fries, labor_min)
select v.id, d.units, d.fries, d.labor
from (values
  ('Alitas',   'Personal (500 g)',  1, true, 15),
  ('Alitas',   'Pareja (1 kg)',     2, true, 15),
  ('Alitas',   'Familiar (1.5 kg)', 3, true, 20),
  ('Alitas',   'Jumbo (2.5 kg)',    5, true, 20),
  ('Boneless', 'Personal (250 g)',  1, true, 10),
  ('Boneless', 'Pareja (500 g)',    2, true, 10),
  ('Boneless', 'Familiar (1 kg)',   4, true, 20),
  ('Papas a la francesa',    'Orden (250 g)',   1, true,  7),
  ('Papas gajo',             'Orden (250 g)',   1, true,  7),
  ('Papas nou',              'Orden (250 g)',   1, true, 10),
  ('Papas de la casa',       'Orden (250 g)',   1, true, 10),
  ('Costillas de elote',     'Orden',           1, true,  7),
  ('Papas planchadas',       'Orden (250 g)',   1, true, 10),
  ('Vegetales',              'Orden (140 g)',   1, false, 7),
  ('Dedos de queso',         'Orden (6 pzas)',  1, true,  7),
  ('Aros de cebolla',        'Orden (10 pzas)', 1, true,  7),
  ('Jalapeños philadelphia', 'Orden (5 pzas)',  1, true,  7),
  ('Ranch 2oz',     'Dip 2 oz', 0, false, 5),
  ('Dip salsa 2oz', 'Dip 2 oz', 0, false, 5),
  ('Salsa extra',   'Porción',  0, false, 2)
) as d(product, variant, units, fries, labor)
join products p on p.name = d.product
join product_variants v on v.product_id = p.id and v.name = d.variant
on conflict (variant_id) do nothing;

-- ---------- Descuento de inventario (receta + salsas + dips + ACEITE) ----------
create or replace function fn_consume_inventory(p_order_id uuid) returns void
language plpgsql as $$
begin
  -- a) Receta base del tamaño vendido
  insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id)
  select r.ingredient_id, 'venta', -(r.quantity * oi.quantity), 'order', p_order_id
  from order_items oi
  join recipe_items r on r.variant_id = oi.variant_id
  where oi.order_id = p_order_id;

  -- b) Dips, y salsas de tamaños sin salsa_ml (consumo fijo por modificador)
  insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id)
  select mr.ingredient_id, 'venta', -(mr.quantity * oi.quantity), 'order', p_order_id
  from order_items oi
  left join product_variants v on v.id = oi.variant_id
  join order_item_modifiers oim on oim.order_item_id = oi.id
  join modifiers m on m.id = oim.modifier_id
  join modifier_groups g on g.id = m.group_id
  join modifier_recipe_items mr on mr.modifier_id = oim.modifier_id
  where oi.order_id = p_order_id
    and (g.kind <> 'salsa' or coalesce(v.salsa_ml, 0) = 0);

  -- c) Salsa para bañar: los ml del tamaño se reparten entre las salsas elegidas
  insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id)
  select i.id, 'venta', -(v.salsa_ml * oi.quantity / n.cnt), 'order', p_order_id
  from order_items oi
  join product_variants v on v.id = oi.variant_id and v.salsa_ml > 0
  join order_item_modifiers oim on oim.order_item_id = oi.id
  join modifiers m on m.id = oim.modifier_id
  join modifier_groups g on g.id = m.group_id and g.kind = 'salsa'
  join lateral (
    select count(*)::numeric as cnt
    from order_item_modifiers x
    join modifiers mx on mx.id = x.modifier_id
    join modifier_groups gx on gx.id = mx.group_id and gx.kind = 'salsa'
    where x.order_item_id = oi.id
  ) n on true
  join ingredients i on i.name = 'Salsa ' || m.name
  where oi.order_id = p_order_id;

  -- d) Aceite: 1000 ml ÷ órdenes por litro, por cada charola frita (más grande la orden, más aceite)
  insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id)
  select ac.id, 'venta', -(vc.units * oi.quantity * 1000.0 / p.value), 'order', p_order_id
  from order_items oi
  join variant_costing vc on vc.variant_id = oi.variant_id and vc.fries and vc.units > 0
  join costing_params p on p.key = 'oil_orders_per_liter' and p.value > 0
  join ingredients ac on ac.name = 'Aceite'
  where oi.order_id = p_order_id;
end $$;

-- ---------- Guardar una receta completa (atómico) ----------
-- p_items: [{"ingredient_id": "...", "quantity": 12.5}, ...]
create or replace function fn_save_recipe(
  p_variant uuid, p_items jsonb, p_salsa_ml numeric, p_units int, p_fries boolean, p_labor numeric
) returns void
language plpgsql as $$
begin
  delete from recipe_items where variant_id = p_variant;

  insert into recipe_items (variant_id, ingredient_id, quantity)
  select p_variant, (x->>'ingredient_id')::uuid, sum((x->>'quantity')::numeric)
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
  where (x->>'quantity')::numeric > 0
  group by (x->>'ingredient_id')::uuid;

  update product_variants set salsa_ml = greatest(coalesce(p_salsa_ml, 0), 0) where id = p_variant;

  insert into variant_costing (variant_id, units, fries, labor_min)
  values (p_variant, greatest(coalesce(p_units, 0), 0), coalesce(p_fries, false), greatest(coalesce(p_labor, 0), 0))
  on conflict (variant_id) do update
    set units = excluded.units, fries = excluded.fries, labor_min = excluded.labor_min;
end $$;

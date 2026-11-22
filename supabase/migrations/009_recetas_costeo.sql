-- 009 · Recetas completas según NOU_NAME_COSTOS_REVISADOS.xlsx
-- Correr DESPUÉS de 001–008 y del seed. Es seguro volver a correrla (reescribe las recetas de estos productos).
--
-- Qué hace:
--  1. Agrega los insumos que faltaban (charola, papel, servilleta, tenedor, bolsa, ticket, ketchup, harina, queso, tocino).
--  2. Reescribe la receta de cada tamaño de Alitas, Boneless, Entradas y Extras con TODO lo que se gasta.
--  3. La salsa para bañar se descuenta por tamaño (70 ml la porción personal, ×2 pareja, ×3 familiar, ×5 jumbo)
--     y se reparte entre las salsas que el cliente elige. Para eso agrega product_variants.salsa_ml.
--  4. Los dips descuentan 60 ml de salsa (o 63.3 ml de ranch = 3.8 L / 60 dips) + vasito con tapa.
--  5. Las mermas se descuentan del inventario: alitas y pechuga rinden 90 %, así que 500 g servidos
--     restan 555.6 g de lo que compraste.
-- NO incluye: aceite, gas, condimentos ni mano de obra (no son insumos de inventario por pedido).

alter table product_variants add column if not exists salsa_ml numeric(8,2) not null default 0;

-- ---------- 1. Insumos nuevos ----------
insert into ingredients (name, unit, category) values
  ('Charola topo hamburguesero', 'pza', 'empaque'),
  ('Papel alimenticio', 'pza', 'empaque'),
  ('Servilleta',        'pza', 'empaque'),
  ('Tenedor',           'pza', 'empaque'),
  ('Bolsa',             'pza', 'empaque'),
  ('Ticket (papel)',    'pza', 'empaque'),
  ('Harina',            'g',   'abarrotes'),
  ('Ketchup (sobre)',   'pza', 'salsa'),
  ('Queso amarillo',    'g',   'lacteos'),
  ('Tocino',            'g',   'proteina')
on conflict (name) do nothing;

-- Los dos "empaque" genéricos del seed se reemplazan por el detalle (se desactivan, no se borran)
update ingredients set is_active = false where name in ('Empaque alitas y boneless', 'Empaque entradas');

-- Costo inicial por unidad (precio de compra ÷ cantidad del envase). Solo si aún no tiene costo:
-- cuando registres compras, el costo promedio se recalcula solo.
update ingredients i set avg_cost = c.cost
from (values
  ('Alitas crudas',                  0.09),      -- $90 / kg
  ('Boneless crudo',                 0.15),      -- pechuga $150 / kg
  ('Arrachera',                      0.105),
  ('Tocino',                         0.14),
  ('Harina',                         0.021),
  ('Queso amarillo',                 0.1008),    -- $127 / 1.26 kg
  ('Papa a la francesa',             0.07),
  ('Papa gajo',                      0.08),
  ('Aros de cebolla',                2.6),
  ('Dedos de queso',                 6.6667),    -- $40 por porción de 6
  ('Costillas de elote',             17.3333),
  ('Jalapeños philadelphia',         9),         -- $45 por porción de 5
  ('Vegetales (zanahoria y apio)',   0.045),
  ('Aderezo ranch',                  0.0737),    -- $280 / 3.8 L
  ('Ketchup (sobre)',                0.71),
  ('Vasito dip 2oz',                 0.9),
  ('Charola topo hamburguesero',     1.25),
  ('Papel alimenticio',              0.25),
  ('Servilleta',                     1),
  ('Tenedor',                        1),
  ('Bolsa',                          0.5),
  ('Ticket (papel)',                 0.5)
) as c(name, cost)
where i.name = c.name and i.avg_cost = 0;

update ingredients set avg_cost = 0.0789 where name like 'Salsa %' and avg_cost = 0;   -- $300 / 3.8 L

-- ---------- 2. Recetas por tamaño ----------
drop table if exists _rec;
create temp table _rec (product text, variant text, ingredient text, qty numeric);

-- Tamaños con empaque: charolas que se usan y si lleva tenedor (las alitas no)
drop table if exists _pack;
create temp table _pack (product text, variant text, charolas int, fork boolean);
insert into _pack values
  ('Alitas',   'Personal (500 g)',  1, false),
  ('Alitas',   'Pareja (1 kg)',     2, false),
  ('Alitas',   'Familiar (1.5 kg)', 3, false),
  ('Alitas',   'Jumbo (2.5 kg)',    5, false),
  ('Boneless', 'Personal (250 g)',  1, true),
  ('Boneless', 'Pareja (500 g)',    2, true),
  ('Boneless', 'Familiar (1 kg)',   4, true),
  ('Papas a la francesa',    'Orden (250 g)',   1, true),
  ('Papas gajo',             'Orden (250 g)',   1, true),
  ('Papas nou',              'Orden (250 g)',   1, true),
  ('Papas de la casa',       'Orden (250 g)',   1, true),
  ('Costillas de elote',     'Orden',           1, true),
  ('Papas planchadas',       'Orden (250 g)',   1, true),
  ('Vegetales',              'Orden (140 g)',   1, true),
  ('Dedos de queso',         'Orden (6 pzas)',  1, true),
  ('Aros de cebolla',        'Orden (10 pzas)', 1, true),
  ('Jalapeños philadelphia', 'Orden (5 pzas)',  1, true);

-- Empaque: por cada charola
insert into _rec
select p.product, p.variant, e.ingredient, p.charolas
from _pack p
cross join (values ('Charola topo hamburguesero'), ('Papel alimenticio'), ('Servilleta'), ('Bolsa'), ('Ticket (papel)')) as e(ingredient);
insert into _rec select product, variant, 'Tenedor', charolas from _pack where fork;

-- Alitas: kg servidos ÷ 0.9 (merma) y 60 g de harina por kg
insert into _rec values
  ('Alitas', 'Personal (500 g)',  'Alitas crudas',  500  / 0.9),
  ('Alitas', 'Pareja (1 kg)',     'Alitas crudas',  1000 / 0.9),
  ('Alitas', 'Familiar (1.5 kg)', 'Alitas crudas',  1500 / 0.9),
  ('Alitas', 'Jumbo (2.5 kg)',    'Alitas crudas',  2500 / 0.9),
  ('Alitas', 'Personal (500 g)',  'Harina', 30),
  ('Alitas', 'Pareja (1 kg)',     'Harina', 60),
  ('Alitas', 'Familiar (1.5 kg)', 'Harina', 90),
  ('Alitas', 'Jumbo (2.5 kg)',    'Harina', 150);

-- Boneless (pechuga precocida, rinde 90 %)
insert into _rec values
  ('Boneless', 'Personal (250 g)', 'Boneless crudo', 250  / 0.9),
  ('Boneless', 'Pareja (500 g)',   'Boneless crudo', 500  / 0.9),
  ('Boneless', 'Familiar (1 kg)',  'Boneless crudo', 1000 / 0.9);

-- Entradas
insert into _rec values
  ('Papas a la francesa', 'Orden (250 g)', 'Papa a la francesa', 250),
  ('Papas a la francesa', 'Orden (250 g)', 'Ketchup (sobre)',      2),
  ('Papas gajo',          'Orden (250 g)', 'Papa gajo',          250),
  ('Papas gajo',          'Orden (250 g)', 'Ketchup (sobre)',      2),
  ('Papas nou',           'Orden (250 g)', 'Papa a la francesa', 250),
  ('Papas nou',           'Orden (250 g)', 'Boneless crudo',     150 / 0.9),
  ('Papas de la casa',    'Orden (250 g)', 'Papa a la francesa', 250),
  ('Papas de la casa',    'Orden (250 g)', 'Queso amarillo',      50),
  ('Papas de la casa',    'Orden (250 g)', 'Tocino',             100),
  ('Papas de la casa',    'Orden (250 g)', 'Ketchup (sobre)',      1),
  ('Papas planchadas',    'Orden (250 g)', 'Papa a la francesa', 250),
  ('Papas planchadas',    'Orden (250 g)', 'Queso amarillo',      50),
  ('Papas planchadas',    'Orden (250 g)', 'Arrachera',          100),
  ('Costillas de elote',  'Orden',         'Costillas de elote',   1),
  ('Vegetales',           'Orden (140 g)', 'Vegetales (zanahoria y apio)', 200),
  ('Vegetales',           'Orden (140 g)', 'Aderezo ranch',   3800.0 / 60),   -- dip de ranch incluido
  ('Vegetales',           'Orden (140 g)', 'Vasito dip 2oz',      1),
  ('Dedos de queso',         'Orden (6 pzas)',  'Dedos de queso',          6),
  ('Aros de cebolla',        'Orden (10 pzas)', 'Aros de cebolla',        10),
  ('Jalapeños philadelphia', 'Orden (5 pzas)',  'Jalapeños philadelphia',  5);

-- Extras (la salsa va por salsa_ml; aquí el vasito y el ranch)
insert into _rec values
  ('Ranch 2oz',     'Dip 2 oz', 'Aderezo ranch',  3800.0 / 60),
  ('Ranch 2oz',     'Dip 2 oz', 'Vasito dip 2oz', 1),
  ('Dip salsa 2oz', 'Dip 2 oz', 'Vasito dip 2oz', 1),
  ('Salsa extra',   'Porción',  'Vasito dip 2oz', 1);

-- Reemplazar las recetas de estos tamaños
delete from recipe_items
where variant_id in (
  select v.id from product_variants v join products p on p.id = v.product_id
  where (p.name, v.name) in (select product, variant from _rec)
);

insert into recipe_items (variant_id, ingredient_id, quantity)
select v.id, i.id, sum(r.qty)
from _rec r
join products p         on p.name = r.product
join product_variants v on v.product_id = p.id and v.name = r.variant
join ingredients i      on i.name = r.ingredient
group by v.id, i.id;

-- ---------- 3. Salsa para bañar por tamaño (ml totales, se reparten entre las salsas elegidas) ----------
drop table if exists _salsa;
create temp table _salsa (product text, variant text, ml numeric);
insert into _salsa values
  ('Alitas',   'Personal (500 g)',   70),
  ('Alitas',   'Pareja (1 kg)',     140),
  ('Alitas',   'Familiar (1.5 kg)', 210),
  ('Alitas',   'Jumbo (2.5 kg)',    350),
  ('Boneless', 'Personal (250 g)',   70),
  ('Boneless', 'Pareja (500 g)',    140),
  ('Boneless', 'Familiar (1 kg)',   280),
  ('Papas nou',     'Orden (250 g)', 70),
  ('Dip salsa 2oz', 'Dip 2 oz',      60),
  ('Salsa extra',   'Porción',       70);

update product_variants set salsa_ml = 0
where product_id in (select id from products where name in (select product from _salsa));

update product_variants v set salsa_ml = s.ml
from _salsa s, products p
where p.name = s.product and v.product_id = p.id and v.name = s.variant;

-- ---------- 4. Dips ----------
-- Dip de ranch: 3.8 L / 60 dips. Dip de salsa: 60 ml. (El vasito con tapa ya estaba en 1 por dip.)
update modifier_recipe_items mr set quantity = 3800.0 / 60
from modifiers m, modifier_groups g, ingredients i
where mr.modifier_id = m.id and m.group_id = g.id and g.kind = 'dip'
  and mr.ingredient_id = i.id and i.name = 'Aderezo ranch';

update modifier_recipe_items mr set quantity = 60
from modifiers m, modifier_groups g, ingredients i
where mr.modifier_id = m.id and m.group_id = g.id and g.kind = 'dip'
  and mr.ingredient_id = i.id and i.name like 'Salsa %';

-- ---------- 5. Descuento de inventario al vender ----------
create or replace function fn_consume_inventory(p_order_id uuid) returns void
language plpgsql as $$
begin
  -- a) Receta base del tamaño vendido (producto, empaque, ketchup, etc.)
  insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id)
  select r.ingredient_id, 'venta', -(r.quantity * oi.quantity), 'order', p_order_id
  from order_items oi
  join recipe_items r on r.variant_id = oi.variant_id
  where oi.order_id = p_order_id;

  -- b) Dips, y salsas de tamaños que no tienen salsa_ml (consumo fijo por modificador)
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
end $$;

drop table if exists _rec;
drop table if exists _pack;
drop table if exists _salsa;

-- ---------- Verificación ----------
-- Debe regresar 0 filas. Si aparece algún tamaño, su nombre no coincide con el del seed
-- (por ejemplo si lo renombraste en Productos): dime cuál es y lo ajusto.
select p.name as producto, v.name as tamano, 'SIN RECETA' as problema
from product_variants v join products p on p.id = v.product_id
where v.is_active and p.is_active
  and not exists (select 1 from recipe_items r where r.variant_id = v.id)
order by 1, 2;

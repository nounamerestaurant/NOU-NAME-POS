-- =====================================================================
-- Nou Name · Seed del menú oficial
-- Ejecutar DESPUÉS de 001_schema.sql
-- Los valores marcados con [AJUSTAR] son supuestos que debes confirmar.
-- =====================================================================

-- ---------- Configuración ----------
insert into app_settings (key, value) values
  ('extra_salsa_price', '15'),
  ('extra_dip_price',   '15');

-- ---------- Canales ----------
-- [AJUSTAR] commission_pct: pon aquí la comisión real de cada plataforma, ej:
--   update sales_channels set commission_pct = 25 where code = 'rappi';
insert into sales_channels (code, name, commission_pct, is_delivery, sort_order) values
  ('mostrador', 'Mostrador',   0, false, 1),
  ('llevar',    'Para llevar', 0, false, 2),
  ('whatsapp',  'WhatsApp',    0, true,  3),
  ('rappi',     'Rappi',       0, true,  4),
  ('uber',      'Uber Eats',   0, true,  5);

-- ---------- Categorías ----------
insert into categories (name, sort_order) values
  ('Alitas', 1), ('Boneless', 2), ('Entradas', 3), ('Extras', 4);

-- ---------- Productos ----------
insert into products (category_id, name, description, sort_order)
select c.id, p.name, p.description, p.sort_order
from (values
  ('Alitas',   'Alitas',   'Incluyen dip y salsas según el tamaño', 1),
  ('Boneless', 'Boneless', 'Incluyen dip y salsas según el tamaño', 1),
  ('Entradas', 'Papas a la francesa',     null, 1),
  ('Entradas', 'Papas gajo',              null, 2),
  ('Entradas', 'Papas nou',               'Con media orden de boneless (125 g)', 3),
  ('Entradas', 'Papas de la casa',        'Con ketchup, queso amarillo y tocino', 4),
  ('Entradas', 'Costillas de elote',      'Con búfalo, ranch y parmesano', 5),
  ('Entradas', 'Papas planchadas',        'Con queso amarillo y arrachera (100 g)', 6),
  ('Entradas', 'Vegetales',               'Zanahoria y apio con ranch', 7),
  ('Entradas', 'Dedos de queso',          'Con dip', 8),
  ('Entradas', 'Aros de cebolla',         'Con dip', 9),
  ('Entradas', 'Jalapeños philadelphia',  'Con dip', 10),
  ('Extras',   'Ranch 2oz',               null, 1),
  ('Extras',   'Dip salsa 2oz',           null, 2),
  ('Extras',   'Salsa extra',             null, 3)
) as p(category, name, description, sort_order)
join categories c on c.name = p.category;

-- ---------- Variantes (precio + salsas/dips incluidos) ----------
insert into product_variants (product_id, name, base_price, included_salsas, included_dips, sort_order)
select p.id, v.name, v.price, v.salsas, v.dips, v.sort_order
from (values
  -- ALITAS
  ('Alitas',   'Personal (500 g)',    149, 1, 1, 1),
  ('Alitas',   'Pareja (1 kg)',       269, 2, 2, 2),
  ('Alitas',   'Familiar (1.5 kg)',   389, 3, 3, 3),
  ('Alitas',   'Jumbo (2.5 kg)',      625, 5, 3, 4),
  -- BONELESS
  ('Boneless', 'Personal (250 g)',    129, 1, 1, 1),
  ('Boneless', 'Pareja (500 g)',      229, 2, 2, 2),
  ('Boneless', 'Familiar (1 kg)',     409, 4, 3, 3),
  -- ENTRADAS
  ('Papas a la francesa',    'Orden (250 g)',   55, 0, 0, 1),
  ('Papas gajo',             'Orden (250 g)',   65, 0, 0, 1),
  ('Papas nou',              'Orden (250 g)',   95, 1, 0, 1),   -- [AJUSTAR] 1 salsa para el boneless
  ('Papas de la casa',       'Orden (250 g)',   79, 0, 0, 1),
  ('Costillas de elote',     'Orden',           49, 0, 0, 1),
  ('Papas planchadas',       'Orden (250 g)',   95, 0, 0, 1),
  ('Vegetales',              'Orden (140 g)',   49, 0, 0, 1),
  ('Dedos de queso',         'Orden (6 pzas)',  75, 0, 1, 1),   -- [AJUSTAR] 1 dip incluido
  ('Aros de cebolla',        'Orden (10 pzas)', 79, 0, 1, 1),
  ('Jalapeños philadelphia', 'Orden (5 pzas)',  95, 0, 1, 1),
  -- EXTRAS
  ('Ranch 2oz',     'Dip 2 oz',  15, 0, 0, 1),
  ('Dip salsa 2oz', 'Dip 2 oz',  15, 1, 0, 1),
  ('Salsa extra',   'Porción',   15, 1, 0, 1)
) as v(product, name, price, salsas, dips, sort_order)
join products p on p.name = v.product;

-- ---------- Salsas y dips ----------
insert into modifier_groups (kind, name) values ('salsa', 'Salsa'), ('dip', 'Dip');

insert into modifiers (group_id, name, color, sort_order)
select (select id from modifier_groups where kind = 'salsa'), s.name, s.color, s.sort_order
from (values
  ('Habanera',          '#E8590C',  1),
  ('Habanero Cream',    '#F2A65A',  2),
  ('Red Hot',           '#C92A2A',  3),
  ('Especial',          '#8B3A1D',  4),
  ('Mango Habanero',    '#F59F00',  5),
  ('Piña hot',          '#E9C46A',  6),
  ('BBQ Hot',           '#7A2E12',  7),
  ('Naranja chipotle',  '#D9480F',  8),
  ('Salsa de la casa',  '#A61E4D',  9),
  ('Cajun',             '#B5651D', 10),
  ('Buffalo Ranch',     '#F08C5C', 11),
  ('Tamarindo',         '#5C3A21', 12),
  ('Lemon pepper',      '#C0CA33', 13),
  ('BBQ',               '#5A2A14', 14),
  ('Teriyaki',          '#3B2417', 15),
  ('Ajo Parmesano',     '#E6DDB5', 16)
) as s(name, color, sort_order);

-- Dips: Ranch + cualquier salsa en formato dip
insert into modifiers (group_id, name, color, sort_order)
values ((select id from modifier_groups where kind = 'dip'), 'Ranch', '#EDEBE0', 0);

insert into modifiers (group_id, name, color, sort_order)
select (select id from modifier_groups where kind = 'dip'), name, color, sort_order
from modifiers where group_id = (select id from modifier_groups where kind = 'salsa');

-- ---------- Insumos ----------
-- [AJUSTAR] min_stock (alertas) y avg_cost (márgenes) se llenan al registrar compras.
insert into ingredients (name, unit, category) values
  ('Alitas crudas',              'g',   'proteina'),
  ('Boneless crudo',             'g',   'proteina'),
  ('Arrachera',                  'g',   'proteina'),
  ('Papa a la francesa',         'g',   'abarrotes'),
  ('Papa gajo',                  'g',   'abarrotes'),
  ('Vegetales (zanahoria y apio)','g',  'abarrotes'),
  ('Costillas de elote',         'pza', 'abarrotes'),
  ('Dedos de queso',             'pza', 'abarrotes'),
  ('Aros de cebolla',            'pza', 'abarrotes'),
  ('Jalapeños philadelphia',     'pza', 'abarrotes'),
  ('Aderezo ranch',              'ml',  'salsa'),
  ('Empaque alitas y boneless',  'pza', 'empaque'),
  ('Empaque entradas',           'pza', 'empaque'),
  ('Vasito dip 2oz',             'pza', 'empaque');

insert into ingredients (name, unit, category)
select 'Salsa ' || name, 'ml', 'salsa'
from modifiers where group_id = (select id from modifier_groups where kind = 'salsa');

-- ---------- Recetas por variante ----------
-- Solo con cantidades que salen del menú. Tocino, quesos y ketchup quedan
-- fuera hasta que definas la porción.
insert into recipe_items (variant_id, ingredient_id, quantity)
select v.id, i.id, r.qty
from (values
  ('Alitas',   'Personal (500 g)',  'Alitas crudas',  500),
  ('Alitas',   'Pareja (1 kg)',     'Alitas crudas', 1000),
  ('Alitas',   'Familiar (1.5 kg)', 'Alitas crudas', 1500),
  ('Alitas',   'Jumbo (2.5 kg)',    'Alitas crudas', 2500),
  ('Boneless', 'Personal (250 g)',  'Boneless crudo', 250),
  ('Boneless', 'Pareja (500 g)',    'Boneless crudo', 500),
  ('Boneless', 'Familiar (1 kg)',   'Boneless crudo',1000),

  ('Alitas',   'Personal (500 g)',  'Empaque alitas y boneless', 1),
  ('Alitas',   'Pareja (1 kg)',     'Empaque alitas y boneless', 1),
  ('Alitas',   'Familiar (1.5 kg)', 'Empaque alitas y boneless', 1),
  ('Alitas',   'Jumbo (2.5 kg)',    'Empaque alitas y boneless', 1),
  ('Boneless', 'Personal (250 g)',  'Empaque alitas y boneless', 1),
  ('Boneless', 'Pareja (500 g)',    'Empaque alitas y boneless', 1),
  ('Boneless', 'Familiar (1 kg)',   'Empaque alitas y boneless', 1),

  ('Papas a la francesa',    'Orden (250 g)',   'Papa a la francesa', 250),
  ('Papas gajo',             'Orden (250 g)',   'Papa gajo', 250),
  ('Papas nou',              'Orden (250 g)',   'Papa a la francesa', 250),
  ('Papas nou',              'Orden (250 g)',   'Boneless crudo', 125),
  ('Papas de la casa',       'Orden (250 g)',   'Papa a la francesa', 250),
  ('Papas planchadas',       'Orden (250 g)',   'Papa a la francesa', 250),
  ('Papas planchadas',       'Orden (250 g)',   'Arrachera', 100),
  ('Vegetales',              'Orden (140 g)',   'Vegetales (zanahoria y apio)', 140),
  ('Costillas de elote',     'Orden',           'Costillas de elote', 1),
  ('Dedos de queso',         'Orden (6 pzas)',  'Dedos de queso', 6),
  ('Aros de cebolla',        'Orden (10 pzas)', 'Aros de cebolla', 10),
  ('Jalapeños philadelphia', 'Orden (5 pzas)',  'Jalapeños philadelphia', 5),

  ('Papas a la francesa',    'Orden (250 g)',   'Empaque entradas', 1),
  ('Papas gajo',             'Orden (250 g)',   'Empaque entradas', 1),
  ('Papas nou',              'Orden (250 g)',   'Empaque entradas', 1),
  ('Papas de la casa',       'Orden (250 g)',   'Empaque entradas', 1),
  ('Costillas de elote',     'Orden',           'Empaque entradas', 1),
  ('Papas planchadas',       'Orden (250 g)',   'Empaque entradas', 1),
  ('Vegetales',              'Orden (140 g)',   'Empaque entradas', 1),
  ('Dedos de queso',         'Orden (6 pzas)',  'Empaque entradas', 1),
  ('Aros de cebolla',        'Orden (10 pzas)', 'Empaque entradas', 1),
  ('Jalapeños philadelphia', 'Orden (5 pzas)',  'Empaque entradas', 1),

  ('Ranch 2oz',     'Dip 2 oz', 'Aderezo ranch',  59),
  ('Ranch 2oz',     'Dip 2 oz', 'Vasito dip 2oz',  1),
  ('Dip salsa 2oz', 'Dip 2 oz', 'Vasito dip 2oz',  1),
  ('Salsa extra',   'Porción',  'Vasito dip 2oz',  1)
) as r(product, variant, ingredient, qty)
join products p          on p.name = r.product
join product_variants v  on v.product_id = p.id and v.name = r.variant
join ingredients i       on i.name = r.ingredient;

-- ---------- Consumo por salsa / dip ----------
-- [AJUSTAR] 30 ml por salsa sobre el producto; 59 ml (2 oz) por dip.
insert into modifier_recipe_items (modifier_id, ingredient_id, quantity)
select m.id, i.id, 30
from modifiers m
join modifier_groups g on g.id = m.group_id and g.kind = 'salsa'
join ingredients i on i.name = 'Salsa ' || m.name;

insert into modifier_recipe_items (modifier_id, ingredient_id, quantity)
select m.id, i.id, 59
from modifiers m
join modifier_groups g on g.id = m.group_id and g.kind = 'dip'
join ingredients i on i.name = case when m.name = 'Ranch' then 'Aderezo ranch' else 'Salsa ' || m.name end;

insert into modifier_recipe_items (modifier_id, ingredient_id, quantity)
select m.id, i.id, 1
from modifiers m
join modifier_groups g on g.id = m.group_id and g.kind = 'dip'
join ingredients i on i.name = 'Vasito dip 2oz';

-- ---------- Categorías de gasto ----------
insert into expense_categories (name) values
  ('Renta'), ('Gas'), ('Luz'), ('Agua'), ('Internet y teléfono'),
  ('Nómina'), ('Publicidad'), ('Mantenimiento'), ('Repartidor'), ('Otros');

-- ---------- Ejemplo de combo (comentado: pon tus precios reales) ----------
-- with c as (insert into combos (name, description, price)
--            values ('Combo Pareja', 'Boneless + papas + 2 bebidas', 299) returning id),
--      s as (insert into combo_slots (combo_id, label) select id, 'Boneless' from c returning id)
-- insert into combo_slot_options (slot_id, variant_id)
-- select s.id, v.id from s, product_variants v join products p on p.id = v.product_id
-- where p.name = 'Boneless' and v.name = 'Pareja (500 g)';


-- =====================================================================
-- v2 · Bebidas + Combo "Paquete Alitas + Boneless"
-- Si ya habías corrido la v1 de este archivo, ejecuta SOLO desde aquí
-- hacia abajo (y antes corre 002_combos_salsas.sql).
-- =====================================================================

-- ---------- Bebidas ----------
insert into categories (name, sort_order) values ('Bebidas', 5);

insert into products (category_id, name, sort_order)
select c.id, p.name, p.sort_order
from (values ('Coca-Cola', 1), ('Agua', 2)) as p(name, sort_order)
join categories c on c.name = 'Bebidas';

insert into product_variants (product_id, name, base_price, sort_order)
select p.id, 'Pieza', v.price, 1
from (values ('Coca-Cola', 30), ('Agua', 20)) as v(product, price)
join products p on p.name = v.product;

insert into ingredients (name, unit, category) values
  ('Coca-Cola', 'pza', 'bebida'),
  ('Agua',      'pza', 'bebida');

insert into recipe_items (variant_id, ingredient_id, quantity)
select v.id, i.id, 1
from products p
join product_variants v on v.product_id = p.id
join ingredients i on i.name = p.name
where p.name in ('Coca-Cola', 'Agua');

-- ---------- Combo: Paquete Alitas + Boneless ($229) ----------
-- Boneless del combo: 250 g (confirmado).
-- [AJUSTAR] 1 salsa por cada parte y sin dips; cambia included_salsas / included_dips si no.
insert into combos (name, description, price, sort_order)
values ('Paquete Alitas + Boneless', '500 g de alitas + 250 g de boneless', 229, 1);

insert into combo_slots (combo_id, label, quantity, included_salsas, included_dips, sort_order)
select c.id, s.label, 1, 1, 0, s.sort_order
from combos c,
     (values ('Alitas (500 g)', 1), ('Boneless (250 g)', 2)) as s(label, sort_order)
where c.name = 'Paquete Alitas + Boneless';

insert into combo_slot_options (slot_id, variant_id)
select sl.id, v.id
from combo_slots sl
join combos c on c.id = sl.combo_id and c.name = 'Paquete Alitas + Boneless'
join (values
  ('Alitas (500 g)',   'Alitas',   'Personal (500 g)'),
  ('Boneless (250 g)', 'Boneless', 'Personal (250 g)')
) as m(label, product, variant) on m.label = sl.label
join products p on p.name = m.product
join product_variants v on v.product_id = p.id and v.name = m.variant;

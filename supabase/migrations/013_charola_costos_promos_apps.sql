-- 013 · Charola topo hamburguesero, costos exactos de tu Excel y promos también en las apps
-- Correr DESPUÉS de 001–012. Es seguro volver a correrla.

-- ---------- 1. Charola: hoy solo usas el topo hamburguesero ----------
-- Se renombra el insumo "Charola" (así conserva su inventario e historial y todas las recetas
-- siguen apuntando a él). Si algún día usas otro tipo de charola, regístralo como insumo aparte
-- (Compras → insumo nuevo) y cámbialo en la receta desde Costeos → Editar receta.
update ingredients set name = 'Charola topo hamburguesero'
where name = 'Charola'
  and not exists (select 1 from ingredients where name = 'Charola topo hamburguesero');

-- ---------- 2. Costos exactos de tu Excel ----------
-- Más decimales para el costo de la última compra (antes 4)
alter table ingredients alter column last_cost type numeric(14,6);

-- Se aplican SOLO a insumos que todavía no tienen compras registradas; en cuanto registres una
-- compra, el costo pasa a ser el real (última compra y promedio) y esto ya no lo toca.
update ingredients i set avg_cost = c.cost, last_cost = c.cost
from (values
  ('Alitas crudas',                 90   / 1000.0),   -- $90 / kg
  ('Boneless crudo',                150  / 1000.0),   -- pechuga $150 / kg
  ('Arrachera',                     105  / 1000.0),
  ('Tocino',                        140  / 1000.0),
  ('Harina',                        21   / 1000.0),
  ('Queso amarillo',                127  / 1260.0),   -- $127 / 1.26 kg
  ('Papa a la francesa',            70   / 1000.0),
  ('Papa gajo',                     80   / 1000.0),
  ('Aros de cebolla',               130  / 50.0),     -- $130 / 50 pzas
  ('Dedos de queso',                40   / 6.0),      -- $40 por porción de 6
  ('Costillas de elote',            52   / 3.0),      -- $52 / 3 elotes
  ('Jalapeños philadelphia',        45   / 5.0),      -- $45 por porción de 5
  ('Vegetales (zanahoria y apio)',  45   / 1000.0),   -- verdura mixta $45 / kg
  ('Aderezo ranch',                 280  / 3800.0),   -- $280 / 3.8 L
  ('Ketchup (sobre)',               142  / 200.0),
  ('Vasito dip 2oz',                180  / 200.0),
  ('Aceite',                        381  / 20000.0),  -- $381 / 20 L
  ('Charola topo hamburguesero',    1.25),
  ('Papel alimenticio',             0.25),
  ('Servilleta',                    1.0),
  ('Tenedor',                       1.0),
  ('Bolsa',                         0.5),
  ('Ticket (papel)',                0.5)
) as c(name, cost)
where i.name = c.name
  and not exists (select 1 from purchase_items pi where pi.ingredient_id = i.id);

update ingredients i set avg_cost = 300 / 3800.0, last_cost = 300 / 3800.0   -- salsa: $300 / 3.8 L
where i.name like 'Salsa %'
  and not exists (select 1 from purchase_items pi where pi.ingredient_id = i.id);

-- ---------- 3. Promos también en las apps ----------
alter table combos add column if not exists app_price numeric(10,2);   -- precio en Rappi / Uber / DiDi (vacío = mismo precio)

update combos set only_direct = false where name like 'Promo %';

-- Precio sugerido para apps = precio directo ÷ (1 − comisión), como en tu Excel. Se puede cambiar en Costeos → Combos.
update combos c set app_price = round(c.price / (1 - coalesce((select value from costing_params where key = 'platform_commission'), 0.30)))
where c.name like 'Promo %' and c.app_price is null;

-- Verificación: promos con su precio directo y de apps
select name as promo, price as precio_directo, app_price as precio_apps, only_direct
from combos where name like 'Promo %' order by sort_order;

-- 011 · Promos de la semana como combos (siempre disponibles en la terminal)
-- Correr DESPUÉS de 001–010.
--
-- Las promos del volante quedan SIEMPRE activas: tú decides qué día ofrecer cada una.
-- El volante dice "solo WhatsApp" para atraer clientes a pedir directo, pero en la terminal las promos
-- también se pueden vender desde las apps (ver 013: precio especial para apps).
-- La promo del jueves (500 g alitas + 250 g boneless a $229) ya existe como "Paquete Alitas + Boneless".

alter table combos add column if not exists only_direct boolean not null default false;

create temp table _promo (name text, descr text, price numeric, sort_order int);
insert into _promo values
  ('Promo Lunes · Boneless personal',     'Orden personal de boneless (250 g)',     109, 11),
  ('Promo Martes · Alitas personal',      'Orden personal de alitas (500 g)',       119, 12),
  ('Promo Miércoles · Alitas pareja',     'Orden pareja de alitas (1 kg)',          259, 13),
  ('Promo Domingo · Alitas pareja + papas', 'Alitas pareja (1 kg) + papas a la francesa', 299, 14);

insert into combos (name, description, price, sort_order, only_direct)
select p.name, p.descr, p.price, p.sort_order, false
from _promo p
where not exists (select 1 from combos c where c.name = p.name);

-- Huecos (slots): salsas y dips incluidos = los del tamaño normal
create temp table _slot (combo text, label text, product text, variant text, salsas int, dips int, ord int);
insert into _slot values
  ('Promo Lunes · Boneless personal',       'Boneless',            'Boneless',            'Personal (250 g)', 1, 1, 1),
  ('Promo Martes · Alitas personal',        'Alitas',              'Alitas',              'Personal (500 g)', 1, 1, 1),
  ('Promo Miércoles · Alitas pareja',       'Alitas',              'Alitas',              'Pareja (1 kg)',    2, 2, 1),
  ('Promo Domingo · Alitas pareja + papas', 'Alitas',              'Alitas',              'Pareja (1 kg)',    2, 2, 1),
  ('Promo Domingo · Alitas pareja + papas', 'Papas a la francesa', 'Papas a la francesa', 'Orden (250 g)',    0, 0, 2);

-- Solo se crean los huecos de promos que aún no tienen (se puede volver a correr)
with new_slots as (
  insert into combo_slots (combo_id, label, quantity, included_salsas, included_dips, sort_order)
  select c.id, s.label, 1, s.salsas, s.dips, s.ord
  from _slot s
  join combos c on c.name = s.combo
  where not exists (select 1 from combo_slots cs where cs.combo_id = c.id)
  returning id, combo_id, label
)
insert into combo_slot_options (slot_id, variant_id, price_delta)
select ns.id, v.id, 0
from new_slots ns
join combos c on c.id = ns.combo_id
join _slot s on s.combo = c.name and s.label = ns.label
join products p on p.name = s.product
join product_variants v on v.product_id = p.id and v.name = s.variant;

drop table if exists _promo;
drop table if exists _slot;

-- Verificación: debe mostrar 4 promos, cada una con sus huecos (Domingo con 2)
select c.name as promo, c.price, c.only_direct as solo_venta_directa, count(cs.id) as huecos
from combos c left join combo_slots cs on cs.combo_id = c.id
where c.name like 'Promo %'
group by c.id order by c.sort_order;

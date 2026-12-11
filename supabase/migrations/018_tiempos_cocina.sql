-- 018 · Tiempos de cocción reales, freidoras y opciones de cocción
-- Correr DESPUÉS de la 017. Es seguro volver a correrla.
--
-- Según tu tabla de cocina:
--   Alitas crudas 13 min · Alitas precocidas 7 min (la precocción de 8 min es un timer aparte en la pantalla)
--   Boneless, papas a la francesa, papas gajo, aros de cebolla, costillas de elote: 4 min
--   Jalapeños y dedos de queso: 2 min
--   Freidora F2 (180°, máx. 1 kg): alitas y boneless · Freidora F1 (190°, máx. 4 órdenes, aceite más limpio): lo demás
-- Papas nou, de la casa y planchadas no venían en tu tabla: llevan la misma papa a la francesa, así que
-- se pusieron igual (4 min, F1). Se pueden cambiar en Productos.

alter table products add column if not exists cook_label text;                 -- nombre de la opción principal (ej. "Crudas")
alter table products add column if not exists cook_alt_minutes int check (cook_alt_minutes is null or cook_alt_minutes > 0);
alter table products add column if not exists cook_alt_label text;             -- segunda opción (ej. "Precocidas")
alter table products add column if not exists fryer text check (fryer in ('F1', 'F2'));

-- Qué opción se eligió al iniciar el timer de cada platillo del pedido
alter table order_items add column if not exists cook_duration_min int;
alter table order_items add column if not exists cook_option_label text;

update products set cook_minutes = 13, cook_label = 'Crudas', cook_alt_minutes = 7, cook_alt_label = 'Precocidas', fryer = 'F2'
where name = 'Alitas';

update products set cook_minutes = 4, fryer = 'F2' where name = 'Boneless';

update products set cook_minutes = 4, fryer = 'F1'
where name in ('Papas a la francesa', 'Papas gajo', 'Papas nou', 'Papas de la casa', 'Papas planchadas', 'Aros de cebolla', 'Costillas de elote');

update products set cook_minutes = 2, fryer = 'F1' where name in ('Jalapeños philadelphia', 'Dedos de queso');

-- Verificación
select name as producto, cook_minutes as minutos, cook_label, cook_alt_minutes as minutos_alt, cook_alt_label, fryer as freidora
from products where cook_minutes is not null order by fryer, sort_order;

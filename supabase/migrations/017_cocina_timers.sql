-- 017 · Pantalla de cocina: timers de cocción por producto
-- Correr DESPUÉS de 001–016. Es seguro volver a correrla.
--
--  · products.cook_minutes: minutos de cocción del producto (vacío = sin timer).
--    Alitas 13 min y Boneless 4 min. Los demás se capturan en Productos (campo "Tiempo de cocción").
--  · order_items.cook_started_at / cook_done_at: cuándo se inició el timer de cada platillo del pedido y
--    cuándo se sacó. Quedan guardados en la base, así que si se recarga la pantalla o se abre en otro
--    celular los timers siguen corriendo.

alter table products add column if not exists cook_minutes int check (cook_minutes is null or cook_minutes > 0);

update products set cook_minutes = 13 where name = 'Alitas'   and cook_minutes is null;
update products set cook_minutes = 4  where name = 'Boneless' and cook_minutes is null;

alter table order_items add column if not exists cook_started_at timestamptz;
alter table order_items add column if not exists cook_done_at timestamptz;

-- Verificación: productos con timer
select name as producto, cook_minutes as minutos from products where cook_minutes is not null order by sort_order;

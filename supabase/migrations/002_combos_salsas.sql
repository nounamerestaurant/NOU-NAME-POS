-- 002 · Los combos definen cuántas salsas/dips incluye cada parte.
-- Correr DESPUÉS de 001_schema.sql y ANTES de las secciones v2 de seed.sql.
alter table combo_slots
  add column included_salsas int not null default 1,
  add column included_dips   int not null default 0;

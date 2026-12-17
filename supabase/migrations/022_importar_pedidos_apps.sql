-- 022 · Importar pedidos de Uber Eats / DiDi Food / Rappi desde texto o capturas
-- Correr DESPUÉS de la 021. Es seguro volver a correrla.
--
-- platform_aliases: lo que el POS aprende de cómo se llama cada platillo o salsa en cada app.
-- Ejemplo: en DiDi, "Personales 250gr" = tu Boneless Personal (250 g). Se guarda la primera vez que lo confirmas
-- y las siguientes veces se reconoce solo.

create table if not exists platform_aliases (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('uber', 'didi', 'rappi', '*')),
  alias text not null,                       -- nombre normalizado, tal como lo escribe la app
  kind text not null check (kind in ('variant', 'combo', 'salsa', 'dip', 'ignore')),
  target_id uuid,                            -- tamaño, combo, salsa o dip del POS
  created_at timestamptz not null default now(),
  unique (platform, alias)
);

alter table platform_aliases enable row level security;
drop policy if exists "solo_autenticado" on platform_aliases;
create policy "solo_autenticado" on platform_aliases for all to authenticated using (true) with check (true);

-- Para detectar pedidos repetidos (misma app + mismo código)
create index if not exists orders_external_ref_idx on orders (channel_id, external_ref) where external_ref is not null;

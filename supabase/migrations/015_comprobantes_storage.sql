-- 015 · Almacén privado para las fotos de comprobantes de gastos
-- Correr DESPUÉS de la 014. Si Supabase te marca error de permisos en las políticas, crea el bucket
-- a mano: Storage → New bucket → nombre "comprobantes" (privado) y dime para darte el paso siguiente.

insert into storage.buckets (id, name, public)
values ('comprobantes', 'comprobantes', false)
on conflict (id) do nothing;

drop policy if exists "comprobantes_autenticado" on storage.objects;
create policy "comprobantes_autenticado" on storage.objects
  for all to authenticated
  using (bucket_id = 'comprobantes')
  with check (bucket_id = 'comprobantes');

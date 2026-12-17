-- 021 · Plataformas: nada se pausa solo y las funciones nuevas empiezan APAGADAS
-- Correr DESPUÉS de la 020. Es seguro volver a correrla.
--
--  · Un insumo agotado ya NO pausa platillos automáticamente: genera una sugerencia ("Apagar" / "Ignorar")
--    y los platillos solo se pausan cuando tú lo autorizas.
--  · El POS no está conectado a Uber Eats, DiDi Food ni Rappi: pausar un platillo solo lo bloquea en el POS.
--  · Funciones apagadas por defecto (se encienden en Plataformas → Funciones):
--      feat_plat_board  = pestaña de pedidos de apps, captura rápida e historial
--      feat_plat_alerts = pedidos de apps entran como "nuevo" con alerta sonora
--      feat_plat_menu   = menú y disponibilidad (pausas, precios por app, insumos agotados)

alter table ingredients add column if not exists suggestion_ignored boolean not null default false;
alter table product_variants add column if not exists paused_reason text;   -- insumo por el que se apagó (para sugerir reactivar)

insert into app_settings (key, value) values
  ('feat_plat_board',  'off'),
  ('feat_plat_alerts', 'off'),
  ('feat_plat_menu',   'off')
on conflict (key) do nothing;

select key, value from app_settings where key like 'feat_plat_%' order by key;

-- 016 · Pedidos de plataforma cobrados en efectivo: el sobrante se resta como "depósito anticipado"
-- Correr DESPUÉS de la 015 (o de la 014 si saltas la 015).
--
-- Qué pasa cuando eliges Efectivo en un pedido de DiDi / Rappi / Uber:
--   · Es una venta en efectivo (entra a caja) y cuenta como venta de esa plataforma.
--   · NO se suma a lo que la plataforma te debe (solo se suma "A espera de pago").
--   · Capturas lo que la plataforma te entregó. El sobrante = recibido − neto (venta − comisión)
--     se RESTA de lo que te debe, como si fuera un depósito anticipado.
--   · Si no capturas lo recibido, se toma el total de la venta (el sobrante es la comisión).
-- Esto reemplaza el descuento automático "comisión de pedidos en efectivo" de la migración 007.

create or replace view v_platform_ledger with (security_invoker = true) as
  -- Venta a espera de pago
  select o.channel_id, o.id as ref_id, 'venta'::text as kind, o.created_at as at,
         p.amount as amount,
         'Pedido #' || upper(left(o.id::text, 4)) || coalesce(' · Ref ' || o.external_ref, '') as description
  from payments p join orders o on o.id = p.order_id
  where p.method = 'plataforma' and o.status <> 'cancelado'
  union all
  -- Comisión que retiene la plataforma sobre esa venta
  select o.channel_id, o.id, 'comision', o.created_at, -o.platform_commission,
         'Comisión pedido #' || upper(left(o.id::text, 4))
  from orders o
  where o.status <> 'cancelado' and o.platform_commission > 0
    and exists (select 1 from payments p where p.order_id = o.id and p.method = 'plataforma')
  union all
  -- Pedidos cobrados en efectivo: el sobrante (recibido − neto) se resta como depósito anticipado
  select o.channel_id, o.id, 'efectivo_sobrante', o.created_at,
         -(coalesce(p.cash_received, p.amount) - (o.total - o.platform_commission)),
         'Pedido #' || upper(left(o.id::text, 4)) || ' en efectivo · recibido $'
           || to_char(coalesce(p.cash_received, p.amount), 'FM999990.00')
           || ', neto $' || to_char(o.total - o.platform_commission, 'FM999990.00')
  from orders o
  join payments p on p.order_id = o.id and p.method = 'efectivo'
  join sales_channels c on c.id = o.channel_id and c.code in ('rappi', 'uber', 'didi')
  where o.status <> 'cancelado'
    and round(coalesce(p.cash_received, p.amount) - (o.total - o.platform_commission), 2) <> 0
  union all
  -- Depósitos recibidos
  select s.channel_id, s.id, 'deposito', s.created_at, -s.amount,
         'Depósito del ' || to_char(s.deposit_date, 'DD/MM/YYYY') || coalesce(' · ' || s.notes, '')
  from platform_settlements s
  union all
  -- Ajustes (diferencia perdonada)
  select s.channel_id, s.id, 'ajuste', s.created_at, -s.adjustment,
         'Ajuste por diferencia' || coalesce(' · ' || s.notes, '')
  from platform_settlements s where s.adjustment <> 0;

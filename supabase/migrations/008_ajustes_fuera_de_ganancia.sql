-- 008 · Los ajustes de plataforma ya NO afectan la ganancia en los reportes
-- Correr si ya habías ejecutado la 007 original. Si instalas desde cero, la 007 ya trae esta corrección
-- y correr esta no hace daño (es idempotente).

-- ---------- Reportes ----------
-- Los ajustes de plataforma NO entran a la ganancia: se reportan aparte (columna ajustes_plataforma),
-- porque son una corrección de cuenta y distorsionarían la utilidad del periodo.
create or replace view v_finance_ledger with (security_invoker = true) as
  select (o.created_at at time zone 'America/Mexico_City')::date as day, 'venta'::text as kind, o.total as amount
    from orders o where o.status <> 'cancelado'
  union all
  select (o.created_at at time zone 'America/Mexico_City')::date, 'comision', -o.platform_commission
    from orders o where o.status <> 'cancelado' and o.platform_commission > 0
  union all select income_date, 'otro_ingreso', amount from other_incomes
  union all select expense_date, 'gasto', -amount from expenses
  union all select purchase_date, 'compra', -total from purchases;

drop view if exists v_finance_weekly;
create view v_finance_weekly with (security_invoker = true) as
with f as (
  select date_trunc('week', day)::date as period,
    coalesce(sum(amount) filter (where kind = 'venta'), 0)        as ventas,
    coalesce(-sum(amount) filter (where kind = 'comision'), 0)    as comisiones,
    coalesce(sum(amount) filter (where kind = 'otro_ingreso'), 0) as otros_ingresos,
    coalesce(-sum(amount) filter (where kind = 'gasto'), 0)       as gastos,
    coalesce(-sum(amount) filter (where kind = 'compra'), 0)      as compras_insumos,
    sum(amount)                                                   as resultado
  from v_finance_ledger group by 1
), a as (
  select date_trunc('week', deposit_date)::date as period, sum(adjustment) as ajustes
  from platform_settlements where adjustment <> 0 group by 1
)
select coalesce(f.period, a.period) as period,
  coalesce(f.ventas, 0) as ventas, coalesce(f.comisiones, 0) as comisiones,
  coalesce(f.otros_ingresos, 0) as otros_ingresos, coalesce(f.gastos, 0) as gastos,
  coalesce(f.compras_insumos, 0) as compras_insumos, coalesce(f.resultado, 0) as resultado,
  coalesce(a.ajustes, 0) as ajustes_plataforma
from f full join a on a.period = f.period;

drop view if exists v_finance_monthly;
create view v_finance_monthly with (security_invoker = true) as
with f as (
  select date_trunc('month', day)::date as period,
    coalesce(sum(amount) filter (where kind = 'venta'), 0)        as ventas,
    coalesce(-sum(amount) filter (where kind = 'comision'), 0)    as comisiones,
    coalesce(sum(amount) filter (where kind = 'otro_ingreso'), 0) as otros_ingresos,
    coalesce(-sum(amount) filter (where kind = 'gasto'), 0)       as gastos,
    coalesce(-sum(amount) filter (where kind = 'compra'), 0)      as compras_insumos,
    sum(amount)                                                   as resultado
  from v_finance_ledger group by 1
), a as (
  select date_trunc('month', deposit_date)::date as period, sum(adjustment) as ajustes
  from platform_settlements where adjustment <> 0 group by 1
)
select coalesce(f.period, a.period) as period,
  coalesce(f.ventas, 0) as ventas, coalesce(f.comisiones, 0) as comisiones,
  coalesce(f.otros_ingresos, 0) as otros_ingresos, coalesce(f.gastos, 0) as gastos,
  coalesce(f.compras_insumos, 0) as compras_insumos, coalesce(f.resultado, 0) as resultado,
  coalesce(a.ajustes, 0) as ajustes_plataforma
from f full join a on a.period = f.period;

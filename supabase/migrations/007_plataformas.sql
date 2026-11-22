-- 007 · Plataformas (Rappi, Uber Eats, DiDi): cuenta por cobrar, depósitos y ajustes
-- Correr DESPUÉS de 001 a 006.
--
-- Cómo se registra una venta de plataforma:
--   · Método 'efectivo'   -> el repartidor te pagó en el momento. Entra a caja completo.
--                            La comisión de la plataforma se descontará de un depósito futuro,
--                            así que se anota como un cargo en la cuenta de la plataforma.
--   · Método 'plataforma' -> "A espera de pago". Se suma a lo que la plataforma te debe
--                            (venta − comisión) hasta que registres el depósito.
-- La cuenta de cada plataforma = ventas a espera − comisiones − depósitos − ajustes.

-- ---------- DiDi como canal ----------
insert into sales_channels (code, name, commission_pct, is_delivery, sort_order)
values ('didi', 'DiDi Food', 0, true, 6)
on conflict (code) do nothing;

-- ---------- Depósitos / liquidaciones ----------
create table platform_settlements (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references sales_channels(id),
  amount numeric(10,2) not null check (amount >= 0),      -- lo que realmente te depositaron
  adjustment numeric(10,2) not null default 0,            -- diferencia que se perdona para dejar la cuenta en 0
                                                          --   (+) te depositaron de menos · (−) te depositaron de más
  deposit_date date not null default (now() at time zone 'America/Mexico_City')::date,
  notes text,
  created_at timestamptz not null default now()
);
create index on platform_settlements (channel_id);

alter table platform_settlements enable row level security;
create policy "solo_autenticado" on platform_settlements for all to authenticated using (true) with check (true);

-- ---------- Bitácora de cada plataforma (positivo = la plataforma te debe) ----------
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
  -- Pedidos que te pagaron en efectivo: la plataforma descuenta su comisión de un depósito futuro
  select o.channel_id, o.id, 'comision_efectivo', o.created_at, -o.platform_commission,
         'Comisión pedido #' || upper(left(o.id::text, 4)) || ' (cobrado en efectivo)'
  from orders o join sales_channels c on c.id = o.channel_id
  where o.status <> 'cancelado' and o.platform_commission > 0
    and c.code in ('rappi', 'uber', 'didi')
    and exists (select 1 from payments p where p.order_id = o.id and p.method = 'efectivo')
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

-- ---------- Saldo por plataforma ----------
create or replace view v_platform_balances with (security_invoker = true) as
select c.id as channel_id, c.code, c.name, c.commission_pct,
       coalesce((select sum(l.amount) from v_platform_ledger l where l.channel_id = c.id), 0) as balance,
       (select max(s.deposit_date) from platform_settlements s where s.channel_id = c.id) as last_deposit,
       coalesce((select sum(s.adjustment) from platform_settlements s where s.channel_id = c.id), 0) as adjustments_total
from sales_channels c
where c.code in ('rappi', 'uber', 'didi')
order by c.sort_order;

-- ---------- Registrar un depósito (con ajuste opcional) ----------
-- Si p_adjust = true, la diferencia entre el saldo y lo depositado se guarda como ajuste
-- y la cuenta queda en $0. Si es false, lo que falte sigue como saldo pendiente.
create or replace function fn_register_platform_deposit(
  p_channel uuid, p_amount numeric, p_adjust boolean default false,
  p_date date default null, p_notes text default null
) returns numeric
language plpgsql as $$
declare
  v_balance numeric;
  v_adj numeric := 0;
begin
  if p_amount is null or p_amount < 0 then
    raise exception 'El monto depositado no es válido.';
  end if;
  if not exists (select 1 from sales_channels where id = p_channel and code in ('rappi', 'uber', 'didi')) then
    raise exception 'Esa plataforma no existe.';
  end if;

  select coalesce(sum(amount), 0) into v_balance from v_platform_ledger where channel_id = p_channel;
  if p_adjust then v_adj := round(v_balance - p_amount, 2); end if;

  if p_amount = 0 and v_adj = 0 then
    raise exception 'Captura el monto depositado.';
  end if;

  insert into platform_settlements (channel_id, amount, adjustment, deposit_date, notes)
  values (p_channel, p_amount, v_adj,
          coalesce(p_date, (now() at time zone 'America/Mexico_City')::date),
          nullif(trim(p_notes), ''));
  return v_adj;
end $$;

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

-- =====================================================================
-- Nou Name POS · Esquema v2  (Supabase / PostgreSQL)
-- Un solo usuario, mostrador + llevar, canales manuales, combos,
-- inventario por receta, caja, compras, gastos e ingresos.
-- Zona horaria de reportes: America/Mexico_City
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- Configuración ----------
create table app_settings (
  key text primary key,
  value text not null
);

-- ---------- Catálogo ----------
create table categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order int not null default 0,
  is_active boolean not null default true
);

create table products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references categories(id),
  name text not null,
  description text,
  sort_order int not null default 0,
  is_active boolean not null default true
);

-- Cada producto tiene >= 1 variante (tamaño). Ahí vive el precio y
-- cuántas salsas / dips INCLUYE. Lo que exceda se cobra como extra.
create table product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  name text not null,
  base_price numeric(10,2) not null,
  included_salsas int not null default 0,
  included_dips int not null default 0,
  sort_order int not null default 0,
  is_active boolean not null default true
);

create table sales_channels (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,            -- mostrador, llevar, whatsapp, rappi, uber
  name text not null,
  commission_pct numeric(5,2) not null default 0,
  is_delivery boolean not null default false,
  sort_order int not null default 0
);

-- Precio distinto por canal (opcional; si no existe se usa base_price)
create table variant_channel_prices (
  variant_id uuid references product_variants(id) on delete cascade,
  channel_id uuid references sales_channels(id) on delete cascade,
  price numeric(10,2) not null,
  primary key (variant_id, channel_id)
);

-- Salsas y dips. kind = 'salsa' | 'dip'
create table modifier_groups (
  id uuid primary key default gen_random_uuid(),
  kind text not null unique check (kind in ('salsa','dip')),
  name text not null
);

create table modifiers (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references modifier_groups(id) on delete cascade,
  name text not null,
  color text,                           -- color de la muestra en la UI
  sort_order int not null default 0,
  is_active boolean not null default true
);

-- ---------- Combos ----------
-- Un combo = precio cerrado + "huecos" (slots). Cada hueco acepta ciertas
-- variantes (ej. hueco "Boneless": Personal / Pareja). Las salsas y dips
-- de cada elección salen de la variante elegida.
create table combos (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  price numeric(10,2) not null,
  sort_order int not null default 0,
  is_active boolean not null default true
);

create table combo_slots (
  id uuid primary key default gen_random_uuid(),
  combo_id uuid not null references combos(id) on delete cascade,
  label text not null,
  quantity int not null default 1,
  sort_order int not null default 0
);

create table combo_slot_options (
  slot_id uuid references combo_slots(id) on delete cascade,
  variant_id uuid references product_variants(id) on delete cascade,
  price_delta numeric(10,2) not null default 0,   -- sobreprecio por mejorar tamaño
  primary key (slot_id, variant_id)
);

-- ---------- Insumos, recetas e inventario ----------
create table ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  unit text not null,                   -- g, ml, pza
  category text,                        -- proteina, salsa, empaque, abarrotes
  min_stock numeric(12,3) not null default 0,
  avg_cost numeric(12,4) not null default 0,   -- costo por unidad base
  is_active boolean not null default true
);

create table recipe_items (
  variant_id uuid references product_variants(id) on delete cascade,
  ingredient_id uuid references ingredients(id),
  quantity numeric(12,3) not null,
  primary key (variant_id, ingredient_id)
);

create table modifier_recipe_items (
  modifier_id uuid references modifiers(id) on delete cascade,
  ingredient_id uuid references ingredients(id),
  quantity numeric(12,3) not null,
  primary key (modifier_id, ingredient_id)
);

create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references ingredients(id),
  type text not null check (type in ('compra','venta','merma','ajuste','devolucion')),
  quantity numeric(12,3) not null,      -- + entra, - sale
  unit_cost numeric(12,4),
  reference_type text,                  -- 'order' | 'purchase'
  reference_id uuid,
  notes text,
  created_at timestamptz not null default now()
);
create index on inventory_movements (ingredient_id);
create index on inventory_movements (reference_type, reference_id);

create view ingredient_stock with (security_invoker = true) as
  select i.id as ingredient_id, i.name, i.unit, i.min_stock, i.avg_cost,
         coalesce(sum(m.quantity), 0) as stock
  from ingredients i
  left join inventory_movements m on m.ingredient_id = i.id
  where i.is_active
  group by i.id;

create view v_low_stock with (security_invoker = true) as
  select * from ingredient_stock where stock <= min_stock;

-- ---------- Caja ----------
create table cash_sessions (
  id uuid primary key default gen_random_uuid(),
  opened_at timestamptz not null default now(),
  opening_float numeric(10,2) not null default 0,
  closed_at timestamptz,
  counted_cash numeric(10,2),
  expected_cash numeric(10,2),
  difference numeric(10,2),
  notes text
);

create table cash_movements (
  id uuid primary key default gen_random_uuid(),
  cash_session_id uuid not null references cash_sessions(id),
  type text not null check (type in ('entrada','salida')),
  concept text not null,
  amount numeric(10,2) not null,
  created_at timestamptz not null default now()
);

-- ---------- Ventas ----------
create table orders (
  id uuid primary key,                  -- lo genera el cliente (offline)
  folio int generated by default as identity,
  channel_id uuid not null references sales_channels(id),
  external_ref text,                    -- # de pedido Rappi / Uber
  status text not null default 'en_preparacion'
    check (status in ('en_preparacion','listo','entregado','cancelado')),
  customer_name text, customer_phone text, delivery_address text,
  subtotal numeric(10,2) not null,
  discount numeric(10,2) not null default 0,
  delivery_fee numeric(10,2) not null default 0,
  total numeric(10,2) not null,
  platform_commission numeric(10,2) not null default 0,
  notes text,
  cash_session_id uuid references cash_sessions(id),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  delivered_at timestamptz
);
create index on orders (created_at);
create index on orders (status);

create table order_items (
  id uuid primary key,
  order_id uuid not null references orders(id) on delete cascade,
  parent_item_id uuid references order_items(id) on delete cascade, -- hijos de un combo
  variant_id uuid references product_variants(id),
  combo_id uuid references combos(id),
  product_name text not null,           -- snapshot
  variant_name text,                    -- snapshot
  unit_price numeric(10,2) not null,
  quantity int not null default 1,
  line_total numeric(10,2) not null,
  notes text
);
create index on order_items (order_id);

create table order_item_modifiers (
  id uuid primary key,
  order_item_id uuid not null references order_items(id) on delete cascade,
  modifier_id uuid references modifiers(id),
  group_name text,                      -- 'Salsa' | 'Dip'  (snapshot)
  modifier_name text not null,          -- snapshot
  price_delta numeric(10,2) not null default 0
);

create table payments (
  id uuid primary key,
  order_id uuid not null references orders(id) on delete cascade,
  method text not null check (method in ('efectivo','transferencia','tarjeta','plataforma','credito')),
  amount numeric(10,2) not null,
  cash_received numeric(10,2),
  created_at timestamptz not null default now()
);

-- ---------- Compras, gastos e ingresos ----------
create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text
);

create table purchases (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references suppliers(id),
  purchase_date date not null default current_date,
  total numeric(10,2) not null default 0,
  payment_method text,
  notes text
);

-- quantity y unit_cost en UNIDAD BASE del insumo (g, ml, pza).
-- La UI convierte kg -> g, l -> ml antes de guardar.
create table purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id) on delete cascade,
  ingredient_id uuid not null references ingredients(id),
  quantity numeric(12,3) not null,
  unit_cost numeric(12,4) not null
);

create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique
);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references expense_categories(id),
  concept text,
  amount numeric(10,2) not null,
  expense_date date not null default current_date,
  paid_from text not null default 'banco' check (paid_from in ('caja','banco')),
  notes text
);

create table other_incomes (          -- ingresos que no son ventas del POS
  id uuid primary key default gen_random_uuid(),
  concept text not null,
  amount numeric(10,2) not null,
  income_date date not null default current_date
);

-- =====================================================================
-- FUNCIONES
-- =====================================================================

-- Compra: entra al inventario y recalcula costo promedio ponderado
create or replace function trg_purchase_item_fn() returns trigger
language plpgsql as $$
declare v_stock numeric;
begin
  select coalesce(sum(quantity), 0) into v_stock
  from inventory_movements where ingredient_id = new.ingredient_id;

  update ingredients set avg_cost =
    case when greatest(v_stock,0) + new.quantity > 0
      then (greatest(v_stock,0) * avg_cost + new.quantity * new.unit_cost)
           / (greatest(v_stock,0) + new.quantity)
      else new.unit_cost end
  where id = new.ingredient_id;

  insert into inventory_movements (ingredient_id, type, quantity, unit_cost, reference_type, reference_id)
  values (new.ingredient_id, 'compra', new.quantity, new.unit_cost, 'purchase', new.purchase_id);
  return new;
end $$;

create trigger trg_purchase_item after insert on purchase_items
  for each row execute function trg_purchase_item_fn();

-- Descuento de inventario por receta + modificadores
create or replace function fn_consume_inventory(p_order_id uuid) returns void
language plpgsql as $$
begin
  insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id)
  select r.ingredient_id, 'venta', -(r.quantity * oi.quantity), 'order', p_order_id
  from order_items oi
  join recipe_items r on r.variant_id = oi.variant_id
  where oi.order_id = p_order_id;

  insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id)
  select mr.ingredient_id, 'venta', -(mr.quantity * oi.quantity), 'order', p_order_id
  from order_items oi
  join order_item_modifiers oim on oim.order_item_id = oi.id
  join modifier_recipe_items mr on mr.modifier_id = oim.modifier_id
  where oi.order_id = p_order_id;
end $$;

-- Crea el pedido completo en una sola transacción. Idempotente por id:
-- si la PWA reintenta tras un corte de internet, no se duplica.
create or replace function fn_create_order(p jsonb) returns uuid
language plpgsql as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_channel uuid := (p->>'channel_id')::uuid;
  v_total numeric := (p->>'total')::numeric;
  v_created timestamptz := coalesce((p->>'created_at')::timestamptz, now());
  v_pct numeric; v_session uuid;
  it jsonb; m jsonb; pay jsonb;
begin
  if exists (select 1 from orders where id = v_id) then return v_id; end if;

  select commission_pct into v_pct from sales_channels where id = v_channel;
  select id into v_session from cash_sessions
   where opened_at <= v_created and (closed_at is null or closed_at >= v_created)
   order by opened_at desc limit 1;

  insert into orders (id, channel_id, external_ref, customer_name, customer_phone,
    delivery_address, subtotal, discount, delivery_fee, total, platform_commission,
    notes, cash_session_id, created_at)
  values (v_id, v_channel, p->>'external_ref', p->>'customer_name', p->>'customer_phone',
    p->>'delivery_address', (p->>'subtotal')::numeric,
    coalesce((p->>'discount')::numeric, 0), coalesce((p->>'delivery_fee')::numeric, 0),
    v_total, round(v_total * coalesce(v_pct, 0) / 100, 2),
    p->>'notes', v_session, v_created);

  for it in select value from jsonb_array_elements(p->'items') loop
    insert into order_items (id, order_id, parent_item_id, variant_id, combo_id,
      product_name, variant_name, unit_price, quantity, line_total, notes)
    values ((it->>'id')::uuid, v_id, nullif(it->>'parent_item_id','')::uuid,
      nullif(it->>'variant_id','')::uuid, nullif(it->>'combo_id','')::uuid,
      it->>'product_name', it->>'variant_name', (it->>'unit_price')::numeric,
      coalesce((it->>'quantity')::int, 1), (it->>'line_total')::numeric, it->>'notes');

    for m in select value from jsonb_array_elements(coalesce(it->'modifiers', '[]'::jsonb)) loop
      insert into order_item_modifiers (id, order_item_id, modifier_id, group_name, modifier_name, price_delta)
      values ((m->>'id')::uuid, (it->>'id')::uuid, nullif(m->>'modifier_id','')::uuid,
        m->>'group_name', m->>'modifier_name', coalesce((m->>'price_delta')::numeric, 0));
    end loop;
  end loop;

  for pay in select value from jsonb_array_elements(coalesce(p->'payments', '[]'::jsonb)) loop
    insert into payments (id, order_id, method, amount, cash_received, created_at)
    values ((pay->>'id')::uuid, v_id, pay->>'method', (pay->>'amount')::numeric,
      nullif(pay->>'cash_received','')::numeric, v_created);
  end loop;

  perform fn_consume_inventory(v_id);
  return v_id;
end $$;

-- Cancelar: regresa al inventario lo que se descontó
create or replace function fn_cancel_order(p_order_id uuid) returns void
language plpgsql as $$
begin
  if exists (select 1 from orders where id = p_order_id and status <> 'cancelado') then
    update orders set status = 'cancelado' where id = p_order_id;
    insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id, notes)
    select ingredient_id, 'devolucion', -quantity, 'order', reference_id, 'Cancelación de pedido'
    from inventory_movements
    where reference_type = 'order' and reference_id = p_order_id and type = 'venta';
  end if;
end $$;

-- =====================================================================
-- VISTAS DE CAJA Y REPORTES
-- =====================================================================
create view v_cash_session_summary with (security_invoker = true) as
with t as (
  select s.*,
    (select coalesce(sum(p.amount),0) from payments p join orders o on o.id = p.order_id
      where o.cash_session_id = s.id and o.status <> 'cancelado' and p.method = 'efectivo')      as cash_sales,
    (select coalesce(sum(p.amount),0) from payments p join orders o on o.id = p.order_id
      where o.cash_session_id = s.id and o.status <> 'cancelado' and p.method = 'transferencia') as transfer_sales,
    (select coalesce(sum(p.amount),0) from payments p join orders o on o.id = p.order_id
      where o.cash_session_id = s.id and o.status <> 'cancelado' and p.method = 'tarjeta')       as card_sales,
    (select coalesce(sum(p.amount),0) from payments p join orders o on o.id = p.order_id
      where o.cash_session_id = s.id and o.status <> 'cancelado' and p.method = 'plataforma')    as platform_sales,
    (select coalesce(sum(p.amount),0) from payments p join orders o on o.id = p.order_id
      where o.cash_session_id = s.id and o.status <> 'cancelado' and p.method = 'credito')       as credit_sales,
    (select coalesce(sum(amount),0) from cash_movements m where m.cash_session_id = s.id and m.type = 'entrada') as cash_in,
    (select coalesce(sum(amount),0) from cash_movements m where m.cash_session_id = s.id and m.type = 'salida')  as cash_out
  from cash_sessions s
)
select t.*, opening_float + cash_sales + cash_in - cash_out as expected_cash_calc from t;

create or replace function fn_close_cash(p_session uuid, p_counted numeric, p_notes text default null)
returns void language plpgsql as $$
declare v_expected numeric;
begin
  select expected_cash_calc into v_expected from v_cash_session_summary where id = p_session;
  update cash_sessions set closed_at = now(), counted_cash = p_counted,
    expected_cash = v_expected, difference = p_counted - v_expected, notes = p_notes
  where id = p_session and closed_at is null;
end $$;

-- Ventas por día y canal (pedidos, venta bruta, comisión, neto)
create view v_sales_by_day_channel with (security_invoker = true) as
select (o.created_at at time zone 'America/Mexico_City')::date as day,
       c.code as channel, c.name as channel_name,
       count(*) as orders,
       sum(o.total) as gross,
       sum(o.platform_commission) as commission,
       sum(o.total - o.platform_commission) as net
from orders o join sales_channels c on c.id = o.channel_id
where o.status <> 'cancelado'
group by 1, 2, 3;

-- Libro financiero: ingresos (+) y egresos (-)
create view v_finance_ledger with (security_invoker = true) as
  select (o.created_at at time zone 'America/Mexico_City')::date as day, 'venta'::text as kind, o.total as amount
    from orders o where o.status <> 'cancelado'
  union all
  select (o.created_at at time zone 'America/Mexico_City')::date, 'comision', -o.platform_commission
    from orders o where o.status <> 'cancelado' and o.platform_commission > 0
  union all select income_date, 'otro_ingreso', amount from other_incomes
  union all select expense_date, 'gasto', -amount from expenses
  union all select purchase_date, 'compra', -total from purchases;

create view v_finance_weekly with (security_invoker = true) as
select date_trunc('week', day)::date as period,
  coalesce(sum(amount) filter (where kind = 'venta'), 0)        as ventas,
  coalesce(-sum(amount) filter (where kind = 'comision'), 0)    as comisiones,
  coalesce(sum(amount) filter (where kind = 'otro_ingreso'), 0) as otros_ingresos,
  coalesce(-sum(amount) filter (where kind = 'gasto'), 0)       as gastos,
  coalesce(-sum(amount) filter (where kind = 'compra'), 0)      as compras_insumos,
  sum(amount)                                                   as resultado
from v_finance_ledger group by 1;

create view v_finance_monthly with (security_invoker = true) as
select date_trunc('month', day)::date as period,
  coalesce(sum(amount) filter (where kind = 'venta'), 0)        as ventas,
  coalesce(-sum(amount) filter (where kind = 'comision'), 0)    as comisiones,
  coalesce(sum(amount) filter (where kind = 'otro_ingreso'), 0) as otros_ingresos,
  coalesce(-sum(amount) filter (where kind = 'gasto'), 0)       as gastos,
  coalesce(-sum(amount) filter (where kind = 'compra'), 0)      as compras_insumos,
  sum(amount)                                                   as resultado
from v_finance_ledger group by 1;

create view v_top_sellers with (security_invoker = true) as
select oi.product_name, oi.variant_name,
       sum(oi.quantity) as units, sum(oi.line_total) as revenue
from order_items oi join orders o on o.id = oi.order_id
where o.status <> 'cancelado'
group by 1, 2;

-- Margen estimado por variante (costo de receta base, sin salsas/dips)
create view v_variant_margin with (security_invoker = true) as
select v.id as variant_id, p.name as product, v.name as variant, v.base_price,
       coalesce(sum(r.quantity * i.avg_cost), 0) as recipe_cost,
       v.base_price - coalesce(sum(r.quantity * i.avg_cost), 0) as margin
from product_variants v
join products p on p.id = v.product_id
left join recipe_items r on r.variant_id = v.id
left join ingredients i on i.id = r.ingredient_id
group by v.id, p.name;

-- =====================================================================
-- SEGURIDAD: un solo usuario autenticado con acceso total
-- =====================================================================
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "solo_autenticado" on %I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

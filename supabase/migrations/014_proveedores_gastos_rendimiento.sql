-- 014 · Proveedores, detalle de gastos y rendimiento por compra
-- Correr DESPUÉS de 001–013. Es seguro volver a correrla.
--
--  · suppliers: contacto, categoría de insumos, notas, activo y sin duplicados por mayúsculas.
--  · expenses: hora de captura, usuario, proveedor, método de pago y comprobante (foto).
--  · purchase_items: "órdenes esperadas" y "órdenes que rindió" de cada compra.
--  · ingredients.portion_qty: cuánto insumo lleva UNA orden estándar (para calcular las órdenes esperadas).
--  · v_ingredient_yield: rendimiento real de cada insumo (últimas 5 compras con rendimiento capturado).

-- ---------- Proveedores ----------
alter table suppliers add column if not exists contact_name text;
alter table suppliers add column if not exists category text;          -- qué insumos vende
alter table suppliers add column if not exists notes text;
alter table suppliers add column if not exists is_active boolean not null default true;
alter table suppliers add column if not exists created_at timestamptz not null default now();

-- Evita duplicados por mayúsculas ("Abarrotes López" y "abarrotes lópez").
-- Si ya tienes duplicados, este índice falla: unifícalos primero (dime y te ayudo).
create unique index if not exists suppliers_name_unique on suppliers (lower(name));

alter table suppliers enable row level security;
drop policy if exists "solo_autenticado" on suppliers;
create policy "solo_autenticado" on suppliers for all to authenticated using (true) with check (true);

-- ---------- Gastos con detalle ----------
alter table expenses add column if not exists supplier_id uuid references suppliers(id);
alter table expenses add column if not exists payment_method text
  check (payment_method in ('efectivo','transferencia','tarjeta'));
alter table expenses add column if not exists receipt_path text;        -- foto del ticket/factura (Storage)
-- Hora y usuario: los gastos anteriores quedan vacíos (ese dato no existía); los nuevos se llenan solos.
alter table expenses add column if not exists created_at timestamptz;
alter table expenses alter column created_at set default now();
alter table expenses add column if not exists created_by_email text;
alter table expenses alter column created_by_email set default (auth.jwt() ->> 'email');
create index if not exists expenses_supplier_idx on expenses (supplier_id);

-- ---------- Rendimiento por compra ----------
alter table ingredients add column if not exists portion_qty numeric(12,3);   -- unidad base por orden estándar
alter table purchase_items add column if not exists yield_expected numeric(10,2);
alter table purchase_items add column if not exists yield_real numeric(10,2);

-- Cantidad de insumo (en la unidad base) que lleva una orden. Editable en Costeos → Insumos.
update ingredients i set portion_qty = d.q
from (values
  ('Papa a la francesa',           250),
  ('Papa gajo',                    250),
  ('Alitas crudas',                500 / 0.9),   -- orden personal (500 g servidos) con la merma normal del 10 %
  ('Boneless crudo',               250 / 0.9),
  ('Arrachera',                    100),
  ('Queso amarillo',                50),
  ('Tocino',                       100),
  ('Vegetales (zanahoria y apio)', 200),
  ('Aros de cebolla',               10),
  ('Dedos de queso',                 6),
  ('Jalapeños philadelphia',         5),
  ('Costillas de elote',             1)
) as d(name, q)
where i.name = d.name and i.portion_qty is null;

-- Rendimiento real = órdenes que rindieron ÷ órdenes esperadas, sobre las últimas 5 compras con dato.
-- Menor a 1 = rinde menos de lo esperado (el costo por orden sube); mayor a 1 = rinde más.
create or replace view v_ingredient_yield with (security_invoker = true) as
select ingredient_id,
       sum(yield_real) / nullif(sum(yield_expected), 0) as factor,
       count(*)::int as samples
from (
  select pi.ingredient_id, pi.yield_real, pi.yield_expected,
         row_number() over (partition by pi.ingredient_id order by p.purchase_date desc, pi.id desc) as rn
  from purchase_items pi join purchases p on p.id = pi.purchase_id
  where pi.yield_real is not null and pi.yield_expected > 0
) x
where rn <= 5
group by ingredient_id;

-- ---------- Registrar compra (ahora con proveedor existente y rendimiento) ----------
-- p = { supplier_id | supplier_name, purchase_date, paid_from, payment_method, notes,
--       items: [{ ingredient_id, quantity (unidad base), line_total, yield_expected?, yield_real? }] }
create or replace function fn_register_purchase(p jsonb) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
  v_sup uuid;
  v_name text := nullif(trim(p->>'supplier_name'), '');
  v_total numeric;
  it jsonb;
begin
  if jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then
    raise exception 'La compra no tiene renglones.';
  end if;

  if nullif(p->>'supplier_id', '') is not null then
    v_sup := (p->>'supplier_id')::uuid;
  elsif v_name is not null then
    select id into v_sup from suppliers where lower(name) = lower(v_name) limit 1;
    if v_sup is null then
      insert into suppliers (name) values (v_name) returning id into v_sup;
    end if;
  end if;

  select coalesce(sum((e->>'line_total')::numeric), 0) into v_total
  from jsonb_array_elements(p->'items') e;

  insert into purchases (id, supplier_id, purchase_date, total, payment_method, paid_from, notes)
  values (v_id, v_sup, coalesce((p->>'purchase_date')::date, current_date), v_total,
          nullif(p->>'payment_method', ''), coalesce(p->>'paid_from', 'banco'), nullif(p->>'notes', ''));

  for it in select value from jsonb_array_elements(p->'items') loop
    insert into purchase_items (purchase_id, ingredient_id, quantity, unit_cost, yield_expected, yield_real)
    values (v_id, (it->>'ingredient_id')::uuid, (it->>'quantity')::numeric,
            (it->>'line_total')::numeric / (it->>'quantity')::numeric,
            nullif(it->>'yield_expected', '')::numeric, nullif(it->>'yield_real', '')::numeric);
  end loop;

  return v_id;
end $$;

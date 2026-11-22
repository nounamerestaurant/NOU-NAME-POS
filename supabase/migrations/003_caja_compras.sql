-- 003 · Caja, compras y gastos
-- Correr DESPUÉS de 001 y 002.

-- Solo puede haber UNA caja abierta a la vez
create unique index if not exists one_open_cash_session
  on cash_sessions ((true)) where closed_at is null;

-- Los movimientos de caja generados por gastos/compras guardan su origen
alter table cash_movements
  add column if not exists ref_type text,   -- 'expense' | 'purchase'
  add column if not exists ref_id uuid;

alter table purchases
  add column if not exists paid_from text not null default 'banco'
    check (paid_from in ('caja','banco'));

create or replace function fn_open_session() returns uuid
language sql stable as $$
  select id from cash_sessions where closed_at is null order by opened_at desc limit 1
$$;

-- ---------- Gasto pagado desde caja => salida de efectivo ----------
create or replace function trg_expense_cash_fn() returns trigger
language plpgsql as $$
declare v_session uuid; v_cat text;
begin
  if new.paid_from = 'caja' then
    v_session := fn_open_session();
    if v_session is null then
      raise exception 'No hay caja abierta. Abre la caja para registrar gastos pagados con efectivo.';
    end if;
    select name into v_cat from expense_categories where id = new.category_id;
    insert into cash_movements (cash_session_id, type, concept, amount, ref_type, ref_id)
    values (v_session, 'salida', 'Gasto: ' || coalesce(new.concept, v_cat, 'sin concepto'),
            new.amount, 'expense', new.id);
  end if;
  return new;
end $$;

drop trigger if exists trg_expense_cash on expenses;
create trigger trg_expense_cash after insert on expenses
  for each row execute function trg_expense_cash_fn();

create or replace function trg_expense_delete_fn() returns trigger
language plpgsql as $$
begin
  delete from cash_movements where ref_type = 'expense' and ref_id = old.id;
  return old;
end $$;

drop trigger if exists trg_expense_delete on expenses;
create trigger trg_expense_delete after delete on expenses
  for each row execute function trg_expense_delete_fn();

-- ---------- Compra pagada desde caja => salida de efectivo ----------
create or replace function trg_purchase_cash_fn() returns trigger
language plpgsql as $$
declare v_session uuid; v_sup text;
begin
  if new.paid_from = 'caja' then
    v_session := fn_open_session();
    if v_session is null then
      raise exception 'No hay caja abierta. Abre la caja para registrar compras pagadas con efectivo.';
    end if;
    select name into v_sup from suppliers where id = new.supplier_id;
    insert into cash_movements (cash_session_id, type, concept, amount, ref_type, ref_id)
    values (v_session, 'salida', 'Compra de insumos' || coalesce(' · ' || v_sup, ''),
            new.total, 'purchase', new.id);
  end if;
  return new;
end $$;

drop trigger if exists trg_purchase_cash on purchases;
create trigger trg_purchase_cash after insert on purchases
  for each row execute function trg_purchase_cash_fn();

-- Borrar una compra deshace su efectivo y su entrada a inventario
-- (el costo promedio del insumo NO se recalcula hacia atrás)
create or replace function trg_purchase_delete_fn() returns trigger
language plpgsql as $$
begin
  delete from cash_movements where ref_type = 'purchase' and ref_id = old.id;
  delete from inventory_movements
   where reference_type = 'purchase' and reference_id = old.id and type = 'compra';
  return old;
end $$;

drop trigger if exists trg_purchase_delete on purchases;
create trigger trg_purchase_delete before delete on purchases
  for each row execute function trg_purchase_delete_fn();

-- ---------- Registrar compra completa en una sola transacción ----------
-- p = { supplier_name, purchase_date, paid_from, payment_method, notes,
--       items: [{ ingredient_id, quantity (unidad base), line_total }] }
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

  if v_name is not null then
    select id into v_sup from suppliers where lower(name) = lower(v_name) limit 1;
    if v_sup is null then
      insert into suppliers (name) values (v_name) returning id into v_sup;
    end if;
  end if;

  select coalesce(sum((e->>'line_total')::numeric), 0) into v_total
  from jsonb_array_elements(p->'items') e;

  insert into purchases (id, supplier_id, purchase_date, total, payment_method, paid_from, notes)
  values (v_id, v_sup, coalesce((p->>'purchase_date')::date, current_date), v_total,
          p->>'payment_method', coalesce(p->>'paid_from', 'banco'), p->>'notes');

  for it in select value from jsonb_array_elements(p->'items') loop
    insert into purchase_items (purchase_id, ingredient_id, quantity, unit_cost)
    values (v_id, (it->>'ingredient_id')::uuid, (it->>'quantity')::numeric,
            (it->>'line_total')::numeric / (it->>'quantity')::numeric);
  end loop;

  return v_id;
end $$;

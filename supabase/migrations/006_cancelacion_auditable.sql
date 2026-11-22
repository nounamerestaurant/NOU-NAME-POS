-- 006 · Cancelación auditable de pedidos
-- Un pedido NUNCA se borra: se cambia su estado a 'cancelado' y queda registrado
-- quién/cuándo/por qué. Las vistas de caja, reportes, inventario y clientes ya
-- excluyen los pedidos con status = 'cancelado'.
-- Correr DESPUÉS de 001 a 005.

-- ---------- Datos de auditoría ----------
alter table orders
  add column if not exists canceled_at timestamptz,
  add column if not exists cancel_reason text;

-- ---------- Los pedidos no se pueden borrar ni "resucitar" ----------
create or replace function trg_orders_no_delete_fn() returns trigger
language plpgsql as $$
begin
  raise exception 'Los pedidos no se eliminan: cancélalos para conservar el historial.';
end $$;

drop trigger if exists trg_orders_no_delete on orders;
create trigger trg_orders_no_delete before delete on orders
  for each row execute function trg_orders_no_delete_fn();

create or replace function trg_orders_keep_canceled_fn() returns trigger
language plpgsql as $$
begin
  if old.status = 'cancelado' and new.status <> 'cancelado' then
    raise exception 'Un pedido cancelado no se puede reactivar.';
  end if;
  return new;
end $$;

drop trigger if exists trg_orders_keep_canceled on orders;
create trigger trg_orders_keep_canceled before update on orders
  for each row execute function trg_orders_keep_canceled_fn();

-- ---------- Cancelar ----------
-- Se reemplaza la versión de 1 parámetro por una con motivo (opcional).
drop function if exists fn_cancel_order(uuid);

create or replace function fn_cancel_order(p_order_id uuid, p_reason text default null)
returns void
language plpgsql as $$
declare
  o orders%rowtype;
  v_closed boolean;
  v_cash numeric;
  v_open uuid;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then
    raise exception 'El pedido no existe.';
  end if;
  if o.status = 'cancelado' then
    return; -- ya estaba cancelado: no se devuelve inventario dos veces
  end if;

  -- Si el pedido es de un turno de caja YA CERRADO y se pagó en efectivo, ese dinero se
  -- devuelve desde la caja de hoy: se registra como salida para que el arqueo cuadre.
  -- (Si el turno sigue abierto no hace falta: el pedido cancelado deja de sumar solo.)
  if o.cash_session_id is not null then
    select (closed_at is not null) into v_closed from cash_sessions where id = o.cash_session_id;
    if v_closed then
      select coalesce(sum(amount), 0) into v_cash
        from payments where order_id = o.id and method = 'efectivo';
      if v_cash > 0 then
        v_open := fn_open_session();
        if v_open is null then
          raise exception 'Ese pedido es de un turno ya cerrado y se pagó en efectivo. Abre la caja de hoy para registrar la devolución.';
        end if;
        insert into cash_movements (cash_session_id, type, concept, amount, ref_type, ref_id)
        values (v_open, 'salida', 'Devolución pedido #' || upper(left(o.id::text, 4)), v_cash, 'order_cancel', o.id);
      end if;
    end if;
  end if;

  update orders
     set status = 'cancelado',
         canceled_at = now(),
         cancel_reason = nullif(trim(p_reason), '')
   where id = o.id;

  -- El inventario que se descontó al vender regresa al stock
  insert into inventory_movements (ingredient_id, type, quantity, reference_type, reference_id, notes)
  select ingredient_id, 'devolucion', -quantity, 'order', reference_id, 'Cancelación de pedido'
    from inventory_movements
   where reference_type = 'order' and reference_id = o.id and type = 'venta';

  -- Venta a crédito: el saldo del cliente baja solo (las vistas excluyen cancelados),
  -- pero no se permite dejarlo en negativo si ya abonó esa deuda.
  if o.customer_id is not null and fn_customer_balance(o.customer_id) < -0.005 then
    raise exception 'No se puede cancelar: el cliente ya abonó esa deuda. Deshaz primero el abono correspondiente.';
  end if;
end $$;

-- ---------- Auditoría de cancelaciones ----------
create or replace view v_canceled_orders with (security_invoker = true) as
select o.id,
       upper(left(o.id::text, 4)) as code,
       o.created_at, o.canceled_at, o.cancel_reason, o.total,
       c.name as channel
from orders o
join sales_channels c on c.id = o.channel_id
where o.status = 'cancelado';

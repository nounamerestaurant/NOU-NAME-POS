'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import OrderStatusBadge from '@/components/OrderStatusBadge';
import CancelOrderModal from '@/components/CancelOrderModal';
import { money } from '@/lib/pricing';
import { useTicketPrinter } from '@/hooks/useTicketPrinter';
import { fetchOrderForTicket } from '@/lib/ticket';

type Item = {
  id: string;
  parent_item_id: string | null;
  product_name: string;
  variant_name: string | null;
  quantity: number;
  notes: string | null;
  order_item_modifiers: { group_name: string | null; modifier_name: string }[];
};

type Order = {
  id: string;
  status: 'en_preparacion' | 'listo';
  created_at: string;
  total: number;
  customer_name: string | null;
  delivery_address: string | null;
  external_ref: string | null;
  channel: string;
  items: Item[];
};

const RED = '#B42318';
const AMBER_BG = '#FFF4D6';
const AMBER_TX = '#8A5A00';

const minutesSince = (ts: string) => Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 60000));

function Mods({ item }: { item: Item }) {
  const by = (g: string) => item.order_item_modifiers.filter((m) => m.group_name === g).map((m) => m.modifier_name);
  const salsas = by('Salsa');
  const dips = by('Dip');
  return (
    <>
      {salsas.length > 0 && <p className="text-sm text-[var(--muted)]">Salsas: {salsas.join(', ')}</p>}
      {dips.length > 0 && <p className="text-sm text-[var(--muted)]">Dips: {dips.join(', ')}</p>}
    </>
  );
}

export default function PedidosPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, tick] = useState(0); // fuerza el repintado de los minutos
  const [cancelId, setCancelId] = useState<string | null>(null);
  const printer = useTicketPrinter();

  async function reprint(id: string) {
    setBusyId(id);
    try {
      printer.print(await fetchOrderForTicket(id));
    } catch {
      setError('No se pudo cargar el ticket. Revisa tu conexión a internet.');
    } finally {
      setBusyId(null);
    }
  }

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('orders')
      .select(
        'id,status,created_at,total,customer_name,delivery_address,external_ref,sales_channels(name),' +
          'order_items(id,parent_item_id,product_name,variant_name,quantity,notes,order_item_modifiers(group_name,modifier_name))'
      )
      .in('status', ['en_preparacion', 'listo'])
      .order('created_at', { ascending: true });
    if (error) {
      setError('No se pudieron cargar los pedidos. Revisa tu conexión a internet.');
      setLoading(false);
      return;
    }
    setError(null);
    setOrders(
      (data ?? []).map((o: any) => ({
        id: o.id,
        status: o.status,
        created_at: o.created_at,
        total: Number(o.total),
        customer_name: o.customer_name,
        delivery_address: o.delivery_address,
        external_ref: o.external_ref,
        channel: o.sales_channels?.name ?? '',
        items: o.order_items ?? [],
      }))
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      load();
      tick((n) => n + 1);
    }, 15000);
    return () => clearInterval(timer);
  }, [load]);

  async function act(id: string, op: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusyId(id);
    setError(null);
    const { error } = await op();
    setBusyId(null);
    if (error) return setError(error.message);
    load();
  }

  const markReady = (id: string) =>
    act(id, () => supabase.from('orders').update({ status: 'listo', ready_at: new Date().toISOString() }).eq('id', id));
  const markDelivered = (id: string) =>
    act(id, () => supabase.from('orders').update({ status: 'entregado', delivered_at: new Date().toISOString() }).eq('id', id));
  const cancel = (id: string) => setCancelId(id); // abre el modal con motivo

  if (loading) return <p className="text-[var(--muted)]">Cargando pedidos…</p>;
  const target = orders.find((o) => o.id === cancelId) ?? null;

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Pedidos en curso</h1>
      <p className="text-sm text-[var(--muted)]">
        Aquí aparecen los pedidos que cobraste con la venta rápida apagada. Se actualiza solo cada 15 segundos.
      </p>

      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}

      {orders.length === 0 && !error && <p className="card text-[var(--muted)]">No hay pedidos pendientes.</p>}

      {orders.map((o) => {
        const mins = minutesSince(o.created_at);
        const late = mins >= 20;
        const top = o.items.filter((i) => !i.parent_item_id);
        return (
          <article key={o.id} className="card" style={{ borderColor: late ? AMBER_TX : 'var(--line)' }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">
                  #{o.id.slice(0, 4).toUpperCase()} · {o.channel}
                </h2>
                <p className="text-sm text-[var(--muted)]">
                  {[o.customer_name, o.external_ref && `Ref ${o.external_ref}`, o.delivery_address].filter(Boolean).join(' · ') ||
                    'Sin datos de cliente'}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-semibold">{money(o.total)}</p>
                <div className="mt-1 flex items-center justify-end gap-2">
                  <OrderStatusBadge status={o.status} />
                  <span className="text-xs font-semibold" style={{ color: late ? AMBER_TX : 'var(--muted)' }}>
                    {mins} min
                  </span>
                </div>
              </div>
            </div>

            <ul className="mt-3 grid gap-2">
              {top.map((it) => (
                <li key={it.id}>
                  <p className="font-medium">
                    {it.quantity} × {it.product_name} {it.variant_name ?? ''}
                  </p>
                  <Mods item={it} />
                  {o.items
                    .filter((c) => c.parent_item_id === it.id)
                    .map((c) => (
                      <div key={c.id} className="pl-3">
                        <p className="text-sm">
                          • {c.product_name} {c.variant_name}
                        </p>
                        <div className="pl-3">
                          <Mods item={c} />
                        </div>
                      </div>
                    ))}
                  {it.notes && <p className="text-sm italic text-[var(--muted)]">{it.notes}</p>}
                </li>
              ))}
            </ul>

            <div className="mt-4 grid grid-cols-[1fr_auto_auto] gap-2">
              {o.status === 'en_preparacion' ? (
                <button className="btn btn-primary" disabled={busyId === o.id} onClick={() => markReady(o.id)}>
                  Marcar listo
                </button>
              ) : (
                <button className="btn btn-primary" disabled={busyId === o.id} onClick={() => markDelivered(o.id)}>
                  Marcar entregado
                </button>
              )}
              <button className="btn" disabled={busyId === o.id} onClick={() => reprint(o.id)}>
                Ticket
              </button>
              <button className="btn" disabled={busyId === o.id} onClick={() => cancel(o.id)}>
                Cancelar
              </button>
            </div>
          </article>
        );
      })}

      {printer.ticket}

      {target && (
        <CancelOrderModal
          orderId={target.id}
          code={target.id.slice(0, 4).toUpperCase()}
          total={target.total}
          onClose={() => setCancelId(null)}
          onDone={() => {
            setCancelId(null);
            load();
          }}
        />
      )}
    </div>
  );
}

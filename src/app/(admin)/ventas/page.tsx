'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDateTime, todayMx } from '@/lib/dates';
import OrderStatusBadge, { type OrderStatus } from '@/components/OrderStatusBadge';
import CancelOrderModal from '@/components/CancelOrderModal';
import { useTicketPrinter } from '@/hooks/useTicketPrinter';
import { fetchOrderForTicket } from '@/lib/ticket';

type Item = {
  id: string;
  parent_item_id: string | null;
  product_name: string;
  variant_name: string | null;
  quantity: number;
  order_item_modifiers: { group_name: string | null; modifier_name: string }[];
};

type Row = {
  id: string;
  code: string;
  status: OrderStatus;
  created_at: string;
  total: number;
  canceled_at: string | null;
  cancel_reason: string | null;
  channel: string;
  customer: string | null;
  method: string | null;
  items: Item[];
};

type Filter = 'todas' | 'validas' | 'canceladas';

const RED = '#B42318';
const METHOD_LABEL: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  plataforma: 'Espera de pago',
  credito: 'Crédito',
};

/** Suma días a una fecha YYYY-MM-DD sin depender de la zona horaria del navegador */
const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export default function VentasPage() {
  const [day, setDay] = useState(todayMx());
  const [filter, setFilter] = useState<Filter>('todas');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const printer = useTicketPrinter();
  const [printingId, setPrintingId] = useState<string | null>(null);

  async function reprint(id: string) {
    setPrintingId(id);
    try {
      printer.print(await fetchOrderForTicket(id));
      setError(null);
    } catch {
      setError('No se pudo cargar el ticket. Revisa tu conexión a internet.');
    } finally {
      setPrintingId(null);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    // El día se mide en hora de Ciudad de México (UTC−6, sin horario de verano)
    const start = `${day}T00:00:00-06:00`;
    const end = `${addDays(day, 1)}T00:00:00-06:00`;
    const { data, error } = await supabase
      .from('orders')
      .select(
        'id,status,created_at,total,canceled_at,cancel_reason,customer_name,' +
          'sales_channels(name),payments(method),' +
          'order_items(id,parent_item_id,product_name,variant_name,quantity,order_item_modifiers(group_name,modifier_name))'
      )
      .gte('created_at', start)
      .lt('created_at', end)
      .order('created_at', { ascending: false });
    setLoading(false);
    if (error) {
      setError('No se pudieron cargar las ventas. Revisa tu conexión a internet.');
      return;
    }
    setError(null);
    setRows(
      (data ?? []).map((o: any) => ({
        id: o.id,
        code: String(o.id).slice(0, 4).toUpperCase(),
        status: o.status as OrderStatus,
        created_at: o.created_at,
        total: Number(o.total),
        canceled_at: o.canceled_at,
        cancel_reason: o.cancel_reason,
        channel: o.sales_channels?.name ?? '',
        customer: o.customer_name,
        method: o.payments?.[0]?.method ?? null,
        items: o.order_items ?? [],
      }))
    );
  }, [day]);

  useEffect(() => {
    load();
  }, [load]);

  const valid = useMemo(() => rows.filter((r) => r.status !== 'cancelado'), [rows]);
  const canceled = useMemo(() => rows.filter((r) => r.status === 'cancelado'), [rows]);
  const validTotal = valid.reduce((s, r) => s + r.total, 0);
  const canceledTotal = canceled.reduce((s, r) => s + r.total, 0);

  const shown = filter === 'validas' ? valid : filter === 'canceladas' ? canceled : rows;
  const target = rows.find((r) => r.id === cancelId) ?? null;

  const mods = (it: Item, g: string) => it.order_item_modifiers.filter((m) => m.group_name === g).map((m) => m.modifier_name);

  const FILTERS: [Filter, string][] = [
    ['todas', 'Todas'],
    ['validas', 'Válidas'],
    ['canceladas', 'Canceladas'],
  ];

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Historial de ventas</h1>

      <div className="grid grid-cols-[1fr_auto] gap-2">
        <input className="field" type="date" aria-label="Día" value={day} max={todayMx()} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <button className="btn" onClick={() => setDay(todayMx())}>
          Hoy
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="card">
          <p className="text-sm text-[var(--muted)]">Ventas válidas</p>
          <p className="text-2xl font-bold">{money(validTotal)}</p>
          <p className="text-xs text-[var(--muted)]">{valid.length} pedidos · suman en caja y reportes</p>
        </div>
        <div className="card">
          <p className="text-sm text-[var(--muted)]">Canceladas</p>
          <p className="text-2xl font-bold" style={{ color: canceled.length > 0 ? RED : 'inherit' }}>
            {money(canceledTotal)}
          </p>
          <p className="text-xs text-[var(--muted)]">{canceled.length} pedidos · no suman, solo auditoría</p>
        </div>
      </div>

      <div className="flex gap-2">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} className="btn btn-pay min-h-[40px] flex-1 px-3 text-sm" onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}
      {loading && <p className="text-[var(--muted)]">Cargando…</p>}
      {!loading && !error && shown.length === 0 && <p className="card text-[var(--muted)]">No hay pedidos para mostrar.</p>}

      <ul className="grid gap-3">
        {shown.map((r) => {
          const open = openId === r.id;
          const isCanceled = r.status === 'cancelado';
          const top = r.items.filter((i) => !i.parent_item_id);
          return (
            <li key={r.id} className="card p-0" style={isCanceled ? { borderColor: RED } : undefined}>
              <button className="flex w-full items-start justify-between gap-3 p-4 text-left" aria-expanded={open} onClick={() => setOpenId(open ? null : r.id)}>
                <span className="min-w-0">
                  <span className="block font-semibold">
                    #{r.code} · {r.channel}
                  </span>
                  <span className="block text-sm text-[var(--muted)]">
                    {fmtDateTime(r.created_at)}
                    {r.method && ` · ${METHOD_LABEL[r.method] ?? r.method}`}
                    {!r.method && !isCanceled && ' · Sin cobrar'}
                    {r.customer && ` · ${r.customer}`}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-bold" style={isCanceled ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>
                    {money(r.total)}
                  </span>
                  <OrderStatusBadge status={r.status} />
                </span>
              </button>

              {isCanceled && (
                <p className="px-4 pb-3 text-sm" style={{ color: RED }}>
                  Cancelado{r.canceled_at ? ` el ${fmtDateTime(r.canceled_at)}` : ''}
                  {r.cancel_reason ? ` · ${r.cancel_reason}` : ''}
                </p>
              )}

              {open && (
                <div className="border-t px-4 pb-4 pt-3" style={{ borderColor: 'var(--line)' }}>
                  <ul className="grid gap-2">
                    {top.map((it) => (
                      <li key={it.id}>
                        <p className="font-medium">
                          {it.quantity} × {it.product_name} {it.variant_name ?? ''}
                        </p>
                        {mods(it, 'Salsa').length > 0 && <p className="text-sm text-[var(--muted)]">Salsas: {mods(it, 'Salsa').join(', ')}</p>}
                        {mods(it, 'Dip').length > 0 && <p className="text-sm text-[var(--muted)]">Dips: {mods(it, 'Dip').join(', ')}</p>}
                        {r.items
                          .filter((c) => c.parent_item_id === it.id)
                          .map((c) => (
                            <p key={c.id} className="pl-3 text-sm">
                              • {c.product_name} {c.variant_name}
                              {mods(c, 'Salsa').length > 0 && ` · Salsas: ${mods(c, 'Salsa').join(', ')}`}
                            </p>
                          ))}
                      </li>
                    ))}
                  </ul>
                  {!isCanceled && (
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      {r.method ? (
                        <button className="btn" disabled={printingId === r.id} onClick={() => reprint(r.id)}>
                          {printingId === r.id ? 'Cargando…' : 'Ver / compartir ticket'}
                        </button>
                      ) : (
                        <p className="self-center text-sm text-[var(--muted)]">Sin cobrar: se cobra en Pedidos en curso.</p>
                      )}
                      <button className="btn btn-cta" onClick={() => setCancelId(r.id)}>
                        Cancelar pedido
                      </button>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {printer.ticket}

      {target && (
        <CancelOrderModal
          orderId={target.id}
          code={target.code}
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

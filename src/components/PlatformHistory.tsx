'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { PLATFORM_CODES } from '@/lib/channels';
import { todayMx } from '@/lib/dates';

type Row = { id: string; status: string; at: string; total: number; ref: string | null; channel: string; reason: string | null };

/** Pedidos de apps completados o cancelados hoy (con el motivo de cancelación). */
export default function PlatformHistory() {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    const load = () =>
      supabase
        .from('orders')
        .select('id,status,created_at,total,external_ref,cancel_reason,paid_at,sales_channels!inner(name,code)')
        .in('sales_channels.code', PLATFORM_CODES)
        .in('status', ['entregado', 'cancelado'])
        .gte('created_at', `${todayMx()}T00:00:00-06:00`)
        .order('created_at', { ascending: false })
        .limit(60)
        .then(({ data }) =>
          setRows(
            ((data ?? []) as any[])
              .filter((o) => o.status === 'cancelado' || o.paid_at)
              .map((o) => ({ id: o.id, status: o.status, at: o.created_at, total: Number(o.total), ref: o.external_ref, channel: o.sales_channels?.name ?? '', reason: o.cancel_reason }))
          )
        );
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  if (rows.length === 0) return null;
  const done = rows.filter((r) => r.status === 'entregado');
  const canceled = rows.filter((r) => r.status === 'cancelado');

  return (
    <section className="card">
      <h2 className="text-lg font-bold">Hoy</h2>
      <p className="text-sm text-[var(--muted)]">
        {done.length} completados ({money(done.reduce((s, r) => s + r.total, 0))}) · {canceled.length} cancelados
      </p>
      <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
        {rows.map((r) => (
          <li key={r.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate font-medium">
                #{r.id.slice(0, 4).toUpperCase()} · {r.channel}
                {r.ref ? ` · Ref ${r.ref}` : ''}
              </p>
              <p className="text-xs text-[var(--muted)]">
                {new Date(r.at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })} ·{' '}
                <span style={{ color: r.status === 'cancelado' ? '#B42318' : '#1E5B2A', fontWeight: 600 }}>{r.status === 'cancelado' ? 'Cancelado' : 'Completado'}</span>
                {r.reason ? ` · Motivo: ${r.reason}` : ''}
              </p>
            </div>
            <span className="shrink-0 font-semibold">{money(r.total)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

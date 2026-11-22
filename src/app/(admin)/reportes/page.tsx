'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDay } from '@/lib/dates';

type Mode = 'week' | 'month';

type PeriodRow = {
  period: string; // YYYY-MM-DD (lunes de la semana o día 1 del mes)
  ventas: number;
  comisiones: number;
  otros_ingresos: number;
  gastos: number;
  compras_insumos: number;
  resultado: number;
  ajustes_plataforma: number;
};

type ChannelRow = { name: string; orders: number; gross: number; commission: number; net: number };
type CategoryRow = { name: string; amount: number };
type TopRow = { kind: string; name: string; units: number; revenue: number };
type AdjustRow = { date: string; channel: string; amount: number; notes: string | null };

const num = (v: unknown) => Number(v ?? 0);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const RED = '#B42318';
const GREEN = '#1E5B2A';

/** Rango [inicio, fin] de un periodo, sin depender de la zona horaria del navegador */
function rangeOf(mode: Mode, period: string): [string, string] {
  const [y, m, d] = period.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d));
  const end = mode === 'week' ? new Date(Date.UTC(y, m - 1, d + 6)) : new Date(Date.UTC(y, m, 0));
  return [iso(start), iso(end)];
}

function labelOf(mode: Mode, period: string) {
  const [s, e] = rangeOf(mode, period);
  const f = (x: string, o: Intl.DateTimeFormatOptions) =>
    new Date(x + 'T00:00:00Z').toLocaleDateString('es-MX', { timeZone: 'UTC', ...o });
  if (mode === 'month') return f(s, { month: 'long', year: 'numeric' });
  return `${f(s, { day: 'numeric', month: 'short' })} – ${f(e, { day: 'numeric', month: 'short' })}`;
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' }) {
  return (
    <div className="card">
      <p className="text-sm text-[var(--muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold" style={{ color: tone === 'bad' ? RED : tone === 'good' ? GREEN : 'inherit' }}>
        {money(value)}
      </p>
    </div>
  );
}

export default function ReportesPage() {
  const [mode, setMode] = useState<Mode>('week');
  const [rows, setRows] = useState<PeriodRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [cats, setCats] = useState<CategoryRow[]>([]);
  const [adjs, setAdjs] = useState<AdjustRow[]>([]);
  const [tops, setTops] = useState<TopRow[]>([]);
  const [topTab, setTopTab] = useState<'producto' | 'combo' | 'salsa' | 'dip'>('producto');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Periodos disponibles
  useEffect(() => {
    setLoading(true);
    setError(null);
    supabase
      .from(mode === 'week' ? 'v_finance_weekly' : 'v_finance_monthly')
      .select('*')
      .order('period', { ascending: false })
      .limit(12)
      .then(({ data, error }) => {
        if (error) {
          setError('No se pudieron cargar los reportes. Revisa tu conexión a internet.');
          setLoading(false);
          return;
        }
        const list: PeriodRow[] = (data ?? []).map((r: any) => ({
          period: r.period,
          ventas: num(r.ventas),
          comisiones: num(r.comisiones),
          otros_ingresos: num(r.otros_ingresos),
          gastos: num(r.gastos),
          compras_insumos: num(r.compras_insumos),
          resultado: num(r.resultado),
          ajustes_plataforma: num(r.ajustes_plataforma),
        }));
        setRows(list);
        setSelected(list[0]?.period ?? null);
        setLoading(false);
      });
  }, [mode]);

  // Detalle del periodo elegido: por canal y gastos por categoría
  useEffect(() => {
    if (!selected) {
      setChannels([]);
      setCats([]);
      setAdjs([]);
      setTops([]);
      return;
    }
    const [s, e] = rangeOf(mode, selected);
    Promise.all([
      supabase.from('v_sales_by_day_channel').select('channel_name,orders,gross,commission,net').gte('day', s).lte('day', e),
      supabase.from('expenses').select('amount,expense_categories(name)').gte('expense_date', s).lte('expense_date', e),
      supabase
        .from('platform_settlements')
        .select('adjustment,deposit_date,notes,sales_channels(name)')
        .neq('adjustment', 0)
        .gte('deposit_date', s)
        .lte('deposit_date', e)
        .order('deposit_date'),
      supabase.rpc('fn_top_sellers', { p_from: s, p_to: e }),
    ]).then(([c, x, a, t]) => {
      setTops(((t.data ?? []) as any[]).map((r) => ({ kind: r.kind, name: r.name, units: num(r.units), revenue: num(r.revenue) })));
      setAdjs(
        ((a.data ?? []) as any[]).map((r) => ({
          date: r.deposit_date,
          channel: r.sales_channels?.name ?? 'Plataforma',
          amount: num(r.adjustment),
          notes: r.notes,
        }))
      );
      const byChannel = new Map<string, ChannelRow>();
      for (const r of c.data ?? []) {
        const cur = byChannel.get(r.channel_name) ?? { name: r.channel_name, orders: 0, gross: 0, commission: 0, net: 0 };
        cur.orders += num(r.orders);
        cur.gross += num(r.gross);
        cur.commission += num(r.commission);
        cur.net += num(r.net);
        byChannel.set(r.channel_name, cur);
      }
      setChannels([...byChannel.values()].sort((a, b) => b.gross - a.gross));

      const byCat = new Map<string, number>();
      for (const r of (x.data ?? []) as any[]) {
        const name = r.expense_categories?.name ?? 'Sin categoría';
        byCat.set(name, (byCat.get(name) ?? 0) + num(r.amount));
      }
      setCats([...byCat.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount));
    });
  }, [selected, mode]);

  const current = useMemo(() => rows.find((r) => r.period === selected) ?? null, [rows, selected]);
  const maxAbs = useMemo(() => Math.max(1, ...rows.map((r) => Math.abs(r.resultado))), [rows]);

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Reportes</h1>

      <div className="grid grid-cols-2 gap-2">
        <button className={`btn ${mode === 'week' ? 'btn-primary' : ''}`} onClick={() => setMode('week')}>
          Por semana
        </button>
        <button className={`btn ${mode === 'month' ? 'btn-primary' : ''}`} onClick={() => setMode('month')}>
          Por mes
        </button>
      </div>

      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}
      {loading && <p className="text-[var(--muted)]">Cargando…</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="card text-[var(--muted)]">Todavía no hay ventas, gastos ni compras para reportar.</p>
      )}

      {current && (
        <>
          <div>
            <label htmlFor="periodo" className="text-sm text-[var(--muted)]">
              Periodo
            </label>
            <select id="periodo" className="field mt-1" value={selected ?? ''} onChange={(e) => setSelected(e.target.value)}>
              {rows.map((r) => (
                <option key={r.period} value={r.period}>
                  {labelOf(mode, r.period)}
                </option>
              ))}
            </select>
          </div>

          <section className="card">
            <p className="text-sm text-[var(--muted)]">Ganancia del periodo</p>
            <p className="text-4xl font-bold" style={{ color: current.resultado < 0 ? RED : GREEN }}>
              {money(current.resultado)}
            </p>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Ventas + otros ingresos − comisiones − gastos − compras de insumos
            </p>
          </section>

          <div className="grid grid-cols-2 gap-3">
            <Stat label="Ventas" value={current.ventas} />
            <Stat label="Otros ingresos" value={current.otros_ingresos} />
            <Stat label="Comisiones de apps" value={current.comisiones} tone={current.comisiones > 0 ? 'bad' : undefined} />
            <Stat label="Gastos" value={current.gastos} tone={current.gastos > 0 ? 'bad' : undefined} />
            <div className="col-span-2">
              <Stat label="Compras de insumos" value={current.compras_insumos} tone={current.compras_insumos > 0 ? 'bad' : undefined} />
            </div>
            <div className="col-span-2">
              <Stat label="Ajustes a plataformas (no afectan la ganancia)" value={current.ajustes_plataforma} />
            </div>
          </div>

          <section className="card">
            <h2 className="text-lg font-bold">Ventas por canal</h2>
            {channels.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--muted)]">Sin ventas en este periodo.</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-[var(--muted)]">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Canal</th>
                      <th className="pr-3 font-medium">Pedidos</th>
                      <th className="pr-3 font-medium">Venta</th>
                      <th className="pr-3 font-medium">Comisión</th>
                      <th className="font-medium">Neto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {channels.map((c) => (
                      <tr key={c.name} className="border-t" style={{ borderColor: 'var(--line)' }}>
                        <td className="py-2 pr-3 font-medium">{c.name}</td>
                        <td className="pr-3">{c.orders}</td>
                        <td className="pr-3">{money(c.gross)}</td>
                        <td className="pr-3">{money(c.commission)}</td>
                        <td>{money(c.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="text-lg font-bold">Lo más vendido</h2>
            <p className="text-xs text-[var(--muted)]">Del periodo seleccionado. Úsalo para decidir qué promocionar.</p>
            <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="Tipo de artículo">
              {([['producto', 'Productos'], ['combo', 'Combos'], ['salsa', 'Salsas'], ['dip', 'Dips']] as const).map(([id, label]) => (
                <button key={id} aria-pressed={topTab === id} className="btn btn-pay min-h-[40px] px-3 text-sm" onClick={() => setTopTab(id)}>
                  {label}
                </button>
              ))}
            </div>
            {(() => {
              const list = tops.filter((r) => r.kind === topTab).sort((a, b) => b.units - a.units).slice(0, 10);
              const max = Math.max(1, ...list.map((r) => r.units));
              if (list.length === 0) return <p className="mt-3 text-sm text-[var(--muted)]">Sin ventas de este tipo en el periodo.</p>;
              return (
                <ol className="mt-3 grid gap-2">
                  {list.map((r, i) => (
                    <li key={r.name}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate">
                          <span className="text-[var(--muted)]">{i + 1}.</span> {r.name}
                        </span>
                        <span className="shrink-0 font-semibold">
                          {Math.round(r.units)} {Math.round(r.units) === 1 ? 'pieza' : 'piezas'}
                          {(topTab === 'producto' || topTab === 'combo') && r.revenue > 0 ? ` · ${money(r.revenue)}` : ''}
                        </span>
                      </div>
                      <div className="mt-1 h-2 rounded-full" style={{ background: 'var(--line)' }} aria-hidden>
                        <div className="h-2 rounded-full" style={{ width: `${(r.units / max) * 100}%`, background: 'var(--ink)' }} />
                      </div>
                    </li>
                  ))}
                </ol>
              );
            })()}
            {topTab === 'producto' && (
              <p className="mt-2 text-xs text-[var(--muted)]">Las piezas incluyen lo vendido dentro de combos; el dinero es solo de venta directa.</p>
            )}
          </section>

          {adjs.length > 0 && (
            <section className="card">
              <h2 className="text-lg font-bold">Ajustes de plataformas</h2>
              <p className="text-xs text-[var(--muted)]">Diferencias entre lo que se esperaba y lo que te depositaron. Son solo informativas: no se suman ni restan a la ganancia.</p>
              <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
                {adjs.map((a, i) => (
                  <li key={i} className="flex justify-between gap-3 py-2">
                    <span className="text-sm">
                      {a.channel} · {fmtDay(a.date)}
                      {a.notes ? ` · ${a.notes}` : ''}
                    </span>
                    <span className="shrink-0 font-semibold">
                      {a.amount > 0 ? '−' : '+'}
                      {money(Math.abs(a.amount))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <h2 className="text-lg font-bold">Gastos por categoría</h2>
            {cats.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--muted)]">Sin gastos en este periodo.</p>
            ) : (
              <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
                {cats.map((c) => (
                  <li key={c.name} className="flex justify-between py-2">
                    <span>{c.name}</span>
                    <span className="font-semibold">{money(c.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <h2 className="text-lg font-bold">Historial de ganancia</h2>
            <ul className="mt-2 grid gap-2">
              {rows.map((r) => (
                <li key={r.period}>
                  <button
                    onClick={() => setSelected(r.period)}
                    className="w-full text-left"
                    aria-label={`${labelOf(mode, r.period)}: ${money(r.resultado)}`}
                  >
                    <div className="flex justify-between text-sm">
                      <span className={r.period === selected ? 'font-bold' : ''}>{labelOf(mode, r.period)}</span>
                      <span style={{ color: r.resultado < 0 ? RED : 'inherit' }}>{money(r.resultado)}</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full" style={{ background: 'var(--line)' }}>
                      <div
                        className="h-2 rounded-full"
                        style={{
                          width: `${(Math.abs(r.resultado) / maxAbs) * 100}%`,
                          background: r.resultado < 0 ? RED : 'var(--ink)',
                        }}
                      />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <p className="text-xs text-[var(--muted)]">
            Las ventas incluyen los envíos cobrados al cliente. Las compras de insumos se restan en la fecha en que compras,
            no cuando se usan; por eso es una ganancia de flujo de dinero, no un costo exacto de lo vendido. Las semanas van de lunes a domingo.
          </p>
        </>
      )}
    </div>
  );
}

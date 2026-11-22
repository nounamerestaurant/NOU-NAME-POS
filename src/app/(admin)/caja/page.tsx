'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDateTime } from '@/lib/dates';
import { useOutbox } from '@/hooks/useOutbox';

type Summary = {
  id: string;
  opened_at: string;
  closed_at: string | null;
  opening_float: number;
  cash_sales: number;
  transfer_sales: number;
  card_sales: number;
  platform_sales: number;
  credit_sales: number;
  cash_in: number;
  cash_out: number;
  expected_cash_calc: number;
  counted_cash: number | null;
  difference: number | null;
};

type Movement = {
  id: string;
  type: 'entrada' | 'salida';
  concept: string;
  amount: number;
  created_at: string;
  ref_type: string | null;
};

const n = (v: unknown) => Number(v ?? 0);

const toSummary = (r: any): Summary => ({
  id: r.id,
  opened_at: r.opened_at,
  closed_at: r.closed_at,
  opening_float: n(r.opening_float),
  cash_sales: n(r.cash_sales),
  transfer_sales: n(r.transfer_sales),
  card_sales: n(r.card_sales),
  platform_sales: n(r.platform_sales),
  credit_sales: n(r.credit_sales),
  cash_in: n(r.cash_in),
  cash_out: n(r.cash_out),
  expected_cash_calc: n(r.expected_cash_calc),
  counted_cash: r.counted_cash == null ? null : n(r.counted_cash),
  difference: r.difference == null ? null : n(r.difference),
});

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between py-1 ${strong ? 'text-lg font-bold' : ''}`}>
      <span className={strong ? '' : 'text-[var(--muted)]'}>{label}</span>
      <span>{value}</span>
    </div>
  );
}

export default function CajaPage() {
  const { pending } = useOutbox();
  const [open, setOpen] = useState<Summary | null>(null);
  const [history, setHistory] = useState<Summary[]>([]);
  const [moves, setMoves] = useState<Movement[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [canceled, setCanceled] = useState({ n: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);

  const [floatIn, setFloatIn] = useState('');
  const [mType, setMType] = useState<'entrada' | 'salida'>('salida');
  const [mConcept, setMConcept] = useState('');
  const [mAmount, setMAmount] = useState('');
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const [o, h] = await Promise.all([
      supabase.from('v_cash_session_summary').select('*').is('closed_at', null).maybeSingle(),
      supabase
        .from('v_cash_session_summary')
        .select('*')
        .not('closed_at', 'is', null)
        .order('opened_at', { ascending: false })
        .limit(10),
    ]);
    if (o.error || h.error) {
      setError('No se pudo cargar la caja. Revisa tu conexión a internet.');
      setLoading(false);
      return;
    }
    const current = o.data ? toSummary(o.data) : null;
    setOpen(current);
    setHistory(
      (h.data ?? []).map((r: any) => ({
        ...toSummary(r),
        expected_cash_calc: r.expected_cash == null ? n(r.expected_cash_calc) : n(r.expected_cash),
      }))
    );
    if (current) {
      const c = await supabase
        .from('orders')
        .select('total')
        .eq('cash_session_id', current.id)
        .eq('status', 'cancelado');
      setCanceled({ n: (c.data ?? []).length, total: (c.data ?? []).reduce((s: number, r: any) => s + n(r.total), 0) });
      const m = await supabase
        .from('cash_movements')
        .select('id,type,concept,amount,created_at,ref_type')
        .eq('cash_session_id', current.id)
        .order('created_at', { ascending: false });
      setMoves((m.data ?? []).map((x: any) => ({ ...x, amount: n(x.amount) })));
    } else {
      setMoves([]);
      setCanceled({ n: 0, total: 0 });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error } = await fn();
    setBusy(false);
    if (error) return setError(error.message);
    await load();
  }

  const openCash = () =>
    run(async () => {
      const r = await supabase.from('cash_sessions').insert({ opening_float: parseFloat(floatIn) || 0 });
      if (!r.error) setFloatIn('');
      return r;
    });

  const addMovement = () =>
    run(async () => {
      const r = await supabase.from('cash_movements').insert({
        cash_session_id: open!.id,
        type: mType,
        concept: mConcept.trim(),
        amount: parseFloat(mAmount),
      });
      if (!r.error) {
        setMConcept('');
        setMAmount('');
      }
      return r;
    });

  const closeCash = () => {
    if (!window.confirm('¿Cerrar la caja? Después de cerrar ya no podrás cambiar este arqueo.')) return;
    return run(async () => {
      const r = await supabase.rpc('fn_close_cash', {
        p_session: open!.id,
        p_counted: parseFloat(counted),
        p_notes: notes.trim() || null,
      });
      if (!r.error) {
        setCounted('');
        setNotes('');
      }
      return r;
    });
  };

  if (loading) return <p className="text-[var(--muted)]">Cargando caja…</p>;

  const countedNum = parseFloat(counted);
  const diff = open && !Number.isNaN(countedNum) ? countedNum - open.expected_cash_calc : null;
  const movOk = mConcept.trim() !== '' && parseFloat(mAmount) > 0;

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Caja</h1>
      {error && (
        <p className="card" role="alert" style={{ color: '#B42318', borderColor: '#B42318' }}>
          {error}
        </p>
      )}

      {!open ? (
        <section className="card">
          <h2 className="text-lg font-bold">Abrir caja</h2>
          <p className="text-sm text-[var(--muted)]">
            Registra el efectivo con el que empiezas el día. Mientras no haya caja abierta, las ventas no se cuentan en el arqueo.
          </p>
          <label className="mt-3 block text-sm text-[var(--muted)]" htmlFor="fondo">
            Fondo inicial
          </label>
          <input
            id="fondo"
            className="field mt-1 text-xl"
            inputMode="decimal"
            placeholder="$0"
            value={floatIn}
            onChange={(e) => setFloatIn(e.target.value)}
          />
          <button className="btn btn-primary mt-3 w-full" disabled={busy} onClick={openCash}>
            Abrir caja
          </button>
        </section>
      ) : (
        <>
          <p className="text-sm text-[var(--muted)]">Abierta desde {fmtDateTime(open.opened_at)}</p>

          {pending > 0 && (
            <p className="card text-sm" style={{ background: '#FFF4D6' }}>
              Hay {pending} {pending === 1 ? 'pedido' : 'pedidos'} sin sincronizar. No aparecen aquí hasta que vuelva el
              internet; espera a que se sincronicen antes de cerrar.
            </p>
          )}

          <section className="card">
            <h2 className="text-lg font-bold">Efectivo esperado</h2>
            <Row label="Fondo inicial" value={money(open.opening_float)} />
            <Row label="+ Ventas en efectivo" value={money(open.cash_sales)} />
            <Row label="+ Entradas" value={money(open.cash_in)} />
            <Row label="− Salidas (incluye gastos y compras en efectivo)" value={money(open.cash_out)} />
            <hr className="my-2" style={{ borderColor: 'var(--line)' }} />
            <Row label="Debe haber en caja" value={money(open.expected_cash_calc)} strong />
          </section>

          <section className="card">
            <h2 className="text-lg font-bold">Otras ventas del turno</h2>
            <p className="text-sm text-[var(--muted)]">No entran al efectivo; sirven para conciliar.</p>
            <Row label="Transferencia / SPEI" value={money(open.transfer_sales)} />
            <Row label="Tarjeta" value={money(open.card_sales)} />
            <Row label="Plataformas (Rappi / Uber)" value={money(open.platform_sales)} />
            <Row label="Crédito" value={money(open.credit_sales)} />
          </section>

          {canceled.n > 0 && (
            <section className="card" style={{ borderColor: '#B42318' }}>
              <h2 className="text-lg font-bold">Pedidos cancelados en este turno</h2>
              <p className="text-sm text-[var(--muted)]">
                {canceled.n} {canceled.n === 1 ? 'pedido' : 'pedidos'} por {money(canceled.total)}. No suman en el efectivo esperado; quedan
                registrados en Ventas → Canceladas.
              </p>
            </section>
          )}

          <section className="card">
            <h2 className="text-lg font-bold">Entradas y salidas de efectivo</h2>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(['salida', 'entrada'] as const).map((t) => (
                <button key={t} className={`btn ${mType === t ? 'btn-primary' : ''}`} onClick={() => setMType(t)}>
                  {t === 'salida' ? 'Salida' : 'Entrada'}
                </button>
              ))}
            </div>
            <input className="field mt-2" placeholder="Concepto (ej. cambio, gas, propina)" value={mConcept} onChange={(e) => setMConcept(e.target.value)} />
            <input className="field mt-2" inputMode="decimal" placeholder="Monto" value={mAmount} onChange={(e) => setMAmount(e.target.value)} />
            <button className="btn btn-primary mt-3 w-full" disabled={busy || !movOk} onClick={addMovement}>
              Registrar {mType}
            </button>

            {moves.length > 0 && (
              <ul className="mt-4 divide-y text-sm" style={{ borderColor: 'var(--line)' }}>
                {moves.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      {m.concept}
                      {m.ref_type && <span className="badge ml-2">automático</span>}
                      <span className="block text-xs text-[var(--muted)]">{fmtDateTime(m.created_at)}</span>
                    </span>
                    <span className="shrink-0 font-semibold" style={{ color: m.type === 'salida' ? '#B42318' : '#1E5B2A' }}>
                      {m.type === 'salida' ? '−' : '+'}
                      {money(m.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <h2 className="text-lg font-bold">Cerrar caja (arqueo)</h2>
            <p className="text-sm text-[var(--muted)]">Cuenta el efectivo físico y escribe cuánto hay.</p>
            <input
              className="field mt-3 text-xl"
              inputMode="decimal"
              placeholder="Efectivo contado"
              value={counted}
              onChange={(e) => setCounted(e.target.value)}
            />
            {diff !== null && (
              <p
                className="mt-2 text-lg font-semibold"
                style={{ color: diff === 0 ? '#1E5B2A' : '#B42318' }}
              >
                {diff === 0 && 'Cuadra exacto'}
                {diff > 0 && `Sobran ${money(diff)}`}
                {diff < 0 && `Faltan ${money(-diff)}`}
              </p>
            )}
            <input className="field mt-2" placeholder="Notas (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <button className="btn btn-primary mt-3 w-full" disabled={busy || diff === null} onClick={closeCash}>
              Cerrar caja
            </button>
          </section>
        </>
      )}

      {history.length > 0 && (
        <section className="card">
          <h2 className="text-lg font-bold">Cierres anteriores</h2>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[var(--muted)]">
                <tr>
                  <th className="py-1 pr-3 font-medium">Cierre</th>
                  <th className="pr-3 font-medium">Esperado</th>
                  <th className="pr-3 font-medium">Contado</th>
                  <th className="font-medium">Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="border-t" style={{ borderColor: 'var(--line)' }}>
                    <td className="py-2 pr-3">{h.closed_at ? fmtDateTime(h.closed_at) : ''}</td>
                    <td className="pr-3">{money(h.expected_cash_calc)}</td>
                    <td className="pr-3">{h.counted_cash == null ? '—' : money(h.counted_cash)}</td>
                    <td style={{ color: (h.difference ?? 0) === 0 ? 'inherit' : '#B42318' }}>
                      {h.difference == null ? '—' : money(h.difference)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

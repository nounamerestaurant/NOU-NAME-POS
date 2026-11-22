'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDateTime, fmtDay, todayMx } from '@/lib/dates';

type Plat = {
  channel_id: string;
  code: string;
  name: string;
  commission_pct: number;
  balance: number;
  last_deposit: string | null;
  adjustments_total: number;
};
type Row = { kind: string; ref_id: string; at: string; amount: number; description: string };

const RED = '#B42318';
const GREEN = '#1E5B2A';
const num = (v: unknown) => Number(v ?? 0);

function balanceText(b: number) {
  if (Math.abs(b) < 0.005) return 'Al corriente';
  return b > 0 ? `Te debe ${money(b)}` : `Le debes ${money(-b)}`;
}

export default function PlataformasPage() {
  const [plats, setPlats] = useState<Plat[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [depositFor, setDepositFor] = useState<Plat | null>(null);
  const [pct, setPct] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('v_platform_balances').select('*');
    if (error) {
      setError('No se pudieron cargar las plataformas. ¿Ya corriste la migración 007 en Supabase?');
      setLoading(false);
      return;
    }
    setError(null);
    setPlats(
      (data ?? []).map((r: any) => ({
        channel_id: r.channel_id,
        code: r.code,
        name: r.name,
        commission_pct: num(r.commission_pct),
        balance: num(r.balance),
        last_deposit: r.last_deposit,
        adjustments_total: num(r.adjustments_total),
      }))
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = plats.find((p) => p.channel_id === openId) ?? null;

  useEffect(() => {
    if (!open) {
      setRows([]);
      return;
    }
    setPct(String(open.commission_pct));
    supabase
      .from('v_platform_ledger')
      .select('kind,ref_id,at,amount,description')
      .eq('channel_id', open.channel_id)
      .order('at', { ascending: false })
      .limit(150)
      .then(({ data }) =>
        setRows((data ?? []).map((r: any) => ({ ...r, amount: num(r.amount) })) as Row[])
      );
  }, [open?.channel_id, plats]); // eslint-disable-line react-hooks/exhaustive-deps

  async function savePct() {
    if (!open) return;
    const v = parseFloat(pct);
    if (!(v >= 0 && v <= 100)) return setError('La comisión debe estar entre 0 y 100.');
    const { error } = await supabase.from('sales_channels').update({ commission_pct: v }).eq('id', open.channel_id);
    if (error) return setError('No se pudo guardar la comisión.');
    setError(null);
    load();
  }

  async function undo(settlementId: string) {
    if (!confirm('¿Deshacer este depósito? El saldo de la plataforma volverá a subir.')) return;
    const { error } = await supabase.from('platform_settlements').delete().eq('id', settlementId);
    if (error) return setError('No se pudo deshacer el depósito.');
    load();
  }

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Plataformas</h1>
      <p className="text-sm text-[var(--muted)]">
        Lo que Rappi, Uber Eats y DiDi te deben por pedidos marcados &quot;A espera de pago&quot;.
      </p>

      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}
      {loading && <p className="text-[var(--muted)]">Cargando…</p>}

      {!open && (
        <ul className="grid gap-3">
          {plats.map((p) => (
            <li key={p.channel_id}>
              <button className="card w-full text-left" onClick={() => setOpenId(p.channel_id)}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-lg font-bold">{p.name}</p>
                    <p className="text-xs text-[var(--muted)]">
                      Comisión {p.commission_pct}%
                      {p.last_deposit ? ` · último depósito ${fmtDay(p.last_deposit)}` : ''}
                    </p>
                  </div>
                  <p className="text-right text-lg font-bold" style={{ color: p.balance < -0.005 ? RED : p.balance > 0.005 ? GREEN : 'inherit' }}>
                    {balanceText(p.balance)}
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <>
          <button className="btn w-fit" onClick={() => setOpenId(null)}>
            ← Todas las plataformas
          </button>
          <section className="card">
            <p className="text-sm text-[var(--muted)]">{open.name}</p>
            <p className="text-3xl font-bold" style={{ color: open.balance < -0.005 ? RED : 'inherit' }}>
              {balanceText(open.balance)}
            </p>
            {Math.abs(open.adjustments_total) > 0.005 && (
              <p className="mt-1 text-sm text-[var(--muted)]">Ajustes acumulados: {money(open.adjustments_total)}</p>
            )}
            <button className="btn btn-cta mt-3 w-full" onClick={() => setDepositFor(open)}>
              Registrar depósito
            </button>
          </section>

          <section className="card">
            <label className="flex items-center justify-between gap-2 text-sm">
              Comisión de {open.name} (%)
              <span className="flex items-center gap-2">
                <input
                  className="field w-24 text-right"
                  inputMode="decimal"
                  value={pct}
                  onChange={(e) => setPct(e.target.value)}
                />
                <button className="btn min-h-[44px] px-3" onClick={savePct}>
                  Guardar
                </button>
              </span>
            </label>
            <p className="mt-1 text-xs text-[var(--muted)]">Aplica a los pedidos nuevos; los anteriores conservan su comisión.</p>
          </section>

          <section className="card">
            <h2 className="text-lg font-bold">Movimientos</h2>
            {rows.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--muted)]">Todavía no hay movimientos.</p>
            ) : (
              <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
                {rows.map((r) => (
                  <li key={r.kind + r.ref_id} className="flex items-start justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{r.description}</p>
                      <p className="text-xs text-[var(--muted)]">{fmtDateTime(r.at)}</p>
                      {r.kind === 'deposito' && (
                        <button className="mt-1 text-xs underline" onClick={() => undo(r.ref_id)}>
                          Deshacer depósito y ajuste
                        </button>
                      )}
                    </div>
                    <p className="shrink-0 font-semibold" style={{ color: r.amount < 0 ? RED : GREEN }}>
                      {r.amount > 0 ? '+' : ''}
                      {money(r.amount)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {depositFor && (
        <DepositModal
          plat={depositFor}
          onClose={() => setDepositFor(null)}
          onDone={() => {
            setDepositFor(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function DepositModal({ plat, onClose, onDone }: { plat: Plat; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayMx());
  const [notes, setNotes] = useState('');
  const [adjust, setAdjust] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const value = parseFloat(amount);
  const valid = value >= 0;
  const diff = valid ? Math.round((plat.balance - value) * 100) / 100 : 0;

  async function save() {
    setBusy(true);
    setErr(null);
    const { error } = await supabase.rpc('fn_register_platform_deposit', {
      p_channel: plat.channel_id,
      p_amount: value,
      p_adjust: adjust,
      p_date: date,
      p_notes: notes,
    });
    setBusy(false);
    if (error) return setErr(error.message);
    onDone();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Registrar depósito">
      <div className="w-full rounded-t-2xl bg-[var(--paper)] p-5 desk:max-w-md desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold">Depósito de {plat.name}</h2>
        <p className="text-sm text-[var(--muted)]">Saldo actual: {balanceText(plat.balance)}</p>

        <div className="mt-3 grid gap-2">
          <input className="field text-right" inputMode="decimal" placeholder="Monto que te depositaron" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          <input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <input className="field" placeholder="Nota (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} />

          <label className="flex min-h-[44px] items-center gap-3 rounded-[10px] border px-3" style={{ borderColor: 'var(--line)' }}>
            <input type="checkbox" className="h-5 w-5" checked={adjust} onChange={(e) => setAdjust(e.target.checked)} />
            <span className="text-sm font-medium">Ajustar la diferencia para dejar la cuenta en $0</span>
          </label>

          {valid && (
            <p className="text-sm" style={{ color: Math.abs(diff) < 0.005 ? GREEN : adjust ? RED : 'inherit' }}>
              {Math.abs(diff) < 0.005
                ? 'El depósito cuadra exacto con el saldo.'
                : diff > 0
                  ? adjust
                    ? `Te depositaron ${money(diff)} de menos. Se registrará como ajuste y la cuenta queda en $0.`
                    : `Faltan ${money(diff)}; seguirán como saldo pendiente.`
                  : adjust
                    ? `Te depositaron ${money(-diff)} de más. Se registrará como ajuste a favor y la cuenta queda en $0.`
                    : `Quedará un saldo a favor de la plataforma de ${money(-diff)}.`}
            </p>
          )}
          {err && (
            <p role="alert" className="text-sm" style={{ color: RED }}>
              {err}
            </p>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-cta" disabled={busy || !valid} onClick={save}>
            {busy ? 'Guardando…' : 'Registrar'}
          </button>
        </div>
      </div>
    </div>
  );
}

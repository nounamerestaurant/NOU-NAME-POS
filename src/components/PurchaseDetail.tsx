'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDay } from '@/lib/dates';
import { fmtQty, fmtUnitCost } from '@/lib/units';

type Item = {
  id: string;
  name: string;
  unit: string;
  portion: number | null;
  qty: number;
  unitCost: number;
  expected: string; // órdenes esperadas
  real: string; // órdenes que rindió
};
type Head = { date: string; total: number; paidFrom: string; method: string | null; notes: string | null; supplier: string | null };

const METHOD: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' };
const num = (v: unknown) => Number(v ?? 0);
const show = (v: unknown) => (v == null ? '' : String(+Number(v).toFixed(2)));

/** Detalle de una compra: renglones, costos y rendimiento (órdenes que rindió) editable. */
export default function PurchaseDetail({ purchaseId, onClose, onChanged }: { purchaseId: string; onClose: () => void; onChanged?: () => void }) {
  const [head, setHead] = useState<Head | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    supabase
      .from('purchases')
      .select(
        'purchase_date,total,paid_from,payment_method,notes,suppliers(name),' +
          'purchase_items(id,quantity,unit_cost,yield_expected,yield_real,ingredients(name,unit,portion_qty))'
      )
      .eq('id', purchaseId)
      .single()
      .then(({ data, error }) => {
        if (error || !data) return setMsg({ ok: false, text: 'No se pudo cargar la compra.' });
        const d = data as any;
        setHead({ date: d.purchase_date, total: num(d.total), paidFrom: d.paid_from, method: d.payment_method, notes: d.notes, supplier: d.suppliers?.name ?? null });
        setItems(
          (d.purchase_items ?? []).map((i: any) => ({
            id: i.id,
            name: i.ingredients?.name ?? '?',
            unit: i.ingredients?.unit ?? 'pza',
            portion: i.ingredients?.portion_qty == null ? null : num(i.ingredients.portion_qty),
            qty: num(i.quantity),
            unitCost: num(i.unit_cost),
            expected: show(i.yield_expected),
            real: show(i.yield_real),
          }))
        );
      });
  }, [purchaseId]);

  const patch = (id: string, p: Partial<Item>) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));

  async function save() {
    setBusy(true);
    setMsg(null);
    let failed = false;
    for (const it of items) {
      if (it.portion == null && it.expected === '' && it.real === '') continue;
      const exp = it.expected === '' ? null : parseFloat(it.expected);
      const real = it.real === '' ? null : parseFloat(it.real);
      const { error } = await supabase.from('purchase_items').update({ yield_expected: exp, yield_real: real }).eq('id', it.id);
      if (error) failed = true;
    }
    setBusy(false);
    if (failed) return setMsg({ ok: false, text: 'No se pudo guardar todo. Revisa tu conexión.' });
    setMsg({ ok: true, text: 'Rendimiento guardado. Los costeos ya lo toman en cuenta.' });
    onChanged?.();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Detalle de la compra">
      <div className="flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-lg desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-y-auto p-5">
          <h2 className="text-lg font-bold">Compra{head?.supplier ? ` · ${head.supplier}` : ''}</h2>
          {head && (
            <p className="text-sm text-[var(--muted)]">
              {fmtDay(head.date)} · {money(head.total)} · {head.method ? `${METHOD[head.method] ?? head.method} · ` : ''}
              {head.paidFrom === 'caja' ? 'De caja' : 'Banco / otro'}
            </p>
          )}
          {head?.notes && <p className="mt-1 text-sm">{head.notes}</p>}

          <ul className="mt-3 grid gap-3">
            {items.map((it) => (
              <li key={it.id} className="rounded-[10px] border p-3" style={{ borderColor: 'var(--line)' }}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{it.name}</span>
                  <span className="text-sm font-semibold">{money(it.qty * it.unitCost)}</span>
                </div>
                <p className="text-xs text-[var(--muted)]">
                  {fmtQty(it.qty, it.unit)} · {fmtUnitCost(it.unitCost, it.unit)}
                </p>
                {(it.portion != null || it.expected !== '' || it.real !== '') && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="grid gap-1 text-xs">
                      Órdenes esperadas
                      <input className="field text-right" inputMode="decimal" value={it.expected} onChange={(e) => patch(it.id, { expected: e.target.value })} />
                    </label>
                    <label className="grid gap-1 text-xs">
                      Órdenes que rindió
                      <input className="field text-right" inputMode="decimal" value={it.real} onChange={(e) => patch(it.id, { real: e.target.value })} placeholder="sin capturar" />
                    </label>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {msg && (
            <p role={msg.ok ? 'status' : 'alert'} className="mt-3 text-sm" style={{ color: msg.ok ? '#1E5B2A' : '#B42318' }}>
              {msg.text}
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 border-t p-4" style={{ borderColor: 'var(--line)' }}>
          <button className="btn" onClick={onClose}>
            Cerrar
          </button>
          <button className="btn btn-cta" disabled={busy || items.length === 0} onClick={save}>
            {busy ? 'Guardando…' : 'Guardar rendimiento'}
          </button>
        </div>
      </div>
    </div>
  );
}

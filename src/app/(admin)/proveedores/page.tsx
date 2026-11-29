'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDay } from '@/lib/dates';
import { fmtQty, fmtUnitCost } from '@/lib/units';
import PurchaseDetail from '@/components/PurchaseDetail';

type Sup = {
  id: string; name: string; phone: string | null; contact_name: string | null;
  category: string | null; notes: string | null; is_active: boolean;
};
type Totals = Record<string, { purchases: number; count: number; expenses: number }>;
type PurchaseRow = {
  id: string; date: string; total: number; method: string | null;
  items: { name: string; unit: string; qty: number; unitCost: number }[];
};
type ExpRow = { id: string; date: string; concept: string | null; cat: string | null; amount: number };

const RED = '#B42318';
const num = (v: unknown) => Number(v ?? 0);

export default function ProveedoresPage() {
  const [sups, setSups] = useState<Sup[]>([]);
  const [totals, setTotals] = useState<Totals>({});
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Sup | 'new' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, p, e] = await Promise.all([
      supabase.from('suppliers').select('id,name,phone,contact_name,category,notes,is_active').order('name'),
      supabase.from('purchases').select('supplier_id,total').not('supplier_id', 'is', null),
      supabase.from('expenses').select('supplier_id,amount').not('supplier_id', 'is', null),
    ]);
    if (s.error) {
      setError('No se pudieron cargar los proveedores. ¿Ya corriste la migración 014 en Supabase?');
      setLoading(false);
      return;
    }
    setError(null);
    setSups((s.data ?? []) as Sup[]);
    const t: Totals = {};
    for (const r of (p.data ?? []) as any[]) {
      t[r.supplier_id] ??= { purchases: 0, count: 0, expenses: 0 };
      t[r.supplier_id].purchases += num(r.total);
      t[r.supplier_id].count += 1;
    }
    for (const r of (e.data ?? []) as any[]) {
      t[r.supplier_id] ??= { purchases: 0, count: 0, expenses: 0 };
      t[r.supplier_id].expenses += num(r.amount);
    }
    setTotals(t);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = sups.find((x) => x.id === openId) ?? null;
  const list = sups.filter((x) => (x.name + ' ' + (x.category ?? '')).toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Proveedores</h1>
        {!open && (
          <button className="btn btn-cta" onClick={() => setEditing('new')}>
            + Nuevo proveedor
          </button>
        )}
      </div>

      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}
      {loading && <p className="text-[var(--muted)]">Cargando…</p>}

      {!open && !loading && !error && (
        <>
          <input className="field" placeholder="Buscar proveedor" value={q} onChange={(e) => setQ(e.target.value)} />
          {list.length === 0 && <p className="text-sm text-[var(--muted)]">Aún no hay proveedores. Crea uno aquí o desde una compra.</p>}
          <ul className="grid gap-2">
            {list.map((s) => {
              const t = totals[s.id];
              return (
                <li key={s.id}>
                  <button className="card w-full text-left" style={{ opacity: s.is_active ? 1 : 0.6 }} onClick={() => setOpenId(s.id)}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-bold">{s.name}</p>
                        <p className="truncate text-xs text-[var(--muted)]">
                          {[s.category, s.phone].filter(Boolean).join(' · ') || 'Sin datos de contacto'}
                          {!s.is_active ? ' · inactivo' : ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-semibold">{money(t?.purchases ?? 0)}</p>
                        <p className="text-xs text-[var(--muted)]">{t?.count ?? 0} compras</p>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {open && <Profile sup={open} total={totals[open.id]} onBack={() => setOpenId(null)} onEdit={() => setEditing(open)} />}

      {editing && (
        <SupplierForm
          sup={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function Profile({ sup, total, onBack, onEdit }: { sup: Sup; total?: Totals[string]; onBack: () => void; onEdit: () => void }) {
  const [tab, setTab] = useState<'compras' | 'gastos' | 'datos'>('compras');
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [expenses, setExpenses] = useState<ExpRow[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);

  const load = useCallback(async () => {
    let pq = supabase
      .from('purchases')
      .select('id,purchase_date,total,payment_method,purchase_items(quantity,unit_cost,ingredients(name,unit))')
      .eq('supplier_id', sup.id)
      .order('purchase_date', { ascending: false })
      .limit(300);
    if (from) pq = pq.gte('purchase_date', from);
    if (to) pq = pq.lte('purchase_date', to);
    const [p, e] = await Promise.all([
      pq,
      supabase.from('expenses').select('id,concept,amount,expense_date,expense_categories(name)').eq('supplier_id', sup.id).order('expense_date', { ascending: false }).limit(200),
    ]);
    setPurchases(
      ((p.data ?? []) as any[]).map((r) => ({
        id: r.id, date: r.purchase_date, total: num(r.total), method: r.payment_method,
        items: (r.purchase_items ?? []).map((i: any) => ({ name: i.ingredients?.name ?? '?', unit: i.ingredients?.unit ?? 'pza', qty: num(i.quantity), unitCost: num(i.unit_cost) })),
      }))
    );
    setExpenses(((e.data ?? []) as any[]).map((r) => ({ id: r.id, date: r.expense_date, concept: r.concept, cat: r.expense_categories?.name ?? null, amount: num(r.amount) })));
  }, [sup.id, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const periodTotal = purchases.reduce((s, r) => s + r.total, 0);

  return (
    <>
      <button className="btn w-fit" onClick={onBack}>
        ← Todos los proveedores
      </button>
      <section className="card">
        <p className="text-xl font-bold">{sup.name}</p>
        <p className="text-sm text-[var(--muted)]">{[sup.category, sup.contact_name, sup.phone].filter(Boolean).join(' · ')}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
          <div>
            <p className="text-[var(--muted)]">Compras</p>
            <p className="text-lg font-bold">{money(total?.purchases ?? 0)}</p>
          </div>
          <div>
            <p className="text-[var(--muted)]">Gastos</p>
            <p className="text-lg font-bold">{money(total?.expenses ?? 0)}</p>
          </div>
          <div>
            <p className="text-[var(--muted)]"># compras</p>
            <p className="text-lg font-bold">{total?.count ?? 0}</p>
          </div>
        </div>
      </section>

      <div className="flex gap-2" role="group" aria-label="Sección">
        {([['compras', 'Historial de compras'], ['gastos', 'Gastos'], ['datos', 'Datos']] as const).map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} className="btn btn-pay min-h-[40px] px-3 text-sm" onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'compras' && (
        <section className="grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs">
              Desde
              <input className="field" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs">
              Hasta
              <input className="field" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <p className="text-sm text-[var(--muted)]">
            {purchases.length} compras en este filtro · <strong>{money(periodTotal)}</strong>
          </p>
          {purchases.length === 0 && <p className="text-sm text-[var(--muted)]">Sin compras registradas a este proveedor.</p>}
          {purchases.map((r) => (
            <button key={r.id} className="card text-left" onClick={() => setDetailId(r.id)}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">{fmtDay(r.date)}</span>
                <span className="font-bold">{money(r.total)}</span>
              </div>
              <ul className="mt-1 grid gap-0.5 text-xs text-[var(--muted)]">
                {r.items.map((i, k) => (
                  <li key={k}>
                    {i.name} · {fmtQty(i.qty, i.unit)} · {fmtUnitCost(i.unitCost, i.unit)} · {money(i.qty * i.unitCost)}
                  </li>
                ))}
              </ul>
            </button>
          ))}
        </section>
      )}

      {tab === 'gastos' && (
        <section className="grid gap-2">
          {expenses.length === 0 && <p className="text-sm text-[var(--muted)]">Sin gastos ligados a este proveedor.</p>}
          {expenses.map((r) => (
            <div key={r.id} className="card flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{r.concept || r.cat || 'Gasto'}</p>
                <p className="text-xs text-[var(--muted)]">
                  {fmtDay(r.date)}
                  {r.cat && r.concept ? ` · ${r.cat}` : ''}
                </p>
              </div>
              <span className="font-semibold">{money(r.amount)}</span>
            </div>
          ))}
        </section>
      )}

      {tab === 'datos' && (
        <section className="card grid gap-1 text-sm">
          <p><span className="text-[var(--muted)]">Contacto:</span> {sup.contact_name || '—'}</p>
          <p><span className="text-[var(--muted)]">Teléfono:</span> {sup.phone || '—'}</p>
          <p><span className="text-[var(--muted)]">Qué vende:</span> {sup.category || '—'}</p>
          <p><span className="text-[var(--muted)]">Notas:</span> {sup.notes || '—'}</p>
          <button className="btn mt-2" onClick={onEdit}>
            Editar datos
          </button>
        </section>
      )}

      {detailId && <PurchaseDetail purchaseId={detailId} onClose={() => setDetailId(null)} onChanged={load} />}
    </>
  );
}

// ---------------------------------------------------------------------------------------------
function SupplierForm({ sup, onClose, onSaved }: { sup: Sup | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(sup?.name ?? '');
  const [phone, setPhone] = useState(sup?.phone ?? '');
  const [contact, setContact] = useState(sup?.contact_name ?? '');
  const [category, setCategory] = useState(sup?.category ?? '');
  const [notes, setNotes] = useState(sup?.notes ?? '');
  const [active, setActive] = useState(sup?.is_active ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) return setErr('El proveedor necesita un nombre.');
    setBusy(true);
    setErr(null);
    const row = {
      name: name.trim(), phone: phone.trim() || null, contact_name: contact.trim() || null,
      category: category.trim() || null, notes: notes.trim() || null, is_active: active,
    };
    const { error } = sup ? await supabase.from('suppliers').update(row).eq('id', sup.id) : await supabase.from('suppliers').insert(row);
    setBusy(false);
    if (error) return setErr(error.message.includes('duplicate') ? 'Ya existe un proveedor con ese nombre.' : error.message);
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Proveedor">
      <div className="max-h-[94vh] w-full overflow-y-auto rounded-t-2xl bg-[var(--paper)] p-5 desk:max-w-md desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold">{sup ? 'Editar proveedor' : 'Nuevo proveedor'}</h2>
        <div className="mt-3 grid gap-2">
          <input className="field" placeholder="Nombre o razón social" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <input className="field" placeholder="Persona de contacto" value={contact} onChange={(e) => setContact(e.target.value)} />
          <input className="field" inputMode="tel" placeholder="Teléfono" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input className="field" placeholder="Qué insumos vende (ej. pollo, abarrotes)" value={category} onChange={(e) => setCategory(e.target.value)} />
          <textarea className="field min-h-[80px]" placeholder="Notas" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Proveedor activo
          </label>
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
          <button className="btn btn-cta" disabled={busy} onClick={save}>
            {busy ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}

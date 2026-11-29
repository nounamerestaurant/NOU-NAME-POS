'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDateTime, fmtDay, todayMx } from '@/lib/dates';
import { compressImage } from '@/lib/image';
import PurchaseDetail from '@/components/PurchaseDetail';

type Tab = 'gastos' | 'compras' | 'ingresos';
type PaidFrom = 'caja' | 'banco';
type Cat = { id: string; name: string };
type Ing = { id: string; name: string; unit: string; portion_qty: number | null };

const num = (v: unknown) => Number(v ?? 0);

const UNITS: Record<string, { label: string; factor: number }[]> = {
  g: [
    { label: 'g', factor: 1 },
    { label: 'kg', factor: 1000 },
  ],
  ml: [
    { label: 'ml', factor: 1 },
    { label: 'l', factor: 1000 },
  ],
  pza: [{ label: 'pza', factor: 1 }],
};

function ErrorBox({ msg }: { msg: string | null }) {
  if (!msg) return null;
  return (
    <p className="card mt-3 text-sm" role="alert" style={{ color: '#B42318', borderColor: '#B42318' }}>
      {msg}
    </p>
  );
}

function PaidFromPicker({ value, onChange }: { value: PaidFrom; onChange: (v: PaidFrom) => void }) {
  return (
    <div className="mt-3">
      <p className="text-sm text-[var(--muted)]">¿De dónde salió el dinero?</p>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <button type="button" className={`btn ${value === 'caja' ? 'btn-primary' : ''}`} onClick={() => onChange('caja')}>
          Efectivo de caja
        </button>
        <button type="button" className={`btn ${value === 'banco' ? 'btn-primary' : ''}`} onClick={() => onChange('banco')}>
          Banco / otro
        </button>
      </div>
      {value === 'caja' && (
        <p className="mt-1 text-xs text-[var(--muted)]">Se descuenta solo del arqueo. Necesitas la caja abierta.</p>
      )}
    </div>
  );
}

// ======================= PIEZAS COMPARTIDAS =======================
type Method = 'efectivo' | 'transferencia' | 'tarjeta';
type Sup = { id: string; name: string };
const NEW_SUP = '__new__';
const METHOD_LABEL: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' };

function MethodPicker({ value, onChange }: { value: Method; onChange: (v: Method) => void }) {
  return (
    <div className="mt-3">
      <p className="text-sm text-[var(--muted)]">Método de pago</p>
      <div className="mt-1 grid grid-cols-3 gap-2">
        {(['efectivo', 'transferencia', 'tarjeta'] as Method[]).map((m) => (
          <button key={m} type="button" aria-pressed={value === m} className={`btn px-2 text-sm ${value === m ? 'btn-primary' : ''}`} onClick={() => onChange(m)}>
            {METHOD_LABEL[m]}
          </button>
        ))}
      </div>
    </div>
  );
}

function SupplierPicker({
  sups, supplierId, newName, onId, onName,
}: {
  sups: Sup[]; supplierId: string; newName: string; onId: (v: string) => void; onName: (v: string) => void;
}) {
  return (
    <div className="mt-3 grid gap-2">
      <select className="field" value={supplierId} onChange={(e) => onId(e.target.value)} aria-label="Proveedor">
        <option value="">Proveedor (opcional)</option>
        {sups.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
        <option value={NEW_SUP}>+ Nuevo proveedor…</option>
      </select>
      {supplierId === NEW_SUP && <input className="field" placeholder="Nombre del nuevo proveedor" value={newName} onChange={(e) => onName(e.target.value)} />}
    </div>
  );
}

async function loadSuppliers(): Promise<Sup[]> {
  const { data } = await supabase.from('suppliers').select('id,name').eq('is_active', true).order('name');
  return (data ?? []) as Sup[];
}

/** Devuelve el id del proveedor elegido; si es nuevo lo crea (o usa el que ya existe con ese nombre). */
async function resolveSupplier(supplierId: string, newName: string): Promise<string | null> {
  if (supplierId !== NEW_SUP) return supplierId || null;
  const name = newName.trim();
  if (!name) return null;
  const found = await supabase.from('suppliers').select('id').ilike('name', name).limit(1);
  if (found.data?.[0]) return found.data[0].id;
  const ins = await supabase.from('suppliers').insert({ name }).select('id').single();
  if (ins.error || !ins.data) throw new Error('No se pudo crear el proveedor.');
  return ins.data.id;
}

// ======================= GASTOS =======================
type ExpenseRow = {
  id: string;
  concept: string | null;
  amount: number;
  expense_date: string;
  paid_from: PaidFrom;
  payment_method: Method | null;
  notes: string | null;
  created_at: string | null;
  created_by_email: string | null;
  receipt_path: string | null;
  supplier: string | null;
  cat: string | null;
};

function GastosTab() {
  const [cats, setCats] = useState<Cat[]>([]);
  const [sups, setSups] = useState<Sup[]>([]);
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [cat, setCat] = useState('');
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayMx());
  const [method, setMethod] = useState<Method>('transferencia');
  const [paidFrom, setPaidFrom] = useState<PaidFrom>('banco');
  const [supplierId, setSupplierId] = useState('');
  const [newSupplier, setNewSupplier] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [detail, setDetail] = useState<ExpenseRow | null>(null);

  const load = useCallback(async () => {
    const [c, e, s] = await Promise.all([
      supabase.from('expense_categories').select('id,name').order('name'),
      supabase
        .from('expenses')
        .select('id,concept,amount,expense_date,paid_from,payment_method,notes,created_at,created_by_email,receipt_path,suppliers(name),expense_categories(name)')
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false, nullsFirst: false })
        .limit(40),
      loadSuppliers(),
    ]);
    setCats(c.data ?? []);
    setSups(s);
    setRows(
      (e.data ?? []).map((r: any) => ({
        id: r.id,
        concept: r.concept,
        amount: num(r.amount),
        expense_date: r.expense_date,
        paid_from: r.paid_from,
        payment_method: r.payment_method,
        notes: r.notes,
        created_at: r.created_at,
        created_by_email: r.created_by_email,
        receipt_path: r.receipt_path,
        supplier: r.suppliers?.name ?? null,
        cat: r.expense_categories?.name ?? null,
      }))
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function chooseMethod(m: Method) {
    setMethod(m);
    setPaidFrom(m === 'efectivo' ? 'caja' : 'banco'); // efectivo sale de la caja; lo demás, del banco
  }

  async function save() {
    setBusy(true);
    setError(null);
    setOk(false);
    try {
      const supplier_id = await resolveSupplier(supplierId, newSupplier);
      let receipt_path: string | null = null;
      if (file) {
        const blob = await compressImage(file);
        const path = `${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from('comprobantes').upload(path, blob, { contentType: 'image/jpeg' });
        if (up.error) throw new Error('No se pudo subir el comprobante. ¿Ya corriste la migración 015 de Supabase?');
        receipt_path = path;
      }
      const { error } = await supabase.from('expenses').insert({
        category_id: cat || null,
        concept: concept.trim() || null,
        amount: parseFloat(amount),
        expense_date: date,
        paid_from: paidFrom,
        payment_method: method,
        supplier_id,
        notes: notes.trim() || null,
        receipt_path,
      });
      if (error) throw new Error(error.message);
      setConcept('');
      setAmount('');
      setNotes('');
      setFile(null);
      setSupplierId('');
      setNewSupplier('');
      setOk(true);
      load();
    } catch (e: any) {
      setError(e.message ?? 'No se pudo guardar el gasto.');
    } finally {
      setBusy(false);
    }
  }

  const valid = parseFloat(amount) > 0 && (cat !== '' || concept.trim() !== '') && (supplierId !== NEW_SUP || newSupplier.trim() !== '');

  return (
    <>
      <section className="card">
        <h2 className="text-lg font-bold">Nuevo gasto</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {cats.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`btn min-h-[40px] px-3 text-sm ${cat === c.id ? 'btn-primary' : ''}`}
              onClick={() => setCat(cat === c.id ? '' : c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
        <input className="field mt-3" placeholder="Concepto (ej. Pago repartidor, tanque de gas)" value={concept} onChange={(e) => setConcept(e.target.value)} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input className="field text-lg" inputMode="decimal" placeholder="Monto" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <SupplierPicker sups={sups} supplierId={supplierId} newName={newSupplier} onId={setSupplierId} onName={setNewSupplier} />
        <MethodPicker value={method} onChange={chooseMethod} />
        <PaidFromPicker value={paidFrom} onChange={setPaidFrom} />
        <textarea className="field mt-3 min-h-[64px]" placeholder="Notas (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <label className="mt-3 grid gap-1 text-sm">
          <span className="text-[var(--muted)]">Foto del comprobante (opcional)</span>
          <input type="file" accept="image/*" capture="environment" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <button className="btn btn-primary mt-4 w-full" disabled={busy || !valid} onClick={save}>
          {busy ? 'Guardando…' : 'Guardar gasto'}
        </button>
        {ok && <p className="mt-2 text-sm" style={{ color: '#1E5B2A' }}>Gasto guardado.</p>}
        <ErrorBox msg={error} />
      </section>

      <section className="card mt-4">
        <h2 className="text-lg font-bold">Últimos gastos</h2>
        <p className="text-xs text-[var(--muted)]">Toca un gasto para ver todo su detalle.</p>
        {rows.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Aún no hay gastos registrados.</p>}
        <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
          {rows.map((r) => (
            <li key={r.id}>
              <button className="flex w-full items-center justify-between gap-2 py-2 text-left" onClick={() => setDetail(r)}>
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.concept || r.cat}</p>
                  <p className="truncate text-xs text-[var(--muted)]">
                    {fmtDay(r.expense_date)} · {r.cat && r.concept ? `${r.cat} · ` : ''}
                    {r.payment_method ? METHOD_LABEL[r.payment_method] : r.paid_from === 'caja' ? 'Caja' : 'Banco'}
                    {r.receipt_path ? ' · 📎' : ''}
                  </p>
                </div>
                <span className="shrink-0 font-semibold">{money(r.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {detail && (
        <ExpenseDetail
          row={detail}
          onClose={() => setDetail(null)}
          onDeleted={() => {
            setDetail(null);
            load();
          }}
        />
      )}
    </>
  );
}

function ExpenseDetail({ row, onClose, onDeleted }: { row: ExpenseRow; onClose: () => void; onDeleted: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!row.receipt_path) return;
    supabase.storage
      .from('comprobantes')
      .createSignedUrl(row.receipt_path, 600)
      .then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [row.receipt_path]);

  async function remove() {
    if (!window.confirm('¿Borrar este gasto? Si salió de caja, también se quita de la caja.')) return;
    const { error } = await supabase.from('expenses').delete().eq('id', row.id);
    if (error) return setErr(error.message);
    if (row.receipt_path) await supabase.storage.from('comprobantes').remove([row.receipt_path]);
    onDeleted();
  }

  const fields: [string, string][] = [
    ['Fecha del gasto', fmtDay(row.expense_date)],
    ['Registrado', row.created_at ? fmtDateTime(row.created_at) : 'Sin dato (gasto anterior)'],
    ['Registrado por', row.created_by_email ?? 'Sin dato'],
    ['Categoría', row.cat ?? '—'],
    ['Monto', money(row.amount)],
    ['Método de pago', row.payment_method ? METHOD_LABEL[row.payment_method] : '—'],
    ['Salió de', row.paid_from === 'caja' ? 'Caja' : 'Banco / otro'],
    ['Proveedor', row.supplier ?? '—'],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Detalle del gasto">
      <div className="flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-md desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-y-auto p-5">
          <h2 className="text-lg font-bold">{row.concept || row.cat || 'Gasto'}</h2>
          <dl className="mt-3 grid gap-2 text-sm">
            {fields.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-[var(--muted)]">{k}</dt>
                <dd className="text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3">
            <p className="text-sm text-[var(--muted)]">Descripción</p>
            <p className="text-sm">{row.concept || '—'}</p>
          </div>
          <div className="mt-3">
            <p className="text-sm text-[var(--muted)]">Notas</p>
            <p className="whitespace-pre-wrap text-sm">{row.notes || '—'}</p>
          </div>
          <div className="mt-3">
            <p className="text-sm text-[var(--muted)]">Comprobante</p>
            {!row.receipt_path && <p className="text-sm">Sin comprobante adjunto.</p>}
            {row.receipt_path && !url && <p className="text-sm text-[var(--muted)]">Cargando…</p>}
            {url && (
              <a href={url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="Comprobante del gasto" className="mt-1 max-h-72 w-full rounded-[10px] border object-contain" style={{ borderColor: 'var(--line)' }} />
              </a>
            )}
          </div>
          <ErrorBox msg={err} />
        </div>
        <div className="grid grid-cols-2 gap-2 border-t p-4" style={{ borderColor: 'var(--line)' }}>
          <button className="btn" onClick={remove}>
            Borrar gasto
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

// ======================= COMPRAS =======================
type Line = { ingredientId: string; qty: string; unitIdx: number; total: string; yieldReal: string };
type PurchaseRow = { id: string; purchase_date: string; total: number; paid_from: PaidFrom; method: string | null; supplier: string | null };

const emptyLine = (): Line => ({ ingredientId: '', qty: '', unitIdx: 0, total: '', yieldReal: '' });

function ComprasTab() {
  const [ings, setIngs] = useState<Ing[]>([]);
  const [sups, setSups] = useState<Sup[]>([]);
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [supplierId, setSupplierId] = useState('');
  const [newSupplier, setNewSupplier] = useState('');
  const [date, setDate] = useState(todayMx());
  const [method, setMethod] = useState<Method>('transferencia');
  const [paidFrom, setPaidFrom] = useState<PaidFrom>('banco');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('g');
  const [showNew, setShowNew] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [i, p, s] = await Promise.all([
      supabase.from('ingredients').select('id,name,unit,portion_qty').eq('is_active', true).order('name'),
      supabase
        .from('purchases')
        .select('id,purchase_date,total,paid_from,payment_method,suppliers(name)')
        .order('purchase_date', { ascending: false })
        .limit(15),
      loadSuppliers(),
    ]);
    setIngs(((i.data ?? []) as any[]).map((x) => ({ id: x.id, name: x.name, unit: x.unit, portion_qty: x.portion_qty == null ? null : Number(x.portion_qty) })));
    setSups(s);
    setRows(
      (p.data ?? []).map((r: any) => ({
        id: r.id,
        purchase_date: r.purchase_date,
        total: num(r.total),
        paid_from: r.paid_from,
        method: r.payment_method,
        supplier: r.suppliers?.name ?? null,
      }))
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const patch = (idx: number, p: Partial<Line>) => setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...p } : l)));

  const ingOf = (id: string) => ings.find((x) => x.id === id);
  const valid = lines.filter((l) => l.ingredientId && parseFloat(l.qty) > 0 && parseFloat(l.total) > 0);
  const grand = valid.reduce((s, l) => s + parseFloat(l.total), 0);

  function chooseMethod(m: Method) {
    setMethod(m);
    setPaidFrom(m === 'efectivo' ? 'caja' : 'banco');
  }

  async function addIngredient() {
    setError(null);
    const { error } = await supabase.from('ingredients').insert({ name: newName.trim(), unit: newUnit });
    if (error) return setError(error.message.includes('duplicate') ? 'Ya existe un insumo con ese nombre.' : error.message);
    setNewName('');
    setShowNew(false);
    load();
  }

  async function save() {
    setBusy(true);
    setError(null);
    setOk(false);
    try {
      const supplier_id = await resolveSupplier(supplierId, newSupplier);
      const items = valid.map((l) => {
        const ing = ingOf(l.ingredientId)!;
        const factor = UNITS[ing.unit][l.unitIdx].factor;
        const base = parseFloat(l.qty) * factor; // se guarda en unidad base (g, ml, pza)
        const expected = ing.portion_qty && ing.portion_qty > 0 ? Math.round((base / ing.portion_qty) * 100) / 100 : null;
        const real = parseFloat(l.yieldReal);
        return {
          ingredient_id: l.ingredientId,
          quantity: base,
          line_total: parseFloat(l.total),
          yield_expected: expected,
          yield_real: expected !== null && real > 0 ? real : null,
        };
      });
      const { error } = await supabase.rpc('fn_register_purchase', {
        p: { supplier_id, purchase_date: date, paid_from: paidFrom, payment_method: method, items },
      });
      if (error) throw new Error(error.message);
      setLines([emptyLine()]);
      setSupplierId('');
      setNewSupplier('');
      setOk(true);
      load();
    } catch (e: any) {
      setError(e.message ?? 'No se pudo guardar la compra.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm('¿Borrar esta compra? Se quita también del inventario y de la caja (si fue en efectivo).')) return;
    const { error } = await supabase.from('purchases').delete().eq('id', id);
    if (error) setError(error.message);
    else load();
  }

  return (
    <>
      <section className="card">
        <h2 className="text-lg font-bold">Nueva compra de insumos</h2>
        <p className="text-sm text-[var(--muted)]">Entra al inventario y actualiza el costo de cada insumo.</p>

        <div className="mt-3">
          <input className="field w-full" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Fecha de la compra" />
        </div>
        <SupplierPicker sups={sups} supplierId={supplierId} newName={newSupplier} onId={setSupplierId} onName={setNewSupplier} />

        <div className="mt-4 grid gap-3">
          {lines.map((l, idx) => {
            const ing = ingOf(l.ingredientId);
            const opts = ing ? UNITS[ing.unit] : [];
            const unitCost = ing && parseFloat(l.qty) > 0 && parseFloat(l.total) > 0 ? parseFloat(l.total) / parseFloat(l.qty) : null;
            const base = ing && parseFloat(l.qty) > 0 ? parseFloat(l.qty) * opts[l.unitIdx].factor : 0;
            const expected = ing?.portion_qty && ing.portion_qty > 0 && base > 0 ? base / ing.portion_qty : null;
            const real = parseFloat(l.yieldReal);
            return (
              <div key={idx} className="rounded-[10px] border p-3" style={{ borderColor: 'var(--line)' }}>
                <select className="field" value={l.ingredientId} onChange={(e) => patch(idx, { ingredientId: e.target.value, unitIdx: 0, yieldReal: '' })} aria-label="Insumo">
                  <option value="">Elige el insumo…</option>
                  {ings.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <input className="field" inputMode="decimal" placeholder="Cantidad" value={l.qty} onChange={(e) => patch(idx, { qty: e.target.value })} />
                  <select className="field" value={l.unitIdx} onChange={(e) => patch(idx, { unitIdx: Number(e.target.value) })} disabled={!ing} aria-label="Unidad">
                    {opts.map((o, i) => (
                      <option key={o.label} value={i}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <input className="field" inputMode="decimal" placeholder="Total $" value={l.total} onChange={(e) => patch(idx, { total: e.target.value })} />
                </div>

                {expected !== null && (
                  <div className="mt-2 grid grid-cols-2 items-end gap-2">
                    <p className="text-sm">
                      Deberían salir <strong>{+expected.toFixed(1)}</strong> órdenes
                    </p>
                    <label className="grid gap-1 text-xs">
                      ¿Cuántas te rindieron? (opcional)
                      <input className="field text-right" inputMode="decimal" placeholder={String(+expected.toFixed(1))} value={l.yieldReal} onChange={(e) => patch(idx, { yieldReal: e.target.value })} />
                    </label>
                    {real > 0 && (
                      <p className="col-span-2 text-xs" style={{ color: real < expected ? '#8A5A00' : '#1E5B2A' }}>
                        Rendimiento {Math.round((real / expected) * 100)}%
                        {real < expected ? ': el costo por orden sube en los costeos.' : '.'}
                      </p>
                    )}
                  </div>
                )}

                <div className="mt-1 flex items-center justify-between text-xs text-[var(--muted)]">
                  <span>{unitCost !== null && ing ? `≈ ${money(unitCost)} por ${opts[l.unitIdx].label}` : ' '}</span>
                  {lines.length > 1 && (
                    <button className="underline" onClick={() => setLines((ls) => ls.filter((_, i) => i !== idx))}>
                      Quitar renglón
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
            + Otro renglón
          </button>
          <button className="btn" onClick={() => setShowNew(!showNew)}>
            + Insumo nuevo
          </button>
        </div>

        {showNew && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            <input className="field col-span-2" placeholder="Nombre del insumo" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <select className="field" value={newUnit} onChange={(e) => setNewUnit(e.target.value)} aria-label="Unidad base">
              <option value="g">gramos</option>
              <option value="ml">mililitros</option>
              <option value="pza">piezas</option>
            </select>
            <button className="btn col-span-3" disabled={!newName.trim()} onClick={addIngredient}>
              Crear insumo
            </button>
          </div>
        )}

        <MethodPicker value={method} onChange={chooseMethod} />
        <PaidFromPicker value={paidFrom} onChange={setPaidFrom} />

        <div className="mt-4 flex items-baseline justify-between">
          <span className="text-[var(--muted)]">Total de la compra</span>
          <span className="text-2xl font-bold">{money(grand)}</span>
        </div>
        <button className="btn btn-primary mt-3 w-full" disabled={busy || valid.length === 0 || (supplierId === NEW_SUP && !newSupplier.trim())} onClick={save}>
          {busy ? 'Guardando…' : 'Guardar compra'}
        </button>
        {ok && <p className="mt-2 text-sm" style={{ color: '#1E5B2A' }}>Compra guardada e inventario actualizado.</p>}
        <ErrorBox msg={error} />
      </section>

      <section className="card mt-4">
        <h2 className="text-lg font-bold">Últimas compras</h2>
        <p className="text-xs text-[var(--muted)]">Toca una compra para ver sus renglones y editar cuántas órdenes rindió.</p>
        {rows.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Aún no hay compras registradas.</p>}
        <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-2">
              <button className="min-w-0 flex-1 text-left" onClick={() => setDetailId(r.id)}>
                <p className="truncate font-medium">{r.supplier ?? 'Sin proveedor'}</p>
                <p className="text-xs text-[var(--muted)]">
                  {fmtDay(r.purchase_date)} · {r.method ? METHOD_LABEL[r.method] ?? r.method : r.paid_from === 'caja' ? 'Caja' : 'Banco'}
                </p>
              </button>
              <div className="flex shrink-0 items-center gap-3">
                <span className="font-semibold">{money(r.total)}</span>
                <button className="text-sm underline" onClick={() => remove(r.id)}>
                  Borrar
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {detailId && <PurchaseDetail purchaseId={detailId} onClose={() => setDetailId(null)} onChanged={load} />}
    </>
  );
}

// ======================= OTROS INGRESOS =======================
type IncomeRow = { id: string; concept: string; amount: number; income_date: string };

function IngresosTab() {
  const [rows, setRows] = useState<IncomeRow[]>([]);
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayMx());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('other_incomes')
      .select('id,concept,amount,income_date')
      .order('income_date', { ascending: false })
      .limit(25);
    setRows((data ?? []).map((r: any) => ({ ...r, amount: num(r.amount) })));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    const { error } = await supabase
      .from('other_incomes')
      .insert({ concept: concept.trim(), amount: parseFloat(amount), income_date: date });
    setBusy(false);
    if (error) return setError(error.message);
    setConcept('');
    setAmount('');
    load();
  }

  async function remove(id: string) {
    if (!window.confirm('¿Borrar este ingreso?')) return;
    const { error } = await supabase.from('other_incomes').delete().eq('id', id);
    if (error) setError(error.message);
    else load();
  }

  return (
    <>
      <section className="card">
        <h2 className="text-lg font-bold">Otro ingreso</h2>
        <p className="text-sm text-[var(--muted)]">Dinero que entra y no viene de una venta del POS (ej. aportación, reembolso).</p>
        <input className="field mt-3" placeholder="Concepto" value={concept} onChange={(e) => setConcept(e.target.value)} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input className="field text-lg" inputMode="decimal" placeholder="Monto" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button className="btn btn-primary mt-4 w-full" disabled={busy || !concept.trim() || !(parseFloat(amount) > 0)} onClick={save}>
          Guardar ingreso
        </button>
        <ErrorBox msg={error} />
      </section>

      <section className="card mt-4">
        <h2 className="text-lg font-bold">Últimos ingresos</h2>
        {rows.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Aún no hay ingresos extra.</p>}
        <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-2">
              <div>
                <p className="font-medium">{r.concept}</p>
                <p className="text-xs text-[var(--muted)]">{fmtDay(r.income_date)}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold">{money(r.amount)}</span>
                <button className="text-sm underline" onClick={() => remove(r.id)}>
                  Borrar
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

// ======================= PÁGINA =======================
export default function ComprasGastosPage() {
  const [tab, setTab] = useState<Tab>('gastos');
  const TABS: { id: Tab; label: string }[] = [
    { id: 'gastos', label: 'Gastos' },
    { id: 'compras', label: 'Compras de insumos' },
    { id: 'ingresos', label: 'Otros ingresos' },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Compras y gastos</h1>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-3">
        {TABS.map((t) => (
          <button key={t.id} className={`btn shrink-0 ${tab === t.id ? 'btn-primary' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'gastos' && <GastosTab />}
      {tab === 'compras' && <ComprasTab />}
      {tab === 'ingresos' && <IngresosTab />}
    </div>
  );
}

'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDay, todayMx } from '@/lib/dates';

type Tab = 'gastos' | 'compras' | 'ingresos';
type PaidFrom = 'caja' | 'banco';
type Cat = { id: string; name: string };
type Ing = { id: string; name: string; unit: string };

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

// ======================= GASTOS =======================
type ExpenseRow = {
  id: string;
  concept: string | null;
  amount: number;
  expense_date: string;
  paid_from: PaidFrom;
  cat: string | null;
};

function GastosTab() {
  const [cats, setCats] = useState<Cat[]>([]);
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [cat, setCat] = useState('');
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayMx());
  const [paidFrom, setPaidFrom] = useState<PaidFrom>('banco');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const load = useCallback(async () => {
    const [c, e] = await Promise.all([
      supabase.from('expense_categories').select('id,name').order('name'),
      supabase
        .from('expenses')
        .select('id,concept,amount,expense_date,paid_from,expense_categories(name)')
        .order('expense_date', { ascending: false })
        .limit(25),
    ]);
    setCats(c.data ?? []);
    setRows(
      (e.data ?? []).map((r: any) => ({
        id: r.id,
        concept: r.concept,
        amount: num(r.amount),
        expense_date: r.expense_date,
        paid_from: r.paid_from,
        cat: r.expense_categories?.name ?? null,
      }))
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    setOk(false);
    const { error } = await supabase.from('expenses').insert({
      category_id: cat || null,
      concept: concept.trim() || null,
      amount: parseFloat(amount),
      expense_date: date,
      paid_from: paidFrom,
    });
    setBusy(false);
    if (error) return setError(error.message);
    setConcept('');
    setAmount('');
    setOk(true);
    load();
  }

  async function remove(id: string) {
    if (!window.confirm('¿Borrar este gasto? Si salió de caja, también se quita de la caja.')) return;
    const { error } = await supabase.from('expenses').delete().eq('id', id);
    if (error) setError(error.message);
    else load();
  }

  const valid = parseFloat(amount) > 0 && (cat !== '' || concept.trim() !== '');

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
        <PaidFromPicker value={paidFrom} onChange={setPaidFrom} />
        <button className="btn btn-primary mt-4 w-full" disabled={busy || !valid} onClick={save}>
          Guardar gasto
        </button>
        {ok && <p className="mt-2 text-sm" style={{ color: '#1E5B2A' }}>Gasto guardado.</p>}
        <ErrorBox msg={error} />
      </section>

      <section className="card mt-4">
        <h2 className="text-lg font-bold">Últimos gastos</h2>
        {rows.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Aún no hay gastos registrados.</p>}
        <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="font-medium">{r.concept || r.cat}</p>
                <p className="text-xs text-[var(--muted)]">
                  {fmtDay(r.expense_date)} · {r.cat && r.concept ? `${r.cat} · ` : ''}
                  {r.paid_from === 'caja' ? 'Caja' : 'Banco'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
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

// ======================= COMPRAS =======================
type Line = { ingredientId: string; qty: string; unitIdx: number; total: string };
type PurchaseRow = { id: string; purchase_date: string; total: number; paid_from: PaidFrom; supplier: string | null };

const emptyLine = (): Line => ({ ingredientId: '', qty: '', unitIdx: 0, total: '' });

function ComprasTab() {
  const [ings, setIngs] = useState<Ing[]>([]);
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [supplier, setSupplier] = useState('');
  const [date, setDate] = useState(todayMx());
  const [paidFrom, setPaidFrom] = useState<PaidFrom>('banco');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('g');
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    const [i, p] = await Promise.all([
      supabase.from('ingredients').select('id,name,unit').eq('is_active', true).order('name'),
      supabase
        .from('purchases')
        .select('id,purchase_date,total,paid_from,suppliers(name)')
        .order('purchase_date', { ascending: false })
        .limit(15),
    ]);
    setIngs(i.data ?? []);
    setRows(
      (p.data ?? []).map((r: any) => ({
        id: r.id,
        purchase_date: r.purchase_date,
        total: num(r.total),
        paid_from: r.paid_from,
        supplier: r.suppliers?.name ?? null,
      }))
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const patch = (idx: number, p: Partial<Line>) =>
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...p } : l)));

  const ingOf = (id: string) => ings.find((x) => x.id === id);
  const valid = lines.filter((l) => l.ingredientId && parseFloat(l.qty) > 0 && parseFloat(l.total) > 0);
  const grand = valid.reduce((s, l) => s + parseFloat(l.total), 0);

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
    const items = valid.map((l) => {
      const ing = ingOf(l.ingredientId)!;
      const factor = UNITS[ing.unit][l.unitIdx].factor;
      return {
        ingredient_id: l.ingredientId,
        quantity: parseFloat(l.qty) * factor, // se guarda en unidad base (g, ml, pza)
        line_total: parseFloat(l.total),
      };
    });
    const { error } = await supabase.rpc('fn_register_purchase', {
      p: { supplier_name: supplier, purchase_date: date, paid_from: paidFrom, items },
    });
    setBusy(false);
    if (error) return setError(error.message);
    setLines([emptyLine()]);
    setSupplier('');
    setOk(true);
    load();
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

        <div className="mt-3 grid grid-cols-2 gap-2">
          <input className="field" placeholder="Proveedor (opcional)" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
          <input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        <div className="mt-4 grid gap-3">
          {lines.map((l, idx) => {
            const ing = ingOf(l.ingredientId);
            const opts = ing ? UNITS[ing.unit] : [];
            const unitCost = ing && parseFloat(l.qty) > 0 && parseFloat(l.total) > 0 ? parseFloat(l.total) / parseFloat(l.qty) : null;
            return (
              <div key={idx} className="rounded-[10px] border p-3" style={{ borderColor: 'var(--line)' }}>
                <select
                  className="field"
                  value={l.ingredientId}
                  onChange={(e) => patch(idx, { ingredientId: e.target.value, unitIdx: 0 })}
                  aria-label="Insumo"
                >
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

        <PaidFromPicker value={paidFrom} onChange={setPaidFrom} />

        <div className="mt-4 flex items-baseline justify-between">
          <span className="text-[var(--muted)]">Total de la compra</span>
          <span className="text-2xl font-bold">{money(grand)}</span>
        </div>
        <button className="btn btn-primary mt-3 w-full" disabled={busy || valid.length === 0} onClick={save}>
          Guardar compra
        </button>
        {ok && <p className="mt-2 text-sm" style={{ color: '#1E5B2A' }}>Compra guardada e inventario actualizado.</p>}
        <ErrorBox msg={error} />
      </section>

      <section className="card mt-4">
        <h2 className="text-lg font-bold">Últimas compras</h2>
        {rows.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Aún no hay compras registradas.</p>}
        <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-2">
              <div>
                <p className="font-medium">{r.supplier ?? 'Sin proveedor'}</p>
                <p className="text-xs text-[var(--muted)]">
                  {fmtDay(r.purchase_date)} · {r.paid_from === 'caja' ? 'Caja' : 'Banco'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold">{money(r.total)}</span>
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

'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDateTime, todayMx } from '@/lib/dates';

type Ing = {
  id: string;
  name: string;
  unit: string;
  category: string | null;
  min_stock: number;
  avg_cost: number;
  stock: number;
};
type Move = { id: string; type: string; quantity: number; notes: string | null; created_at: string };
type Status = 'out' | 'low' | 'ok';
type PanelTab = 'merma' | 'ajuste' | 'minimo' | 'historial';

const RED = '#B42318';
const AMBER_BG = '#FFF4D6';
const AMBER_TX = '#8A5A00';
const GREEN = '#1E5B2A';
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
const unitsOf = (u: string) => UNITS[u] ?? [{ label: u, factor: 1 }];
const defaultUnitIdx = (u: string) => (unitsOf(u).length > 1 ? 1 : 0); // kg / l por defecto
const round3 = (x: number) => Math.round(x * 1000) / 1000;

const trim = (x: number) => Number(x.toFixed(2)).toLocaleString('es-MX');
function fmtQty(v: number, unit: string) {
  if (unit === 'g' && Math.abs(v) >= 1000) return `${trim(v / 1000)} kg`;
  if (unit === 'ml' && Math.abs(v) >= 1000) return `${trim(v / 1000)} l`;
  return `${trim(v)} ${unit}`;
}

const statusOf = (i: Ing): Status =>
  i.stock <= 0 && (i.min_stock > 0 || i.stock < 0) ? 'out' : i.min_stock > 0 && i.stock <= i.min_stock ? 'low' : 'ok';

const CATEGORY_LABEL: Record<string, string> = {
  proteina: 'Proteínas',
  salsa: 'Salsas y aderezos',
  empaque: 'Empaques y desechables',
  abarrotes: 'Abarrotes y verduras',
  bebida: 'Bebidas',
};
const CATEGORY_ORDER = ['proteina', 'salsa', 'abarrotes', 'empaque', 'bebida'];

const REASONS = ['Caducado', 'Se quemó o salió mal', 'Se cayó', 'Consumo del personal', 'Prueba / muestra'];

const MOVE_LABEL: Record<string, string> = {
  compra: 'Compra',
  venta: 'Venta',
  merma: 'Merma',
  ajuste: 'Ajuste',
  devolucion: 'Devolución (pedido cancelado)',
};

function Alert({ msg, ok }: { msg: string | null; ok?: boolean }) {
  if (!msg) return null;
  return (
    <p className="mt-3 text-sm" role={ok ? 'status' : 'alert'} style={{ color: ok ? GREEN : RED }}>
      {msg}
    </p>
  );
}

function StatusBadge({ s, stock }: { s: Status; stock: number }) {
  if (s === 'ok') return null;
  const out = s === 'out';
  return (
    <span
      className="rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{ background: out ? '#FCE9E7' : AMBER_BG, color: out ? RED : AMBER_TX }}
    >
      {out ? (stock < 0 ? 'Negativo' : 'Agotado') : 'Stock bajo'}
    </span>
  );
}

// Campo de cantidad + selector de unidad
function QtyInput({
  unit,
  value,
  onValue,
  unitIdx,
  onUnitIdx,
  placeholder,
  label,
}: {
  unit: string;
  value: string;
  onValue: (v: string) => void;
  unitIdx: number;
  onUnitIdx: (i: number) => void;
  placeholder: string;
  label: string;
}) {
  const opts = unitsOf(unit);
  return (
    <div className="grid grid-cols-[1fr_88px] gap-2">
      <input
        className="field text-lg"
        inputMode="decimal"
        placeholder={placeholder}
        aria-label={label}
        value={value}
        onChange={(e) => onValue(e.target.value)}
      />
      <select className="field" value={unitIdx} onChange={(e) => onUnitIdx(Number(e.target.value))} aria-label="Unidad">
        {opts.map((o, i) => (
          <option key={o.label} value={i}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// ======================= Panel de un insumo =======================
function IngredientPanel({ ing, onChanged }: { ing: Ing; onChanged: () => Promise<void> }) {
  const [tab, setTab] = useState<PanelTab>('merma');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [uIdx, setUIdx] = useState(defaultUnitIdx(ing.unit));
  const factor = unitsOf(ing.unit)[uIdx].factor;
  const baseLabel = ing.unit;

  // merma
  const [mQty, setMQty] = useState('');
  const [reason, setReason] = useState('');
  const [mNote, setMNote] = useState('');
  // ajuste
  const [real, setReal] = useState('');
  const [aNote, setANote] = useState('');
  // mínimo
  const [min, setMin] = useState(ing.min_stock > 0 ? String(ing.min_stock / factor) : '');
  // historial
  const [moves, setMoves] = useState<Move[]>([]);

  useEffect(() => {
    if (tab !== 'historial') return;
    supabase
      .from('inventory_movements')
      .select('id,type,quantity,notes,created_at')
      .eq('ingredient_id', ing.id)
      .order('created_at', { ascending: false })
      .limit(15)
      .then(({ data }) => setMoves((data ?? []).map((m: any) => ({ ...m, quantity: num(m.quantity) }))));
  }, [tab, ing.id, ing.stock]);

  function switchTab(t: PanelTab) {
    setTab(t);
    setError(null);
    setDone(null);
  }

  async function save(op: () => PromiseLike<{ error: { message: string } | null }>, okMsg: string, reset: () => void) {
    setBusy(true);
    setError(null);
    setDone(null);
    const { error } = await op();
    setBusy(false);
    if (error) return setError(error.message);
    reset();
    setDone(okMsg);
    await onChanged();
  }

  // ---- merma ----
  const mBase = round3((parseFloat(mQty) || 0) * factor);
  const mValid = mBase > 0 && reason !== '';
  const saveMerma = () =>
    save(
      () =>
        supabase.from('inventory_movements').insert({
          ingredient_id: ing.id,
          type: 'merma',
          quantity: -mBase,
          unit_cost: ing.avg_cost || null,
          reference_type: 'manual',
          notes: [reason, mNote.trim()].filter(Boolean).join(' · '),
        }),
      'Merma registrada.',
      () => {
        setMQty('');
        setReason('');
        setMNote('');
      }
    );

  // ---- ajuste por conteo ----
  const realNum = parseFloat(real);
  const realBase = Number.isNaN(realNum) ? null : round3(realNum * factor);
  const delta = realBase === null ? null : round3(realBase - ing.stock);
  const saveAjuste = () =>
    save(
      () =>
        supabase.from('inventory_movements').insert({
          ingredient_id: ing.id,
          type: 'ajuste',
          quantity: delta,
          reference_type: 'manual',
          notes: aNote.trim() || 'Conteo físico',
        }),
      'Inventario ajustado.',
      () => {
        setReal('');
        setANote('');
      }
    );

  // ---- mínimo ----
  const minNum = parseFloat(min);
  const saveMin = () =>
    save(
      () => supabase.from('ingredients').update({ min_stock: round3((minNum || 0) * factor) }).eq('id', ing.id),
      'Mínimo guardado.',
      () => {}
    );

  const TABS: [PanelTab, string][] = [
    ['merma', 'Merma'],
    ['ajuste', 'Contar / ajustar'],
    ['minimo', 'Mínimo'],
    ['historial', 'Historial'],
  ];

  return (
    <div className="border-t px-4 pb-4 pt-3" style={{ borderColor: 'var(--line)' }}>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            className={`btn min-h-[40px] shrink-0 px-3 text-sm ${tab === id ? 'btn-primary' : ''}`}
            onClick={() => switchTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'merma' && (
        <div className="mt-2">
          <p className="text-sm text-[var(--muted)]">Lo que se tira o se pierde. Se resta del inventario.</p>
          <div className="mt-2">
            <QtyInput unit={ing.unit} value={mQty} onValue={setMQty} unitIdx={uIdx} onUnitIdx={setUIdx} placeholder="Cantidad perdida" label="Cantidad perdida" />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <button
                key={r}
                type="button"
                className={`btn min-h-[40px] px-3 text-sm ${reason === r ? 'btn-primary' : ''}`}
                onClick={() => setReason(reason === r ? '' : r)}
              >
                {r}
              </button>
            ))}
          </div>
          <input className="field mt-2" placeholder="Nota (opcional)" value={mNote} onChange={(e) => setMNote(e.target.value)} />
          {mBase > 0 && (
            <p className="mt-2 text-sm text-[var(--muted)]">
              Se restan {fmtQty(mBase, baseLabel)}
              {ing.avg_cost > 0 && ` · costo estimado ${money(mBase * ing.avg_cost)}`}
              {mBase > ing.stock && ' · ojo: es más de lo que el sistema dice que hay, el stock quedará negativo'}
            </p>
          )}
          <button className="btn btn-primary mt-3 w-full" disabled={busy || !mValid} onClick={saveMerma}>
            Registrar merma
          </button>
        </div>
      )}

      {tab === 'ajuste' && (
        <div className="mt-2">
          <p className="text-sm text-[var(--muted)]">
            Cuenta lo que hay físicamente y escríbelo. El sistema calcula la diferencia. Úsalo también para cargar el inventario inicial.
          </p>
          <div className="mt-2">
            <QtyInput unit={ing.unit} value={real} onValue={setReal} unitIdx={uIdx} onUnitIdx={setUIdx} placeholder="Cantidad real contada" label="Cantidad real contada" />
          </div>
          <input className="field mt-2" placeholder="Motivo (opcional)" value={aNote} onChange={(e) => setANote(e.target.value)} />
          {delta !== null && (
            <p className="mt-2 text-sm font-medium" style={{ color: delta === 0 ? GREEN : 'inherit' }}>
              {delta === 0
                ? 'Coincide con el sistema, no hay nada que ajustar.'
                : `Sistema dice ${fmtQty(ing.stock, ing.unit)} · ajuste de ${delta > 0 ? '+' : '−'}${fmtQty(Math.abs(delta), ing.unit)}`}
            </p>
          )}
          <button className="btn btn-primary mt-3 w-full" disabled={busy || delta === null || delta === 0} onClick={saveAjuste}>
            Guardar ajuste
          </button>
        </div>
      )}

      {tab === 'minimo' && (
        <div className="mt-2">
          <p className="text-sm text-[var(--muted)]">
            Cuando el stock llegue a esta cantidad o menos, el insumo aparece como “Stock bajo”. Pon 0 para quitar la alerta.
          </p>
          <div className="mt-2">
            <QtyInput unit={ing.unit} value={min} onValue={setMin} unitIdx={uIdx} onUnitIdx={setUIdx} placeholder="Stock mínimo" label="Stock mínimo" />
          </div>
          <button className="btn btn-primary mt-3 w-full" disabled={busy || Number.isNaN(minNum) || minNum < 0} onClick={saveMin}>
            Guardar mínimo
          </button>
        </div>
      )}

      {tab === 'historial' && (
        <div className="mt-2">
          {moves.length === 0 && <p className="text-sm text-[var(--muted)]">Sin movimientos todavía.</p>}
          <ul className="divide-y text-sm" style={{ borderColor: 'var(--line)' }}>
            {moves.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  {MOVE_LABEL[m.type] ?? m.type}
                  {m.notes && <span className="block truncate text-xs text-[var(--muted)]">{m.notes}</span>}
                  <span className="block text-xs text-[var(--muted)]">{fmtDateTime(m.created_at)}</span>
                </span>
                <span className="shrink-0 font-semibold" style={{ color: m.quantity < 0 ? RED : GREEN }}>
                  {m.quantity > 0 ? '+' : '−'}
                  {fmtQty(Math.abs(m.quantity), ing.unit)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Alert msg={error} />
      <Alert msg={done} ok />
    </div>
  );
}

// ======================= Conteo físico de todo el inventario =======================
function CountMode({ items, onClose, onSaved }: { items: Ing[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [vals, setVals] = useState<Record<string, { v: string; u: number }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const get = (i: Ing) => vals[i.id] ?? { v: '', u: defaultUnitIdx(i.unit) };
  const set = (i: Ing, p: Partial<{ v: string; u: number }>) =>
    setVals((s) => ({ ...s, [i.id]: { ...get(i), ...p } }));

  const changes = items
    .map((i) => {
      const { v, u } = get(i);
      const n = parseFloat(v);
      if (v.trim() === '' || Number.isNaN(n)) return null;
      const delta = round3(n * unitsOf(i.unit)[u].factor - i.stock);
      return delta === 0 ? null : { ing: i, delta };
    })
    .filter(Boolean) as { ing: Ing; delta: number }[];

  async function save() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.from('inventory_movements').insert(
      changes.map((c) => ({
        ingredient_id: c.ing.id,
        type: 'ajuste',
        quantity: c.delta,
        reference_type: 'manual',
        notes: 'Conteo físico',
      }))
    );
    setBusy(false);
    if (error) return setError(error.message);
    await onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[var(--paper)]" role="dialog" aria-modal="true" aria-label="Conteo físico">
      <div className="flex items-center justify-between gap-2 border-b p-4" style={{ borderColor: 'var(--line)' }}>
        <div>
          <h2 className="text-lg font-bold">Conteo físico</h2>
          <p className="text-sm text-[var(--muted)]">Escribe lo que hay de cada insumo. Deja vacío lo que no contaste.</p>
        </div>
        <button className="btn" onClick={onClose}>
          Cancelar
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        <ul className="mx-auto grid max-w-3xl gap-3">
          {items.map((i) => {
            const { v, u } = get(i);
            return (
              <li key={i.id} className="card">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">{i.name}</span>
                  <span className="text-sm text-[var(--muted)]">Sistema: {fmtQty(i.stock, i.unit)}</span>
                </div>
                <div className="mt-2">
                  <QtyInput
                    unit={i.unit}
                    value={v}
                    onValue={(x) => set(i, { v: x })}
                    unitIdx={u}
                    onUnitIdx={(x) => set(i, { u: x })}
                    placeholder="Cantidad contada"
                    label={`Cantidad contada de ${i.name}`}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="border-t p-4" style={{ borderColor: 'var(--line)' }}>
        <div className="mx-auto max-w-3xl">
          <Alert msg={error} />
          <button className="btn btn-primary mt-1 w-full" disabled={busy || changes.length === 0} onClick={save}>
            {changes.length === 0
              ? 'Escribe al menos una cantidad distinta al sistema'
              : `Guardar conteo · ${changes.length} ${changes.length === 1 ? 'ajuste' : 'ajustes'}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ======================= Página =======================
export default function InventarioPage() {
  const [items, setItems] = useState<Ing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [counting, setCounting] = useState(false);
  const [mermaMonth, setMermaMonth] = useState<number | null>(null);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('ingredients').select('id,name,unit,category,min_stock,avg_cost').eq('is_active', true).order('name'),
      supabase.from('ingredient_stock').select('ingredient_id,stock'),
    ]);
    if (a.error || b.error) {
      setError('No se pudo cargar el inventario. Revisa tu conexión a internet.');
      setLoading(false);
      return;
    }
    setError(null);
    const stock = new Map((b.data ?? []).map((r: any) => [r.ingredient_id, num(r.stock)]));
    setItems(
      (a.data ?? []).map((r: any) => ({
        id: r.id,
        name: r.name,
        unit: r.unit,
        category: r.category,
        min_stock: num(r.min_stock),
        avg_cost: num(r.avg_cost),
        stock: stock.get(r.id) ?? 0,
      }))
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Valor estimado de la merma del mes (con el costo actual de cada insumo)
  useEffect(() => {
    if (items.length === 0) return;
    const monthStart = `${todayMx().slice(0, 7)}-01T00:00:00-06:00`; // Ciudad de México, sin horario de verano
    supabase
      .from('inventory_movements')
      .select('ingredient_id,quantity')
      .eq('type', 'merma')
      .gte('created_at', monthStart)
      .then(({ data }) => {
        const cost = new Map(items.map((i) => [i.id, i.avg_cost]));
        setMermaMonth((data ?? []).reduce((s: number, m: any) => s + Math.abs(num(m.quantity)) * (cost.get(m.ingredient_id) ?? 0), 0));
      });
  }, [items]);

  const alerts = useMemo(() => items.filter((i) => statusOf(i) !== 'ok'), [items]);
  const noMin = useMemo(() => items.filter((i) => i.min_stock === 0).length, [items]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((i) => (!onlyAlerts || statusOf(i) !== 'ok') && (!q || i.name.toLowerCase().includes(q)));
    const groups = new Map<string, Ing[]>();
    for (const i of list) {
      const key = i.category && CATEGORY_LABEL[i.category] ? i.category : 'otros';
      groups.set(key, [...(groups.get(key) ?? []), i]);
    }
    return [...groups.entries()].sort(
      (a, b) => (CATEGORY_ORDER.indexOf(a[0]) + 100) % 100 - (CATEGORY_ORDER.indexOf(b[0]) + 100) % 100
    );
  }, [items, onlyAlerts, query]);

  if (loading) return <p className="text-[var(--muted)]">Cargando inventario…</p>;

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Inventario</h1>
        <button className="btn btn-primary" onClick={() => setCounting(true)} disabled={items.length === 0}>
          Conteo físico
        </button>
      </div>

      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}

      {alerts.length > 0 ? (
        <button
          className="card text-left"
          style={{ background: AMBER_BG, borderColor: AMBER_TX }}
          onClick={() => setOnlyAlerts(!onlyAlerts)}
        >
          <p className="font-bold" style={{ color: AMBER_TX }}>
            {alerts.length} {alerts.length === 1 ? 'insumo necesita' : 'insumos necesitan'} atención
          </p>
          <p className="text-sm">
            {alerts.slice(0, 4).map((a) => a.name).join(', ')}
            {alerts.length > 4 && ` y ${alerts.length - 4} más`}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">{onlyAlerts ? 'Toca para ver todo' : 'Toca para ver solo estos'}</p>
        </button>
      ) : (
        noMin < items.length && <p className="card text-sm" style={{ color: GREEN }}>Todo el inventario está por encima de su mínimo.</p>
      )}

      {noMin > 0 && (
        <p className="text-sm text-[var(--muted)]">
          {noMin} {noMin === 1 ? 'insumo no tiene' : 'insumos no tienen'} stock mínimo configurado y no generan alertas. Abre un insumo → “Mínimo”.
        </p>
      )}

      {mermaMonth !== null && mermaMonth > 0 && (
        <div className="card">
          <p className="text-sm text-[var(--muted)]">Merma del mes (costo estimado)</p>
          <p className="text-2xl font-bold">{money(mermaMonth)}</p>
        </div>
      )}

      <input
        className="field"
        type="search"
        placeholder="Buscar insumo…"
        aria-label="Buscar insumo"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {grouped.length === 0 && <p className="text-[var(--muted)]">No hay insumos que mostrar.</p>}

      {grouped.map(([cat, list]) => (
        <section key={cat}>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            {CATEGORY_LABEL[cat] ?? 'Otros'}
          </h2>
          <ul className="card divide-y p-0" style={{ borderColor: 'var(--line)' }}>
            {list.map((i) => {
              const s = statusOf(i);
              const open = openId === i.id;
              return (
                <li key={i.id} style={{ borderColor: 'var(--line)' }}>
                  <button
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : i.id)}
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{i.name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                        <StatusBadge s={s} stock={i.stock} />
                        {i.min_stock > 0 && <span>Mínimo {fmtQty(i.min_stock, i.unit)}</span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-lg font-bold" style={{ color: s === 'out' ? RED : s === 'low' ? AMBER_TX : 'inherit' }}>
                      {fmtQty(i.stock, i.unit)}
                    </span>
                  </button>
                  {open && <IngredientPanel ing={i} onChanged={load} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {counting && <CountMode items={items} onClose={() => setCounting(false)} onSaved={load} />}
    </div>
  );
}

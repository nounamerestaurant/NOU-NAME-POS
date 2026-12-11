'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';

type Ing = { id: string; name: string; unit: string; avg: number; last: number; portion: number | null };
type RItem = { variant_id: string; ingredient_id: string; quantity: number };
type Var = {
  id: string; name: string; product: string; category: string; catOrder: number; prodOrder: number;
  price: number; salsas: number; dips: number; salsaMl: number;
  units: number; fries: boolean; labor: number; hasCosting: boolean;
};
type Combo = { id: string; name: string; price: number; appPrice: number | null; onlyDirect: boolean; parts: { variantId: string; qty: number }[] };
type Param = { key: string; value: number; label: string; hint: string | null };
type Tab = 'productos' | 'combos' | 'insumos' | 'parametros';

const RED = '#B42318';
const GREEN = '#1E5B2A';
const AMBER = '#8A5A00';
const PCT_KEYS = ['target_margin', 'floor_margin', 'platform_commission'];
const num = (v: unknown) => Number(v ?? 0);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export default function CosteosPage() {
  const [ings, setIngs] = useState<Ing[]>([]);
  const [items, setItems] = useState<RItem[]>([]);
  const [vars, setVars] = useState<Var[]>([]);
  const [params, setParams] = useState<Param[]>([]);
  const [dipRows, setDipRows] = useState<{ modId: string; modName: string; ingId: string; qty: number }[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('productos');
  const [basis, setBasis] = useState<'last' | 'avg'>('last');
  const [useYield, setUseYield] = useState(true);
  const [yields, setYields] = useState<Record<string, { factor: number; samples: number }>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Var | null>(null);

  useEffect(() => {
    try {
      if (localStorage.getItem('costBasis') === 'avg') setBasis('avg');
      if (localStorage.getItem('useYield') === 'off') setUseYield(false);
    } catch {}
  }, []);
  const chooseBasis = (b: 'last' | 'avg') => {
    setBasis(b);
    try {
      localStorage.setItem('costBasis', b);
    } catch {}
  };

  const chooseYield = (on: boolean) => {
    setUseYield(on);
    try {
      localStorage.setItem('useYield', on ? 'on' : 'off');
    } catch {}
  };

  const load = useCallback(async () => {
    const [i, r, v, p, m, c, y] = await Promise.all([
      supabase.from('ingredients').select('id,name,unit,avg_cost,last_cost,portion_qty').eq('is_active', true).order('name'),
      supabase.from('recipe_items').select('variant_id,ingredient_id,quantity'),
      supabase
        .from('product_variants')
        .select('id,name,base_price,included_salsas,included_dips,salsa_ml,products(name,sort_order,categories(name,sort_order)),variant_costing(units,fries,labor_min)')
        .eq('is_active', true),
      supabase.from('costing_params').select('key,value,label,hint').order('sort_order'),
      supabase.from('modifier_recipe_items').select('ingredient_id,quantity,modifiers(id,name,modifier_groups(kind))'),
      supabase
        .from('combos')
        .select('id,name,price,app_price,only_direct,sort_order,combo_slots(quantity,sort_order,combo_slot_options(variant_id))')
        .eq('is_active', true)
        .order('sort_order'),
      supabase.from('v_ingredient_yield').select('ingredient_id,factor,samples'),
    ]);
    if (i.error || r.error || v.error || p.error || m.error || c.error) {
      setError('No se pudieron cargar los costeos. ¿Ya corriste las migraciones 010 a 012 en Supabase? Revisa también tu internet.');
      setLoading(false);
      return;
    }
    setError(null);
    setIngs((i.data ?? []).map((x: any) => ({ id: x.id, name: x.name, unit: x.unit, avg: num(x.avg_cost), last: num(x.last_cost), portion: x.portion_qty == null ? null : num(x.portion_qty) })));
    setYields(Object.fromEntries(((y.data ?? []) as any[]).map((r) => [r.ingredient_id, { factor: num(r.factor), samples: num(r.samples) }])));
    setItems((r.data ?? []).map((x: any) => ({ variant_id: x.variant_id, ingredient_id: x.ingredient_id, quantity: num(x.quantity) })));
    setVars(
      ((v.data ?? []) as any[])
        .filter((x) => x.products)
        .map((x) => {
          const vc = Array.isArray(x.variant_costing) ? x.variant_costing[0] : x.variant_costing;
          return {
            id: x.id, name: x.name, product: x.products.name,
            category: x.products.categories?.name ?? 'Sin categoría',
            catOrder: x.products.categories?.sort_order ?? 999,
            prodOrder: x.products.sort_order ?? 0,
            price: num(x.base_price), salsas: x.included_salsas ?? 0, dips: x.included_dips ?? 0, salsaMl: num(x.salsa_ml),
            units: vc ? num(vc.units) : 0, fries: vc ? !!vc.fries : false, labor: vc ? num(vc.labor_min) : 0, hasCosting: !!vc,
          };
        })
    );
    setParams((p.data ?? []).map((x: any) => ({ key: x.key, value: num(x.value), label: x.label, hint: x.hint })));
    setDipRows(
      ((m.data ?? []) as any[])
        .filter((x) => x.modifiers?.modifier_groups?.kind === 'dip')
        .map((x) => ({ modId: x.modifiers.id, modName: x.modifiers.name, ingId: x.ingredient_id, qty: num(x.quantity) }))
    );
    setCombos(
      ((c.data ?? []) as any[]).map((x) => ({
        id: x.id, name: x.name, price: num(x.price), appPrice: x.app_price == null ? null : num(x.app_price), onlyDirect: !!x.only_direct,
        parts: [...(x.combo_slots ?? [])]
          .sort((a: any, b: any) => a.sort_order - b.sort_order)
          .map((s: any) => ({ variantId: s.combo_slot_options?.[0]?.variant_id, qty: s.quantity ?? 1 }))
          .filter((s: any) => s.variantId),
      }))
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // ---------- Cálculo (igual que tu hoja de Excel, pero con los costos reales de tus compras) ----------
  const calc = useMemo(() => {
    const P = Object.fromEntries(params.map((p) => [p.key, p.value])) as Record<string, number>;
    const g = (k: string, d: number) => (P[k] !== undefined ? P[k] : d);
    const baseCost = (i: Ing) => (basis === 'last' ? (i.last > 0 ? i.last : i.avg) : i.avg > 0 ? i.avg : i.last);
    // Rendimiento real (órdenes que rindió ÷ esperadas, últimas 5 compras): si rinde menos, cada orden cuesta más
    const yieldOf = (i: Ing) => {
      const f = yields[i.id]?.factor;
      return useYield && f && f > 0 ? Math.min(1.5, Math.max(0.5, f)) : 1;
    };
    const costOf = (i: Ing) => baseCost(i) / yieldOf(i);
    const byId = new Map(ings.map((i) => [i.id, i]));
    const costById = (id: string) => (byId.get(id) ? costOf(byId.get(id)!) : 0);

    const salsaCosts = ings.filter((i) => i.name.startsWith('Salsa ') && costOf(i) > 0).map(costOf);
    const salsaPerMl = salsaCosts.length ? salsaCosts.reduce((a, b) => a + b, 0) / salsaCosts.length : 0;

    const perMod = new Map<string, { name: string; cost: number }>();
    for (const d of dipRows) {
      const cur = perMod.get(d.modId) ?? { name: d.modName, cost: 0 };
      cur.cost += d.qty * costById(d.ingId);
      perMod.set(d.modId, cur);
    }
    const ranchDip = [...perMod.values()].find((x) => x.name === 'Ranch')?.cost ?? 0;
    const others = [...perMod.values()].filter((x) => x.name !== 'Ranch' && x.cost > 0);
    const salsaDip = others.length ? others.reduce((a, b) => a + b.cost, 0) / others.length : 0;

    const oil = ings.find((i) => i.name === 'Aceite');
    const oilPerUnit = oil && g('oil_orders_per_liter', 15) > 0 ? (1000 / g('oil_orders_per_liter', 15)) * costOf(oil) : 0;

    const target = g('target_margin', 0.4);
    const floor = g('floor_margin', 0.38);
    const comm = g('platform_commission', 0.3);

    const recipes = new Map<string, RItem[]>();
    for (const it of items) recipes.set(it.variant_id, [...(recipes.get(it.variant_id) ?? []), it]);

    const rows = vars.map((v) => {
      const rec = recipes.get(v.id) ?? [];
      const insumos = rec.reduce((s, r) => s + r.quantity * costById(r.ingredient_id), 0);
      const missing = rec.filter((r) => costById(r.ingredient_id) <= 0).map((r) => byId.get(r.ingredient_id)?.name ?? '?');
      const gas = v.fries ? v.units * g('gas_per_order', 0) : 0;
      const aceite = v.fries ? v.units * oilPerUnit : 0;
      const fridge = v.units * g('fridge_per_order', 0);
      const wear = v.units * g('wear_per_order', 0);
      const labor = v.labor * g('labor_cost_min', 0);
      const salsa = v.salsaMl * salsaPerMl;
      const dips = v.dips * (v.category === 'Alitas' || v.category === 'Boneless' ? ranchDip : salsaDip);
      const total = insumos + gas + aceite + fridge + wear + labor + salsa + dips;
      const margin = v.price > 0 ? (v.price - total) / v.price : 0;
      const status = margin >= target ? 'Cumple' : margin >= floor ? 'Revisar' : 'Bajo';
      const appPrice = Math.round(v.price / (1 - comm));
      return {
        v, insumos, gas, aceite, fridge, wear, labor, salsa, dips, total, margin, status, missing,
        minPrice: Math.ceil(total / (1 - target)),
        appPrice,
        appMargin: appPrice > 0 ? (appPrice * (1 - comm) - total) / appPrice : 0,
        hasRecipe: rec.length > 0,
      };
    });
    const rowById = new Map(rows.map((r) => [r.v.id, r]));
    const comboRows = combos.map((c) => {
      const total = c.parts.reduce((s, p) => s + (rowById.get(p.variantId)?.total ?? 0) * p.qty, 0);
      const margin = c.price > 0 ? (c.price - total) / c.price : 0;
      const app = c.appPrice ?? c.price;
      const appMargin = app > 0 ? (app * (1 - comm) - total) / app : 0;
      return {
        c, total, margin, appMargin, status: margin >= target ? 'Cumple' : margin >= floor ? 'Revisar' : 'Bajo',
        appStatus: appMargin >= target ? 'Cumple' : appMargin >= floor ? 'Revisar' : 'Bajo',
        minPrice: Math.ceil(total / (1 - target)),
        suggestedApp: Math.round(c.price / (1 - comm)), // misma regla de tu Excel: precio directo ÷ (1 − comisión)
      };
    });
    return { rows, comboRows, costOf, costById, byId, target, floor, comm, oilPerUnit, P, yieldOf };
  }, [ings, items, vars, params, dipRows, combos, basis, yields, useYield]);

  const dishes = calc.rows.filter((r) => r.v.units > 0);
  const summary = {
    avg: dishes.length ? dishes.reduce((s, r) => s + r.margin, 0) / dishes.length : 0,
    low: dishes.filter((r) => r.status === 'Bajo').length,
    review: dishes.filter((r) => r.status === 'Revisar').length,
    ok: dishes.filter((r) => r.status === 'Cumple').length,
  };
  const statusColor = (s: string) => (s === 'Cumple' ? GREEN : s === 'Revisar' ? AMBER : RED);

  const cats = [...new Map([...calc.rows].sort((a, b) => a.v.catOrder - b.v.catOrder).map((r) => [r.v.category, r.v.category])).keys()];

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Costeos</h1>
      <p className="text-sm text-[var(--muted)]">
        El costo de cada producto se recalcula solo con lo que pagaste en tus compras. Si un insumo sube o baja, aquí lo ves al momento.
      </p>

      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}
      {loading && <p className="text-[var(--muted)]">Cargando…</p>}

      {!loading && !error && (
        <>
          <section className="card grid grid-cols-2 gap-3 text-sm desk:grid-cols-4">
            <div>
              <p className="text-[var(--muted)]">Margen promedio</p>
              <p className="text-xl font-bold">{pct(summary.avg)}</p>
            </div>
            <div>
              <p className="text-[var(--muted)]">Cumplen ({pct(calc.target)})</p>
              <p className="text-xl font-bold" style={{ color: GREEN }}>{summary.ok}</p>
            </div>
            <div>
              <p className="text-[var(--muted)]">Por revisar</p>
              <p className="text-xl font-bold" style={{ color: AMBER }}>{summary.review}</p>
            </div>
            <div>
              <p className="text-[var(--muted)]">Bajo el piso ({pct(calc.floor)})</p>
              <p className="text-xl font-bold" style={{ color: RED }}>{summary.low}</p>
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1" role="group" aria-label="Sección">
              {([['productos', 'Productos'], ['combos', 'Combos'], ['insumos', 'Insumos'], ['parametros', 'Parámetros']] as [Tab, string][]).map(([id, label]) => (
                <button key={id} aria-pressed={tab === id} className="btn btn-pay min-h-[40px] px-3 text-sm" onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="ml-auto flex items-center gap-1 text-sm" role="group" aria-label="Costo a usar">
              <span className="text-[var(--muted)]">Costo:</span>
              <button aria-pressed={basis === 'last'} className="btn btn-pay min-h-[40px] px-2 text-xs" onClick={() => chooseBasis('last')}>
                Última compra
              </button>
              <button aria-pressed={basis === 'avg'} className="btn btn-pay min-h-[40px] px-2 text-xs" onClick={() => chooseBasis('avg')}>
                Promedio
              </button>
              <span className="ml-2 text-[var(--muted)]">Rendimiento:</span>
              <button aria-pressed={useYield} className="btn btn-pay min-h-[40px] px-2 text-xs" onClick={() => chooseYield(true)}>
                Real
              </button>
              <button aria-pressed={!useYield} className="btn btn-pay min-h-[40px] px-2 text-xs" onClick={() => chooseYield(false)}>
                Ideal
              </button>
            </div>
          </div>

          {tab === 'productos' &&
            cats.map((cat) => (
              <section key={cat} className="grid gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">{cat}</h2>
                {calc.rows
                  .filter((r) => r.v.category === cat)
                  .sort((a, b) => a.v.prodOrder - b.v.prodOrder || a.v.price - b.v.price)
                  .map((r) => {
                    const open = openId === r.v.id;
                    return (
                      <div key={r.v.id} className="card">
                        <button className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setOpenId(open ? null : r.v.id)} aria-expanded={open}>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold">{r.v.product} · {r.v.name}</span>
                            <span className="block text-xs text-[var(--muted)]">
                              Precio {money(r.v.price)} · Costo {money(r.total)}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="block text-lg font-bold">{pct(r.margin)}</span>
                            <span className="block text-xs font-semibold" style={{ color: statusColor(r.status) }}>{r.status}</span>
                          </span>
                        </button>

                        {r.missing.length > 0 && (
                          <p className="mt-1 text-xs" style={{ color: RED }}>
                            Falta el precio de: {[...new Set(r.missing)].join(', ')}. Regístralo en Compras o en la pestaña Insumos.
                          </p>
                        )}

                        {open && (
                          <div className="mt-3 grid gap-1 text-sm">
                            {([
                              ['Insumos y empaque', r.insumos],
                              ['Gas', r.gas],
                              ['Aceite', r.aceite],
                              ['Refrigeración', r.fridge],
                              ['Desgaste de equipo', r.wear],
                              ['Mano de obra', r.labor],
                              ['Salsa para bañar', r.salsa],
                              ['Dips incluidos', r.dips],
                            ] as [string, number][]).map(([k, val]) => (
                              <div key={k} className="flex justify-between">
                                <span className="text-[var(--muted)]">{k}</span>
                                <span>{money(val)}</span>
                              </div>
                            ))}
                            <div className="mt-1 flex justify-between border-t pt-1 font-semibold" style={{ borderColor: 'var(--line)' }}>
                              <span>Costo total</span>
                              <span>{money(r.total)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[var(--muted)]">Utilidad por pedido</span>
                              <span>{money(r.v.price - r.total)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[var(--muted)]">Precio mínimo para {pct(calc.target)}</span>
                              <span style={{ color: r.v.price < r.minPrice ? RED : undefined }}>{money(r.minPrice)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[var(--muted)]">Precio en apps (comisión {pct(calc.comm)})</span>
                              <span>
                                {money(r.appPrice)} · margen {pct(r.appMargin)}
                              </span>
                            </div>
                            <button className="btn mt-2" onClick={() => setEditing(r.v)}>
                              Editar receta
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </section>
            ))}

          {tab === 'combos' && (
            <section className="grid gap-2">
              {calc.comboRows.length === 0 && <p className="text-sm text-[var(--muted)]">No hay combos activos.</p>}
              {calc.comboRows.map((r) => (
                <ComboCard key={r.c.id + r.c.price + (r.c.appPrice ?? '')} r={r} comm={calc.comm} target={calc.target} statusColor={statusColor} onSaved={load} />
              ))}
              <p className="text-xs text-[var(--muted)]">
                El costo del combo suma el costo de la primera opción de cada hueco. El margen en apps ya descuenta la comisión de la plataforma.
              </p>
            </section>
          )}

          {tab === 'insumos' && <InsumosTab ings={ings} calc={calc} yields={yields} onSaved={load} />}
          {tab === 'parametros' && <ParamsTab params={params} onSaved={load} />}
        </>
      )}

      {editing && (
        <RecipeEditor
          v={editing}
          ings={ings}
          items={items.filter((i) => i.variant_id === editing.id)}
          costById={calc.costById}
          oilOrdersPerLiter={calc.P.oil_orders_per_liter ?? 15}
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
function InsumosTab({ ings, calc, yields, onSaved }: { ings: Ing[]; calc: { costOf: (i: Ing) => number; yieldOf: (i: Ing) => number }; yields: Record<string, { factor: number; samples: number }>; onSaved: () => void }) {
  const [q, setQ] = useState('');
  const list = ings.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="grid gap-2">
      <input className="field" placeholder="Buscar insumo" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="text-xs text-[var(--muted)]">
        El precio se actualiza solo cada vez que registras una compra. Aquí puedes corregirlo a mano (se guarda como costo de la última compra). El rendimiento sale de las órdenes que capturas al comprar (últimas 5 compras) y hace subir o bajar el costo por orden.
      </p>
      {list.map((i) => (
        <IngRow key={i.id + i.last + (i.portion ?? 0)} ing={i} cost={calc.costOf(i)} yieldInfo={yields[i.id]} yieldUsed={calc.yieldOf(i)} onSaved={onSaved} />
      ))}
    </section>
  );
}

function IngRow({ ing, cost, yieldInfo, yieldUsed, onSaved }: { ing: Ing; cost: number; yieldInfo?: { factor: number; samples: number }; yieldUsed: number; onSaved: () => void }) {
  // g y ml se muestran por kg / litro (más fácil de leer); piezas por pieza
  const scale = ing.unit === 'g' || ing.unit === 'ml' ? 1000 : 1;
  const label = ing.unit === 'g' ? 'kg' : ing.unit === 'ml' ? 'L' : ing.unit;
  const [val, setVal] = useState(String(+(ing.last * scale).toFixed(2)));
  const [busy, setBusy] = useState(false);
  const changed = parseFloat(val) !== +(ing.last * scale).toFixed(2);
  const [portion, setPortion] = useState(ing.portion == null ? '' : String(ing.portion));
  const portionChanged = portion !== (ing.portion == null ? '' : String(ing.portion));

  async function savePortion() {
    const v = portion.trim() === '' ? null : parseFloat(portion);
    if (v !== null && !(v > 0)) return;
    setBusy(true);
    await supabase.from('ingredients').update({ portion_qty: v }).eq('id', ing.id);
    setBusy(false);
    onSaved();
  }

  async function save() {
    const v = parseFloat(val);
    if (!(v >= 0)) return;
    setBusy(true);
    await supabase.from('ingredients').update({ last_cost: v / scale }).eq('id', ing.id);
    setBusy(false);
    onSaved();
  }

  return (
    <div className="card grid gap-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{ing.name}</p>
          <p className="text-xs text-[var(--muted)]">
            Promedio {money(ing.avg * scale)} / {label} · en uso {money(cost * scale)} / {label}
          </p>
          {yieldInfo && (
            <p className="text-xs" style={{ color: yieldInfo.factor < 1 ? '#8A5A00' : '#1E5B2A' }}>
              Rendimiento real {Math.round(yieldInfo.factor * 100)}% ({yieldInfo.samples} {yieldInfo.samples === 1 ? 'compra' : 'compras'})
              {yieldUsed !== 1 ? '' : ' · no se aplica'}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-sm text-[var(--muted)]">$ / {label}</span>
          <input className="field w-24 text-right" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} aria-label={`Costo de ${ing.name} por ${label}`} />
          {changed && (
            <button className="btn min-h-[44px] px-3" disabled={busy} onClick={save}>
              Guardar
            </button>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t pt-2 text-sm" style={{ borderColor: 'var(--line)' }}>
        <span className="text-[var(--muted)]">1 orden estándar lleva ({ing.unit})</span>
        <span className="flex items-center gap-2">
          <input className="field w-24 text-right" inputMode="decimal" value={portion} onChange={(e) => setPortion(e.target.value)} placeholder="sin definir" aria-label={`Cantidad por orden de ${ing.name}`} />
          {portionChanged && (
            <button className="btn min-h-[44px] px-3" disabled={busy} onClick={savePortion}>
              Guardar
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

function ParamsTab({ params, onSaved }: { params: Param[]; onSaved: () => void }) {
  const toView = (p: Param) => String(PCT_KEYS.includes(p.key) ? +(p.value * 100).toFixed(2) : p.value);
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(params.map((p) => [p.key, toView(p)])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    let failed = false;
    for (const p of params) {
      const n = parseFloat(vals[p.key]);
      if (!(n >= 0)) continue;
      const { error } = await supabase.from('costing_params').update({ value: PCT_KEYS.includes(p.key) ? n / 100 : n }).eq('key', p.key);
      if (error) failed = true;
    }
    setBusy(false);
    setMsg(failed ? 'No se pudieron guardar todos los parámetros.' : 'Guardado. Los costeos ya se recalcularon.');
    if (!failed) onSaved();
  }

  return (
    <section className="grid gap-2">
      {params.map((p) => (
        <label key={p.key} className="card grid gap-1">
          <span className="flex items-center justify-between gap-3">
            <span className="font-medium">
              {p.label}
              {PCT_KEYS.includes(p.key) ? ' (%)' : ''}
            </span>
            <input className="field w-28 text-right" inputMode="decimal" value={vals[p.key] ?? ''} onChange={(e) => setVals((s) => ({ ...s, [p.key]: e.target.value }))} />
          </span>
          {p.hint && <span className="text-xs text-[var(--muted)]">{p.hint}</span>}
        </label>
      ))}
      {msg && <p role="status" className="text-sm" style={{ color: msg.startsWith('Guardado') ? GREEN : RED }}>{msg}</p>}
      <button className="btn btn-cta" disabled={busy} onClick={save}>
        {busy ? 'Guardando…' : 'Guardar parámetros'}
      </button>
      <p className="text-xs text-[var(--muted)]">
        El aceite (órdenes por litro) también controla cuánto se resta del inventario en cada venta frita.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
function RecipeEditor({
  v, ings, items, costById, oilOrdersPerLiter, onClose, onSaved,
}: {
  v: Var; ings: Ing[]; items: RItem[]; costById: (id: string) => number; oilOrdersPerLiter: number; onClose: () => void; onSaved: () => void;
}) {
  const [rows, setRows] = useState(items.map((i) => ({ id: i.ingredient_id, qty: String(i.quantity) })));
  const [salsa, setSalsa] = useState(String(v.salsaMl));
  const [units, setUnits] = useState(String(v.units));
  const [fries, setFries] = useState(v.fries);
  const [labor, setLabor] = useState(String(v.labor));
  const [add, setAdd] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const byId = new Map(ings.map((i) => [i.id, i]));
  const free = ings.filter((i) => !rows.some((r) => r.id === i.id));
  const subtotal = rows.reduce((s, r) => s + (parseFloat(r.qty) || 0) * costById(r.id), 0);

  async function save() {
    setErr(null);
    setBusy(true);
    const { error } = await supabase.rpc('fn_save_recipe', {
      p_variant: v.id,
      p_items: rows.map((r) => ({ ingredient_id: r.id, quantity: parseFloat(r.qty) || 0 })),
      p_salsa_ml: parseFloat(salsa) || 0,
      p_units: parseInt(units, 10) || 0,
      p_fries: fries,
      p_labor: parseFloat(labor) || 0,
    });
    setBusy(false);
    if (error) return setErr(error.message);
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Editar receta">
      <div className="flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-lg desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-y-auto p-5">
          <h2 className="text-lg font-bold">{v.product} · {v.name}</h2>
          <p className="text-sm text-[var(--muted)]">Lo que se resta del inventario cada vez que vendes este tamaño.</p>

          <div className="mt-3 grid gap-2">
            {rows.map((r) => {
              const ing = byId.get(r.id);
              return (
                <div key={r.id} className="rounded-[10px] border p-3" style={{ borderColor: 'var(--line)' }}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 break-words text-base font-semibold leading-snug">{ing?.name ?? '?'}</p>
                    <button className="btn shrink-0" style={{ minHeight: 40, width: 40, padding: 0 }} onClick={() => setRows((l) => l.filter((x) => x.id !== r.id))} aria-label={`Quitar ${ing?.name}`}>
                      ✕
                    </button>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      className="field text-right"
                      style={{ width: 130 }}
                      inputMode="decimal"
                      value={r.qty}
                      onChange={(e) => setRows((l) => l.map((x) => (x.id === r.id ? { ...x, qty: e.target.value } : x)))}
                      aria-label={`Cantidad de ${ing?.name}`}
                    />
                    <span className="text-sm text-[var(--muted)]">{ing?.unit}</span>
                    <span className="ml-auto text-sm font-semibold">{money((parseFloat(r.qty) || 0) * costById(r.id))}</span>
                  </div>
                </div>
              );
            })}
            {rows.length === 0 && <p className="text-sm text-[var(--muted)]">Sin insumos todavía.</p>}

            <select className="field" value={add} onChange={(e) => { if (e.target.value) { setRows((l) => [...l, { id: e.target.value, qty: '' }]); setAdd(''); } }} aria-label="Agregar insumo">
              <option value="">+ Agregar insumo…</option>
              {free.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.unit})
                </option>
              ))}
            </select>
            <p className="text-right text-sm">Insumos: <strong>{money(subtotal)}</strong></p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
            <label className="grid gap-1 text-xs">
              ml de salsa para bañar
              <input className="field text-right" inputMode="decimal" value={salsa} onChange={(e) => setSalsa(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs">
              Minutos de mano de obra
              <input className="field text-right" inputMode="decimal" value={labor} onChange={(e) => setLabor(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs">
              Charolas (unidades de cocción)
              <input className="field text-right" inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" className="h-5 w-5" checked={fries} onChange={(e) => setFries(e.target.checked)} />
              Se fríe (gas y aceite)
            </label>
          </div>
          {fries && (parseInt(units, 10) || 0) > 0 && (
            <p className="mt-2 text-xs text-[var(--muted)]">
              Aceite que se resta por cada venta: {Math.round(((parseInt(units, 10) || 0) * 1000) / Math.max(1, oilOrdersPerLiter))} ml (charolas × 1000 ÷ {oilOrdersPerLiter} órdenes por litro)
            </p>
          )}
          {err && <p role="alert" className="mt-2 text-sm" style={{ color: RED }}>{err}</p>}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t p-4" style={{ borderColor: 'var(--line)' }}>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-cta" disabled={busy} onClick={save}>{busy ? 'Guardando…' : 'Guardar receta'}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function ComboCard({
  r, comm, target, statusColor, onSaved,
}: {
  r: { c: Combo; total: number; margin: number; appMargin: number; status: string; appStatus: string; minPrice: number; suggestedApp: number };
  comm: number;
  target: number;
  statusColor: (s: string) => string;
  onSaved: () => void;
}) {
  const { c } = r;
  const [price, setPrice] = useState(String(c.price));
  const [app, setApp] = useState(c.appPrice == null ? '' : String(c.appPrice));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const changed = parseFloat(price) !== c.price || (app.trim() === '' ? c.appPrice != null : parseFloat(app) !== c.appPrice);

  async function save() {
    const p = parseFloat(price);
    const a = app.trim() === '' ? null : parseFloat(app);
    if (!(p >= 0) || (a !== null && !(a >= 0))) return setMsg('Revisa los precios.');
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.from('combos').update({ price: p, app_price: a }).eq('id', c.id);
    setBusy(false);
    if (error) return setMsg('No se pudo guardar. Revisa tu conexión.');
    onSaved();
  }

  return (
    <div className="card grid gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{c.name}</p>
          <p className="text-xs text-[var(--muted)]">
            Costo {money(r.total)} · precio mínimo directo {money(r.minPrice)} · sugerido para apps {money(r.suggestedApp)}
          </p>
        </div>
        <div className="shrink-0 text-right text-xs">
          <p>
            Directo <strong className="text-base">{pct(r.margin)}</strong>{' '}
            <span className="font-semibold" style={{ color: statusColor(r.status) }}>{r.status}</span>
          </p>
          <p>
            Apps <strong className="text-base">{pct(r.appMargin)}</strong>{' '}
            <span className="font-semibold" style={{ color: statusColor(r.appStatus) }}>{r.appStatus}</span>
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs">
          Precio directo (WhatsApp / mostrador)
          <input className="field text-right" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs">
          Precio en apps (vacío = igual)
          <input className="field text-right" inputMode="decimal" value={app} onChange={(e) => setApp(e.target.value)} placeholder={String(r.suggestedApp)} />
        </label>
      </div>
      {msg && <p role="alert" className="text-sm" style={{ color: RED }}>{msg}</p>}
      {changed && (
        <button className="btn btn-cta" disabled={busy} onClick={save}>
          {busy ? 'Guardando…' : 'Guardar precios'}
        </button>
      )}
    </div>
  );
}

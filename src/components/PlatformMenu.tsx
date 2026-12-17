'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { PLATFORM_CODES } from '@/lib/channels';

type Chan = { id: string; code: string; name: string };
type V = { id: string; product: string; reason: string | null; name: string; category: string; catOrder: number; prodOrder: number; base: number; paused: boolean; prices: Record<string, number> };
type C = { id: string; name: string; price: number; appPrice: number | null; paused: boolean };
type Ing = { id: string; name: string; unit: string; out: boolean };
type Sub = 'platillos' | 'combos' | 'insumos' | 'extras';

const RED = '#B42318';
const GREEN = '#1E5B2A';
const num = (v: unknown) => Number(v ?? 0);

/** Menú y disponibilidad en un solo lugar: precios por app, pausar platillos y combos, insumos agotados y extras. */
export default function PlatformMenu() {
  const [chans, setChans] = useState<Chan[]>([]);
  const [vars, setVars] = useState<V[]>([]);
  const [combos, setCombos] = useState<C[]>([]);
  const [ings, setIngs] = useState<Ing[]>([]);
  const [recipes, setRecipes] = useState<{ variant_id: string; ingredient_id: string }[]>([]);
  const [extras, setExtras] = useState({ salsa: '15', dip: '15' });
  const [sub, setSub] = useState<Sub>('platillos');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const [p, ch, cb, ig, rc, st] = await Promise.all([
      supabase
        .from('products')
        .select('id,name,sort_order,categories(name,sort_order),product_variants(id,name,base_price,paused,paused_reason,is_active,sort_order,variant_channel_prices(channel_id,price))')
        .eq('is_active', true)
        .order('sort_order'),
      supabase.from('sales_channels').select('id,code,name').in('code', PLATFORM_CODES).order('sort_order'),
      supabase.from('combos').select('id,name,price,app_price,paused,sort_order').eq('is_active', true).order('sort_order'),
      supabase.from('ingredients').select('id,name,unit,out_of_stock').eq('is_active', true).order('name'),
      supabase.from('recipe_items').select('variant_id,ingredient_id'),
      supabase.from('app_settings').select('key,value'),
    ]);
    if (p.error || ch.error || cb.error || ig.error || rc.error || st.error) {
      setError('No se pudo cargar el menú. Revisa tu internet y que ya hayas corrido la migración 020 en Supabase.');
      setLoading(false);
      return;
    }
    setError(null);
    setChans((ch.data ?? []) as Chan[]);
    setVars(
      ((p.data ?? []) as any[]).flatMap((x) =>
        [...(x.product_variants ?? [])]
          .filter((v: any) => v.is_active)
          .sort((a: any, b: any) => a.sort_order - b.sort_order)
          .map((v: any) => ({
            id: v.id, product: x.name, name: v.name, reason: v.paused_reason ?? null,
            category: x.categories?.name ?? 'Sin categoría', catOrder: x.categories?.sort_order ?? 999, prodOrder: x.sort_order ?? 0,
            base: num(v.base_price), paused: !!v.paused,
            prices: Object.fromEntries((v.variant_channel_prices ?? []).map((cp: any) => [cp.channel_id, num(cp.price)])),
          }))
      )
    );
    setCombos(((cb.data ?? []) as any[]).map((x) => ({ id: x.id, name: x.name, price: num(x.price), appPrice: x.app_price == null ? null : num(x.app_price), paused: !!x.paused })));
    setIngs(((ig.data ?? []) as any[]).map((x) => ({ id: x.id, name: x.name, unit: x.unit, out: !!x.out_of_stock })));
    setRecipes((rc.data ?? []) as any[]);
    const get = (k: string, d: string) => (st.data ?? []).find((r: any) => r.key === k)?.value ?? d;
    setExtras({ salsa: get('extra_salsa_price', '15'), dip: get('extra_dip_price', '15') });
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const outNames = useMemo(() => new Map(ings.filter((i) => i.out).map((i) => [i.id, i.name])), [ings]);
  const blockedBy = (variantId: string) => {
    const r = recipes.find((x) => x.variant_id === variantId && outNames.has(x.ingredient_id));
    return r ? outNames.get(r.ingredient_id) ?? null : null;
  };

  // Lista para pausar a mano en las apps (no hay conexión automática con Uber / DiDi / Rappi)
  const paused = [
    ...vars.filter((v) => v.paused).map((v) => `${v.product} ${v.name}`),
    ...combos.filter((c) => c.paused).map((c) => c.name),
  ];

  async function copyList() {
    try {
      await navigator.clipboard.writeText(`Pausar en las apps:\n${paused.map((x) => `- ${x}`).join('\n')}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {}
  }

  const cats = [...new Map([...vars].sort((a, b) => a.catOrder - b.catOrder).map((v) => [v.category, v.category])).keys()];

  if (loading) return <p className="text-[var(--muted)]">Cargando menú…</p>;

  return (
    <div className="grid gap-4">
      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}

      <section className="card">
        <p className="font-semibold">{paused.length === 0 ? 'Todo el menú está disponible en el POS.' : `${paused.length} ${paused.length === 1 ? 'artículo pausado' : 'artículos pausados'} en el POS`}</p>
        {paused.length > 0 && (
          <>
            <p className="mt-1 text-sm text-[var(--muted)]">{paused.join(' · ')}</p>
            <p className="mt-2 text-xs text-[var(--muted)]">
              El POS ya no los deja vender. En Uber Eats, DiDi y Rappi tienes que pausarlos tú en la tablet de cada app: el POS no está conectado a ellas y nunca las cambia.
            </p>
            <button className="btn mt-2" onClick={copyList}>
              {copied ? 'Lista copiada ✓' : 'Copiar lista para pausar en las apps'}
            </button>
          </>
        )}
      </section>

      <div className="flex flex-wrap gap-1" role="group" aria-label="Sección del menú">
        {([['platillos', 'Platillos y precios'], ['combos', 'Combos'], ['insumos', 'Insumos agotados'], ['extras', 'Extras']] as [Sub, string][]).map(([id, label]) => (
          <button key={id} aria-pressed={sub === id} className="btn btn-pay px-3 text-sm" style={{ minHeight: 40 }} onClick={() => setSub(id)}>
            {label}
          </button>
        ))}
      </div>

      {sub === 'platillos' &&
        cats.map((cat) => (
          <section key={cat} className="grid gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">{cat}</h2>
            {vars
              .filter((v) => v.category === cat)
              .sort((a, b) => a.prodOrder - b.prodOrder)
              .map((v) => (
                <VariantCard key={v.id + v.base + JSON.stringify(v.prices) + v.paused} v={v} chans={chans} blocked={blockedBy(v.id)} onSaved={load} />
              ))}
          </section>
        ))}

      {sub === 'combos' && (
        <section className="grid gap-2">
          {combos.length === 0 && <p className="text-sm text-[var(--muted)]">No hay combos activos.</p>}
          {combos.map((c) => (
            <ComboCard key={c.id + c.price + (c.appPrice ?? '') + c.paused} c={c} onSaved={load} />
          ))}
        </section>
      )}

      {sub === 'insumos' && <IngredientsList ings={ings} recipes={recipes} vars={vars} onSaved={load} />}

      {sub === 'extras' && <ExtrasForm extras={extras} onSaved={load} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function VariantCard({ v, chans, blocked, onSaved }: { v: V; chans: Chan[]; blocked: string | null; onSaved: () => void }) {
  const [base, setBase] = useState(String(v.base));
  const [prices, setPrices] = useState<Record<string, string>>(Object.fromEntries(chans.map((c) => [c.id, v.prices[c.id] == null ? '' : String(v.prices[c.id])])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const changed =
    parseFloat(base) !== v.base || chans.some((c) => (prices[c.id].trim() === '' ? v.prices[c.id] != null : parseFloat(prices[c.id]) !== v.prices[c.id]));

  async function togglePause() {
    setBusy(true);
    const { error } = await supabase.from('product_variants').update({ paused: !v.paused, paused_reason: null }).eq('id', v.id);
    setBusy(false);
    if (error) return setErr('No se pudo cambiar la disponibilidad.');
    onSaved();
  }

  async function save() {
    const b = parseFloat(base);
    if (!(b >= 0)) return setErr('Revisa el precio directo.');
    setBusy(true);
    setErr(null);
    let failed = !!(await supabase.from('product_variants').update({ base_price: b }).eq('id', v.id)).error;
    for (const c of chans) {
      const raw = prices[c.id].trim();
      if (raw === '') {
        if (v.prices[c.id] != null) failed = !!(await supabase.from('variant_channel_prices').delete().eq('variant_id', v.id).eq('channel_id', c.id)).error || failed;
      } else if (parseFloat(raw) >= 0) {
        const r = await supabase.from('variant_channel_prices').upsert({ variant_id: v.id, channel_id: c.id, price: parseFloat(raw) }, { onConflict: 'variant_id,channel_id' });
        if (r.error) failed = true;
      }
    }
    setBusy(false);
    if (failed) return setErr('No se pudo guardar todo. Revisa tu conexión.');
    onSaved();
  }

  return (
    <div className="card grid gap-2" style={{ opacity: v.paused ? 0.85 : 1 }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words font-semibold leading-snug">
            {v.product} · {v.name}
          </p>
          {blocked && !v.paused && (
            <p className="text-xs font-semibold" style={{ color: '#8A5A00' }}>
              Insumo agotado: {blocked} (sigue a la venta hasta que lo apagues)
            </p>
          )}
          {v.paused && v.reason && <p className="text-xs text-[var(--muted)]">Apagado por: {v.reason}</p>}
        </div>
        <button className="btn shrink-0 px-3 text-sm" style={{ minHeight: 44, color: v.paused ? RED : GREEN }} aria-pressed={!v.paused} disabled={busy} onClick={togglePause}>
          {v.paused ? '⏸ Pausado' : '● Disponible'}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 desk:grid-cols-4">
        <label className="grid gap-1 text-xs">
          Directo
          <input className="field text-right" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} />
        </label>
        {chans.map((c) => (
          <label key={c.id} className="grid gap-1 text-xs">
            {c.name}
            <input className="field text-right" inputMode="decimal" placeholder={`igual (${money(parseFloat(base) || 0)})`} value={prices[c.id]} onChange={(e) => setPrices((p) => ({ ...p, [c.id]: e.target.value }))} />
          </label>
        ))}
      </div>
      {err && (
        <p role="alert" className="text-sm" style={{ color: RED }}>
          {err}
        </p>
      )}
      {changed && (
        <button className="btn btn-cta" disabled={busy} onClick={save}>
          {busy ? 'Guardando…' : 'Guardar precios'}
        </button>
      )}
    </div>
  );
}

function ComboCard({ c, onSaved }: { c: C; onSaved: () => void }) {
  const [price, setPrice] = useState(String(c.price));
  const [app, setApp] = useState(c.appPrice == null ? '' : String(c.appPrice));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const changed = parseFloat(price) !== c.price || (app.trim() === '' ? c.appPrice != null : parseFloat(app) !== c.appPrice);

  async function togglePause() {
    setBusy(true);
    const { error } = await supabase.from('combos').update({ paused: !c.paused }).eq('id', c.id);
    setBusy(false);
    if (error) return setErr('No se pudo cambiar la disponibilidad.');
    onSaved();
  }
  async function save() {
    const p = parseFloat(price);
    const a = app.trim() === '' ? null : parseFloat(app);
    if (!(p >= 0) || (a !== null && !(a >= 0))) return setErr('Revisa los precios.');
    setBusy(true);
    setErr(null);
    const { error } = await supabase.from('combos').update({ price: p, app_price: a }).eq('id', c.id);
    setBusy(false);
    if (error) return setErr('No se pudo guardar. Revisa tu conexión.');
    onSaved();
  }

  return (
    <div className="card grid gap-2">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words font-semibold leading-snug">{c.name}</p>
        <button className="btn shrink-0 px-3 text-sm" style={{ minHeight: 44, color: c.paused ? RED : GREEN }} disabled={busy} onClick={togglePause}>
          {c.paused ? '⏸ Pausado' : '● Disponible'}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs">
          Precio directo
          <input className="field text-right" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs">
          Precio en apps (vacío = igual)
          <input className="field text-right" inputMode="decimal" value={app} onChange={(e) => setApp(e.target.value)} />
        </label>
      </div>
      {err && (
        <p role="alert" className="text-sm" style={{ color: RED }}>
          {err}
        </p>
      )}
      {changed && (
        <button className="btn btn-cta" disabled={busy} onClick={save}>
          {busy ? 'Guardando…' : 'Guardar precios'}
        </button>
      )}
    </div>
  );
}

function IngredientsList({ ings, recipes, vars, onSaved }: { ings: Ing[]; recipes: { variant_id: string; ingredient_id: string }[]; vars: V[]; onSaved: () => void }) {
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const list = ings.filter((i) => i.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.out) - Number(a.out) || a.name.localeCompare(b.name));

  async function toggle(i: Ing) {
    setBusyId(i.id);
    await supabase.from('ingredients').update({ out_of_stock: !i.out, suggestion_ignored: false }).eq('id', i.id);
    setBusyId(null);
    onSaved();
  }

  return (
    <section className="grid gap-2">
      <input className="field" placeholder="Buscar insumo" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="text-xs text-[var(--muted)]">Al marcar un insumo como agotado, el POS te avisa qué platillos lo usan y te pregunta si quieres apagarlos. No se pausa nada hasta que tú lo autorices.</p>
      {list.map((i) => {
        const affected = [...new Set(recipes.filter((r) => r.ingredient_id === i.id).map((r) => r.variant_id))].map((id) => vars.find((v) => v.id === id)).filter(Boolean) as V[];
        return (
          <div key={i.id} className="card flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="break-words font-medium leading-snug">{i.name}</p>
              <p className="text-xs text-[var(--muted)]">{affected.length === 0 ? 'No está en ninguna receta' : `Afecta ${affected.length} ${affected.length === 1 ? 'platillo' : 'platillos'}`}</p>
            </div>
            <button className="btn shrink-0 px-3 text-sm" style={{ minHeight: 44, color: i.out ? RED : GREEN }} aria-pressed={i.out} disabled={busyId === i.id} onClick={() => toggle(i)}>
              {i.out ? 'Agotado' : 'Hay'}
            </button>
          </div>
        );
      })}
    </section>
  );
}

function ExtrasForm({ extras, onSaved }: { extras: { salsa: string; dip: string }; onSaved: () => void }) {
  const [salsa, setSalsa] = useState(extras.salsa);
  const [dip, setDip] = useState(extras.dip);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    if (!(parseFloat(salsa) >= 0) || !(parseFloat(dip) >= 0)) return setMsg({ ok: false, text: 'Revisa los precios.' });
    setBusy(true);
    setMsg(null);
    const r = await supabase.from('app_settings').upsert(
      [
        { key: 'extra_salsa_price', value: String(parseFloat(salsa)) },
        { key: 'extra_dip_price', value: String(parseFloat(dip)) },
      ],
      { onConflict: 'key' }
    );
    setBusy(false);
    if (r.error) return setMsg({ ok: false, text: 'No se pudo guardar. Revisa tu conexión.' });
    setMsg({ ok: true, text: 'Guardado. Aplica en la terminal en la siguiente carga del menú.' });
    onSaved();
  }

  return (
    <section className="card grid gap-3">
      <p className="text-sm text-[var(--muted)]">Lo que se cobra por cada salsa o dip de más, arriba de los incluidos en cada tamaño.</p>
      <label className="flex items-center justify-between gap-3 text-sm">
        Salsa extra
        <input className="field text-right" style={{ width: 110 }} inputMode="decimal" value={salsa} onChange={(e) => setSalsa(e.target.value)} />
      </label>
      <label className="flex items-center justify-between gap-3 text-sm">
        Dip extra
        <input className="field text-right" style={{ width: 110 }} inputMode="decimal" value={dip} onChange={(e) => setDip(e.target.value)} />
      </label>
      {msg && (
        <p role={msg.ok ? 'status' : 'alert'} className="text-sm" style={{ color: msg.ok ? GREEN : RED }}>
          {msg.text}
        </p>
      )}
      <button className="btn btn-cta" disabled={busy} onClick={save}>
        {busy ? 'Guardando…' : 'Guardar extras'}
      </button>
    </section>
  );
}

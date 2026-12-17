'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { loadCatalog } from '@/lib/catalog';
import { buildOrder } from '@/lib/order';
import { cartTotals, money } from '@/lib/pricing';
import { submitOrder } from '@/lib/offline/db';
import { ocrImage } from '@/lib/ocrReader';
import { parseDate, parsePlatformText, type Confidence, type ParsedOrder, type PlatformCode, type Vocab } from '@/lib/platformOrderParser';
import type { Catalog, Modifier, ProductLine, Variant } from '@/types/pos';

type DMod = { uid: string; id: string; confidence: Confidence; key: string; raw: string };
type DItem = { uid: string; raw: string; qty: string; variantId: string; confidence: Confidence; key: string; salsas: DMod[]; dips: DMod[]; note?: string };
type Draft = {
  uid: string; platform: PlatformCode | ''; ref: string; customer: string; when: string;
  items: DItem[]; listTotal: number | null; warnings: string[];
  mode: 'entregado' | 'comanda'; pay: 'plataforma' | 'efectivo'; received: string;
  dupe: boolean; state: 'borrador' | 'guardando' | 'guardado'; error?: string; savedTotal?: number; source: string;
};
type Alias = { platform: string; alias: string; kind: 'variant' | 'combo' | 'salsa' | 'dip' | 'ignore'; targetId: string | null };

const RED = '#B42318';
const GREEN = '#1E5B2A';
const AMBER = '#8A5A00';
const AUTO_RANCH = ['Alitas', 'Boneless'];
const PLAT_LABEL: Record<string, string> = { uber: 'Uber Eats', didi: 'DiDi Food', rappi: 'Rappi' };
const uid = () => crypto.randomUUID();

const toLocalInput = (iso: string | null) => {
  const d = iso ? new Date(iso) : new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function pickBest(list: ParsedOrder[]): ParsedOrder {
  const val = (o: ParsedOrder) => o.items.reduce((s, i) => s + (i.confidence === 'alta' ? 2 : i.target ? 1 : 0.3) + i.mods.length * 0.5, 0);
  return list.reduce((a, b) => (val(b) > val(a) ? b : a), list[0]);
}

/** Importa pedidos de las apps: pegas el texto o una captura y el POS arma el pedido con tu menú. */
export default function PlatformImport() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [aliases, setAliases] = useState<Alias[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setCatalog(await loadCatalog());
      } catch {
        setError('No se pudo cargar tu menú. Revisa tu internet.');
      }
      const { data } = await supabase.from('platform_aliases').select('platform,alias,kind,target_id');
      setAliases(((data ?? []) as any[]).map((a) => ({ platform: a.platform, alias: a.alias, kind: a.kind, targetId: a.target_id })));
    })();
  }, []);

  const vocab: Vocab | null = useMemo(
    () =>
      catalog && {
        variants: catalog.products.flatMap((p) => p.variants.map((v) => ({ id: v.id, productName: p.name, variantName: v.name, label: `${p.name} ${v.name}`, single: p.variants.length === 1 }))),
        combos: [], // los combos de las apps se capturan en la terminal
        salsas: catalog.salsas.map((s) => ({ id: s.id, name: s.name })),
        dips: catalog.dips.map((s) => ({ id: s.id, name: s.name })),
        aliases,
      },
    [catalog, aliases]
  );

  const variantMap = useMemo(() => {
    const m = new Map<string, { product: Catalog['products'][number]; variant: Variant }>();
    catalog?.products.forEach((p) => p.variants.forEach((v) => m.set(v.id, { product: p, variant: v })));
    return m;
  }, [catalog]);

  const channelOf = (code: string) => catalog?.channels.find((c) => c.code === code) ?? null;

  const makeDraft = useCallback(
    async (p: ParsedOrder, source: string, fallbackDate: string | null): Promise<Draft> => {
      const mods = (list: ParsedOrder['items'][number]['mods'], kind: 'salsa' | 'dip'): DMod[] =>
        list
          .filter((m) => (m.target ? m.target.type === kind : kind === 'salsa'))
          .flatMap((m) =>
            Array.from({ length: Math.min(m.qty, 6) }, () => ({ uid: uid(), id: m.target?.id ?? '', confidence: m.confidence, key: m.key, raw: m.raw }))
          );
      const items: DItem[] = p.items.map((it) => ({
        uid: uid(), raw: it.raw, qty: String(it.qty), key: it.key,
        variantId: it.target?.type === 'variant' ? it.target.id ?? '' : '',
        confidence: it.target?.type === 'variant' ? it.confidence : 'ninguna',
        salsas: mods(it.mods, 'salsa'), dips: mods(it.mods, 'dip'),
      }));
      const d: Draft = {
        uid: uid(), platform: p.platform ?? '', ref: p.externalRef ?? '', customer: p.customerName ?? '',
        when: toLocalInput(p.createdAt ?? fallbackDate), items, listTotal: p.listTotal, warnings: p.warnings,
        mode: 'entregado', pay: 'plataforma', received: '', dupe: false, state: 'borrador', source,
      };
      d.dupe = await checkDupe(d);
      return d;
    },
    [catalog] // eslint-disable-line react-hooks/exhaustive-deps
  );

  async function checkDupe(d: Draft): Promise<boolean> {
    const ch = d.platform ? channelOf(d.platform) : null;
    if (!ch || !d.ref.trim()) return false;
    const t = new Date(d.when).getTime();
    const { data } = await supabase
      .from('orders')
      .select('id')
      .eq('channel_id', ch.id)
      .eq('external_ref', d.ref.trim())
      .gte('created_at', new Date(t - 36 * 3600000).toISOString())
      .lte('created_at', new Date(t + 36 * 3600000).toISOString())
      .neq('status', 'cancelado')
      .limit(1);
    return (data ?? []).length > 0;
  }

  const addText = useCallback(
    async (raw: string) => {
      if (!vocab) return setError('El menú todavía no carga; espera un momento.');
      setError(null);
      const p = parsePlatformText(raw, vocab);
      const d = await makeDraft(p, 'Texto pegado', null);
      setDrafts((l) => [d, ...l]);
    },
    [vocab, makeDraft]
  );

  const addFiles = useCallback(
    async (files: File[]) => {
      if (!vocab) return setError('El menú todavía no carga; espera un momento.');
      setError(null);
      for (const f of files) {
        try {
          const results: ParsedOrder[] = [];
          const enough = (texts: string[]) => {
            const parsed = texts.map((t) => parsePlatformText(t, vocab));
            return pickBest(parsed).items.some((i) => i.confidence === 'alta');
          };
          const texts = await ocrImage(f, enough, (m) => setBusy(`${f.name || 'Captura'}: ${m}`));
          texts.forEach((t) => results.push(parsePlatformText(t, vocab)));
          const best = pickBest(results);
          // La fecha suele estar en el otro panel: se toma de cualquier parte de la captura
          const date = best.createdAt ?? texts.map((t) => parseDate(t)).find(Boolean) ?? null;
          const platform = best.platform ?? results.find((r) => r.platform)?.platform ?? null;
          const d = await makeDraft({ ...best, platform, createdAt: date }, f.name || 'Captura', null);
          setDrafts((l) => [d, ...l]);
        } catch {
          setError('No pude leer una de las imágenes. Prueba pegando el texto del pedido.');
        }
      }
      setBusy(null);
    },
    [vocab, makeDraft]
  );

  // Ctrl+V en cualquier parte de la pantalla: imagen o texto
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        void addFiles(files);
        return;
      }
      const txt = e.clipboardData?.getData('text') ?? '';
      if (txt.trim().length > 15) {
        e.preventDefault();
        void addText(txt);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles, addText]);

  const patch = (id: string, p: Partial<Draft>) => setDrafts((l) => l.map((d) => (d.uid === id ? { ...d, ...p } : d)));
  const patchItem = (id: string, itemId: string, p: Partial<DItem>) =>
    setDrafts((l) => l.map((d) => (d.uid === id ? { ...d, items: d.items.map((i) => (i.uid === itemId ? { ...i, ...p } : i)) } : d)));

  /** Productos en formato del carrito, con el Ranch incluido en alitas y boneless (igual que en la terminal) */
  function cartItems(d: Draft): ProductLine[] {
    if (!catalog) return [];
    const ranch = catalog.dips.find((x) => x.name.trim().toLowerCase() === 'ranch');
    const byId = (list: Modifier[], id: string) => list.find((m) => m.id === id);
    return d.items
      .filter((i) => variantMap.has(i.variantId))
      .map((i) => {
        const { product, variant } = variantMap.get(i.variantId)!;
        const salsas = i.salsas.map((m) => byId(catalog.salsas, m.id)).filter(Boolean) as Modifier[];
        let dips = i.dips.map((m) => byId(catalog.dips, m.id)).filter(Boolean) as Modifier[];
        const cat = catalog.categories.find((c) => c.id === product.category_id)?.name ?? '';
        if (dips.length === 0 && ranch && AUTO_RANCH.includes(cat)) dips = Array.from({ length: variant.included_dips }, () => ranch);
        return { key: i.uid, kind: 'product' as const, productName: product.name, variant, salsas, dips, qty: Math.max(1, parseInt(i.qty, 10) || 1) };
      });
  }

  async function save(d: Draft) {
    if (!catalog) return;
    const ch = d.platform ? channelOf(d.platform) : null;
    const items = cartItems(d);
    if (!ch) return patch(d.uid, { error: 'Elige la app (Uber Eats, DiDi o Rappi).' });
    if (items.length === 0 || items.length !== d.items.length) return patch(d.uid, { error: 'Elige el platillo de cada renglón.' });
    patch(d.uid, { state: 'guardando', error: undefined });
    try {
      const comanda = d.mode === 'comanda';
      const order = buildOrder({
        items, channel: ch, extras: catalog.extras,
        customer: { name: d.customer, phone: '', address: '', externalRef: d.ref },
        discount: 0, ownDelivery: false, deliveryFee: 0,
        method: comanda ? null : d.pay,
        cashReceived: !comanda && d.pay === 'efectivo' && parseFloat(d.received) > 0 ? parseFloat(d.received) : undefined,
        status: comanda ? (catalog.features?.alerts ? 'nuevo' : 'en_preparacion') : 'entregado',
        createdAt: new Date(d.when).toISOString(),
      });
      await submitOrder(order);

      // El POS aprende cómo se llama cada cosa en esta app (solo lo que no se reconoció solo)
      const rows = new Map<string, { platform: string; alias: string; kind: string; target_id: string }>();
      for (const i of d.items) {
        if (i.confidence !== 'alta' && i.variantId) rows.set(`v:${i.key}`, { platform: d.platform, alias: i.key, kind: 'variant', target_id: i.variantId });
        for (const [list, kind] of [[i.salsas, 'salsa'], [i.dips, 'dip']] as const)
          for (const m of list) if (m.confidence !== 'alta' && m.id) rows.set(`${kind}:${m.key}`, { platform: d.platform, alias: m.key, kind, target_id: m.id });
      }
      if (rows.size) {
        await supabase.from('platform_aliases').upsert([...rows.values()], { onConflict: 'platform,alias' });
        setAliases((a) => [...a, ...[...rows.values()].map((r) => ({ platform: r.platform, alias: r.alias, kind: r.kind as Alias['kind'], targetId: r.target_id }))]);
      }
      patch(d.uid, { state: 'guardado', savedTotal: order.total });
    } catch {
      patch(d.uid, { state: 'borrador', error: 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.' });
    }
  }

  const allVariants = useMemo(() => (catalog ? catalog.products.map((p) => ({ product: p.name, list: p.variants })) : []), [catalog]);

  return (
    <div className="grid gap-4">
      <section className="card grid gap-3">
        <div>
          <h2 className="text-lg font-bold">Importar pedidos de las apps</h2>
          <p className="text-sm text-[var(--muted)]">
            Abre el pedido en la app y pásalo aquí: el POS reconoce los platillos y las salsas con tu menú. Los precios son los de tu lista, no los de la app.
          </p>
        </div>
        <ol className="list-decimal pl-5 text-sm text-[var(--muted)]">
          <li>
            <strong>Texto:</strong> en la computadora, con el pedido abierto, selecciona todo (Ctrl+A), copia (Ctrl+C) y pega aquí (Ctrl+V).
          </li>
          <li>
            <strong>Captura:</strong> toma la captura y pégala aquí (Ctrl+V) o elígela abajo. Puedes elegir varias; lee una por una.
          </li>
        </ol>
        <div className="grid gap-2 desk:grid-cols-2">
          <label className="btn btn-primary cursor-pointer text-center" style={{ minHeight: 48 }}>
            Elegir capturas…
            <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void addFiles(f); }} />
          </label>
          <button className="btn" onClick={() => document.getElementById('import-text')?.focus()}>
            Escribir o pegar texto
          </button>
        </div>
        <textarea
          id="import-text"
          className="field min-h-[80px]"
          placeholder="Pega aquí el texto del pedido (Ctrl+V)"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const t = e.clipboardData.getData('text');
            if (t.trim().length > 15) {
              e.preventDefault();
              void addText(t);
            }
          }}
        />
        <button className="btn" disabled={!text.trim() || !vocab} onClick={() => { void addText(text); setText(''); }}>
          Leer este texto
        </button>
        {busy && (
          <p role="status" className="text-sm font-semibold">
            ⏳ {busy}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm" style={{ color: RED }}>
            {error}
          </p>
        )}
      </section>

      {drafts.map((d) => {
        const ch = d.platform ? channelOf(d.platform) : null;
        const items = cartItems(d);
        const totals = ch && catalog ? cartTotals(items, ch.id, catalog.extras, 0, 0) : { subtotal: 0, total: 0 };
        const mismatch = d.listTotal !== null && Math.abs(d.listTotal - totals.subtotal) > 0.5;

        if (d.state === 'guardado')
          return (
            <section key={d.uid} className="card" style={{ borderColor: GREEN, borderWidth: 2 }}>
              <p className="font-semibold" style={{ color: GREEN }}>
                ✓ Guardado · {PLAT_LABEL[d.platform] ?? d.platform} {d.ref} · {money(d.savedTotal ?? 0)}
              </p>
              <button className="mt-1 text-sm underline" onClick={() => setDrafts((l) => l.filter((x) => x.uid !== d.uid))}>
                Quitar de la lista
              </button>
            </section>
          );

        return (
          <section key={d.uid} className="card grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                {PLAT_LABEL[d.platform] ?? 'App sin identificar'} {d.ref && `· ${d.ref}`}
              </p>
              <span className="text-xs text-[var(--muted)]">{d.source}</span>
            </div>

            {d.dupe && (
              <p className="rounded-[10px] px-3 py-2 text-sm font-semibold" style={{ background: '#FCE9E7', color: RED }}>
                Ya hay un pedido con este código en esa app. Si lo guardas se duplicará.
              </p>
            )}
            {d.warnings.map((w) => (
              <p key={w} className="text-sm" style={{ color: AMBER }}>
                ⚠ {w}
              </p>
            ))}

            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-xs">
                App
                <select className="field" value={d.platform} onChange={(e) => patch(d.uid, { platform: e.target.value as PlatformCode })}>
                  <option value="">Elige…</option>
                  {Object.entries(PLAT_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-xs">
                Código del pedido
                <input className="field" value={d.ref} onChange={(e) => patch(d.uid, { ref: e.target.value })} onBlur={async () => patch(d.uid, { dupe: await checkDupe(d) })} />
              </label>
              <label className="grid gap-1 text-xs">
                Cliente (opcional)
                <input className="field" value={d.customer} onChange={(e) => patch(d.uid, { customer: e.target.value })} />
              </label>
              <label className="grid gap-1 text-xs">
                Fecha y hora de la venta
                <input className="field" type="datetime-local" value={d.when} onChange={(e) => patch(d.uid, { when: e.target.value })} />
              </label>
            </div>

            {d.items.map((it) => {
              const sel = variantMap.get(it.variantId);
              const flag = it.confidence === 'alta' ? GREEN : it.confidence === 'dudosa' ? AMBER : RED;
              return (
                <div key={it.uid} className="grid gap-2 rounded-[10px] border p-3" style={{ borderColor: flag, borderWidth: 2 }}>
                  <p className="text-xs" style={{ color: flag }}>
                    Leído: &quot;{it.raw}&quot; · {it.confidence === 'alta' ? 'reconocido' : it.confidence === 'dudosa' ? 'revisa que sea este' : 'elige el platillo'}
                  </p>
                  <div className="grid grid-cols-[72px_1fr] gap-2">
                    <input className="field text-center" inputMode="numeric" aria-label="Cantidad" value={it.qty} onChange={(e) => patchItem(d.uid, it.uid, { qty: e.target.value })} />
                    <select className="field" aria-label="Platillo" value={it.variantId} onChange={(e) => patchItem(d.uid, it.uid, { variantId: e.target.value })}>
                      <option value="">Elige el platillo…</option>
                      {allVariants.map((g) => (
                        <optgroup key={g.product} label={g.product}>
                          {g.list.map((v) => (
                            <option key={v.id} value={v.id}>
                              {g.product} · {v.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  {(['salsas', 'dips'] as const).map((kind) => {
                    const setList = (next: DMod[]) => patchItem(d.uid, it.uid, kind === 'salsas' ? { salsas: next } : { dips: next });
                    return (
                    <div key={kind} className="grid gap-1">
                      {it[kind].map((m) => (
                        <div key={m.uid} className="flex items-center gap-2">
                          <span className="w-12 text-xs text-[var(--muted)]">{kind === 'salsas' ? 'Salsa' : 'Dip'}</span>
                          <select
                            className="field"
                            value={m.id}
                            style={{ borderColor: m.confidence === 'alta' ? undefined : m.id ? AMBER : RED }}
                            onChange={(e) => setList(it[kind].map((x) => (x.uid === m.uid ? { ...x, id: e.target.value } : x)))}
                          >
                            <option value="">Elige… (leído: {m.raw})</option>
                            {(catalog?.[kind === 'salsas' ? 'salsas' : 'dips'] ?? []).map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                          </select>
                          <button className="btn shrink-0" style={{ minHeight: 40, width: 40, padding: 0 }} aria-label="Quitar" onClick={() => setList(it[kind].filter((x) => x.uid !== m.uid))}>
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                    );
                  })}
                  <div className="flex flex-wrap items-center gap-2">
                    <button className="btn px-3 text-sm" style={{ minHeight: 40 }} onClick={() => patchItem(d.uid, it.uid, { salsas: [...it.salsas, { uid: uid(), id: '', confidence: 'ninguna', key: '', raw: '' }] })}>
                      + Salsa
                    </button>
                    <button className="btn px-3 text-sm" style={{ minHeight: 40 }} onClick={() => patchItem(d.uid, it.uid, { dips: [...it.dips, { uid: uid(), id: '', confidence: 'ninguna', key: '', raw: '' }] })}>
                      + Dip
                    </button>
                    {sel && (
                      <span className="text-xs" style={{ color: it.salsas.length < sel.variant.included_salsas ? RED : 'var(--muted)' }}>
                        Incluye {sel.variant.included_salsas} {sel.variant.included_salsas === 1 ? 'salsa' : 'salsas'} · elegiste {it.salsas.length}
                        {it.dips.length === 0 && sel.variant.included_dips > 0 ? ` · dips: Ranch automático si aplica` : ''}
                      </span>
                    )}
                    <button className="ml-auto text-sm underline" onClick={() => patch(d.uid, { items: d.items.filter((x) => x.uid !== it.uid) })}>
                      Quitar renglón
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="flex items-baseline justify-between">
              <span className="text-[var(--muted)]">Total en el POS (precio de lista)</span>
              <span className="text-2xl font-bold">{money(totals.total)}</span>
            </div>
            {mismatch && (
              <p className="text-sm" style={{ color: AMBER }}>
                ⚠ La app marca {money(d.listTotal ?? 0)} de subtotal y el POS {money(totals.subtotal)}. Revisa los platillos o el precio por app.
              </p>
            )}

            <div className="grid gap-2">
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Cómo registrarlo">
                <button type="button" aria-pressed={d.mode === 'entregado'} className="btn btn-pay px-2 text-sm" style={{ minHeight: 48 }} onClick={() => patch(d.uid, { mode: 'entregado' })}>
                  Venta ya entregada
                </button>
                <button type="button" aria-pressed={d.mode === 'comanda'} className="btn btn-pay px-2 text-sm" style={{ minHeight: 48 }} onClick={() => patch(d.uid, { mode: 'comanda' })}>
                  Mandar a cocina
                </button>
              </div>
              {d.mode === 'entregado' && (
                <>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Pago">
                    <button type="button" aria-pressed={d.pay === 'plataforma'} className="btn btn-pay px-2 text-sm" style={{ minHeight: 44 }} onClick={() => patch(d.uid, { pay: 'plataforma' })}>
                      A espera de pago de la app
                    </button>
                    <button type="button" aria-pressed={d.pay === 'efectivo'} className="btn btn-pay px-2 text-sm" style={{ minHeight: 44 }} onClick={() => patch(d.uid, { pay: 'efectivo' })}>
                      Efectivo
                    </button>
                  </div>
                  {d.pay === 'efectivo' && (
                    <input className="field text-right" inputMode="decimal" placeholder="Lo que me entregó la app (vacío = el total)" value={d.received} onChange={(e) => patch(d.uid, { received: e.target.value })} />
                  )}
                </>
              )}
            </div>

            {d.error && (
              <p role="alert" className="text-sm" style={{ color: RED }}>
                {d.error}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button className="btn" onClick={() => setDrafts((l) => l.filter((x) => x.uid !== d.uid))}>
                Descartar
              </button>
              <button className="btn btn-cta" disabled={d.state === 'guardando' || d.items.length === 0} onClick={() => save(d)}>
                {d.state === 'guardando' ? 'Guardando…' : d.dupe ? 'Guardar de todos modos' : 'Guardar pedido'}
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}

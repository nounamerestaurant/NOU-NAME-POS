'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';

type V = { id: string; name: string; price: string; salsas: string; dips: string; active: boolean; isNew?: boolean };
type Cat = { id: string; name: string; sort_order: number };
type P = { id: string; name: string; description: string; cook: string; active: boolean; category: string; catOrder: number; order: number; variants: V[] };

const RED = '#B42318';
const GREEN = '#1E5B2A';

export default function ProductosPage() {
  const [products, setProducts] = useState<P[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catList, setCatList] = useState<Cat[]>([]);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const c = await supabase.from('categories').select('id,name,sort_order').order('sort_order');
    setCatList((c.data ?? []) as Cat[]);
    const { data, error } = await supabase
      .from('products')
      .select(
        'id,name,description,cook_minutes,is_active,sort_order,categories(name,sort_order),' +
          'product_variants(id,name,base_price,included_salsas,included_dips,is_active,sort_order)'
      )
      .order('sort_order');
    if (error) {
      setError('No se pudieron cargar los productos. Revisa tu conexión a internet.');
      setLoading(false);
      return;
    }
    setError(null);
    setProducts(
      ((data ?? []) as any[]).map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description ?? '',
        cook: p.cook_minutes == null ? '' : String(p.cook_minutes),
        active: p.is_active,
        category: p.categories?.name ?? 'Sin categoría',
        catOrder: p.categories?.sort_order ?? 999,
        order: p.sort_order ?? 0,
        variants: [...(p.product_variants ?? [])]
          .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map((v: any) => ({
            id: v.id,
            name: v.name,
            price: String(v.base_price),
            salsas: String(v.included_salsas),
            dips: String(v.included_dips),
            active: v.is_active,
          })),
      }))
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const cats = [...new Set([...products].sort((a, b) => a.catOrder - b.catOrder).map((p) => p.category))];

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Productos</h1>
        <button className="btn btn-cta" onClick={() => setCreating(true)}>
          + Nuevo producto
        </button>
      </div>
      <p className="text-sm text-[var(--muted)]">
        Cambia nombre, precio y lo que incluye cada producto. Los cambios aplican a las ventas nuevas; los tickets y reportes
        anteriores conservan el nombre y precio de cuando se vendieron.
      </p>
      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}
      {loading && <p className="text-[var(--muted)]">Cargando…</p>}

      {cats.map((cat) => (
        <section key={cat} className="grid gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">{cat}</h2>
          {products
            .filter((p) => p.category === cat)
            .sort((a, b) => a.order - b.order)
            .map((p) => (
              <ProductEditor key={p.id} product={p} onSaved={load} />
            ))}
        </section>
      ))}
      {creating && (
        <NewProductModal
          categories={catList}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function ProductEditor({ product, onSaved }: { product: P; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(product.name);
  const [desc, setDesc] = useState(product.description);
  const [cook, setCook] = useState(product.cook);
  const [active, setActive] = useState(product.active);
  const [vs, setVs] = useState<V[]>(product.variants);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Si se recarga el catálogo, el formulario toma los datos guardados
  useEffect(() => {
    setName(product.name);
    setDesc(product.description);
    setCook(product.cook);
    setActive(product.active);
    setVs(product.variants);
  }, [product]);

  const addSize = () =>
    setVs((list) => [...list, { id: 'new-' + crypto.randomUUID(), name: '', price: '', salsas: '0', dips: '0', active: true, isNew: true }]);
  const dropNew = (id: string) => setVs((list) => list.filter((v) => v.id !== id));

  const patchV = (id: string, patch: Partial<V>) => setVs((list) => list.map((v) => (v.id === id ? { ...v, ...patch } : v)));

  async function save() {
    setMsg(null);
    if (!name.trim()) return setMsg({ ok: false, text: 'El producto necesita un nombre.' });
    for (const v of vs) {
      const price = parseFloat(v.price);
      const salsas = parseInt(v.salsas, 10);
      const dips = parseInt(v.dips, 10);
      if (!v.name.trim()) return setMsg({ ok: false, text: 'Cada tamaño necesita un nombre.' });
      if (!(price >= 0)) return setMsg({ ok: false, text: `Revisa el precio de "${v.name}".` });
      if (!(salsas >= 0) || !(dips >= 0)) return setMsg({ ok: false, text: `Revisa las salsas/dips incluidos de "${v.name}".` });
    }
    setBusy(true);
    const p = await supabase
      .from('products')
      .update({ name: name.trim(), description: desc.trim() || null, is_active: active, cook_minutes: cook.trim() === '' ? null : parseInt(cook, 10) })
      .eq('id', product.id);
    let failed = !!p.error;
    for (const [i, v] of vs.entries()) {
      if (v.isNew) {
        const r = await supabase.from('product_variants').insert({
          product_id: product.id,
          name: v.name.trim(),
          base_price: parseFloat(v.price),
          included_salsas: parseInt(v.salsas, 10),
          included_dips: parseInt(v.dips, 10),
          sort_order: i,
          is_active: v.active,
        });
        if (r.error) failed = true;
        continue;
      }
      const r = await supabase
        .from('product_variants')
        .update({
          name: v.name.trim(),
          base_price: parseFloat(v.price),
          included_salsas: parseInt(v.salsas, 10),
          included_dips: parseInt(v.dips, 10),
          is_active: v.active,
        })
        .eq('id', v.id);
      if (r.error) failed = true;
    }
    setBusy(false);
    if (failed) return setMsg({ ok: false, text: 'No se pudo guardar todo. Revisa tu conexión e intenta de nuevo.' });
    setMsg({ ok: true, text: 'Guardado. Ya aplica en la terminal.' });
    onSaved();
  }

  const prices = vs.map((v) => parseFloat(v.price)).filter((n) => !isNaN(n));
  const range = prices.length
    ? Math.min(...prices) === Math.max(...prices)
      ? money(prices[0])
      : `${money(Math.min(...prices))} – ${money(Math.max(...prices))}`
    : '';

  return (
    <div className="card" style={{ opacity: product.active ? 1 : 0.6 }}>
      <button className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="min-w-0">
          <span className="block truncate font-bold">{product.name}</span>
          <span className="block text-xs text-[var(--muted)]">
            {product.variants.length} {product.variants.length === 1 ? 'tamaño' : 'tamaños'} · {range}
            {!product.active && ' · oculto'}
          </span>
        </span>
        <span aria-hidden>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="mt-3 grid gap-3">
          <label className="grid gap-1 text-sm">
            Nombre
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            Descripción (opcional)
            <input className="field" value={desc} onChange={(e) => setDesc(e.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            Tiempo de cocción en minutos (aparece como timer en Pedidos en curso; vacío = sin timer)
            <input className="field" inputMode="numeric" value={cook} onChange={(e) => setCook(e.target.value)} placeholder="ej. 13" />
          </label>

          {vs.map((v) => (
            <div key={v.id} className="grid gap-2 rounded-[10px] border p-3" style={{ borderColor: 'var(--line)' }}>
              <label className="grid gap-1 text-sm">
                Nombre del tamaño
                <input className="field" value={v.name} onChange={(e) => patchV(v.id, { name: e.target.value })} />
              </label>
              <div className="grid grid-cols-3 gap-2">
                <label className="grid gap-1 text-xs">
                  Precio
                  <input className="field text-right" inputMode="decimal" value={v.price} onChange={(e) => patchV(v.id, { price: e.target.value })} />
                </label>
                <label className="grid gap-1 text-xs">
                  Salsas incluidas
                  <input className="field text-right" inputMode="numeric" value={v.salsas} onChange={(e) => patchV(v.id, { salsas: e.target.value })} />
                </label>
                <label className="grid gap-1 text-xs">
                  Dips incluidos
                  <input className="field text-right" inputMode="numeric" value={v.dips} onChange={(e) => patchV(v.id, { dips: e.target.value })} />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={v.active} onChange={(e) => patchV(v.id, { active: e.target.checked })} />
                Disponible en la terminal
              </label>
              {v.isNew && (
                <button type="button" className="w-fit text-sm underline" onClick={() => dropNew(v.id)}>
                  Quitar este tamaño
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn border-dashed" onClick={addSize}>
            + Agregar tamaño
          </button>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Producto visible en la terminal
          </label>

          {msg && (
            <p role={msg.ok ? 'status' : 'alert'} className="text-sm" style={{ color: msg.ok ? GREEN : RED }}>
              {msg.text}
            </p>
          )}
          <button className="btn btn-cta" disabled={busy} onClick={save}>
            {busy ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      )}
    </div>
  );
}

const NEW_CAT = '__new__';

function NewProductModal({ categories, onClose, onCreated }: { categories: Cat[]; onClose: () => void; onCreated: () => void }) {
  const [catId, setCatId] = useState(categories[0]?.id ?? NEW_CAT);
  const [newCat, setNewCat] = useState('');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [cook, setCook] = useState('');
  const [vs, setVs] = useState<V[]>([{ id: crypto.randomUUID(), name: 'Normal', price: '', salsas: '0', dips: '0', active: true }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const patchV = (id: string, patch: Partial<V>) => setVs((l) => l.map((v) => (v.id === id ? { ...v, ...patch } : v)));

  async function save() {
    setErr(null);
    if (catId === NEW_CAT && !newCat.trim()) return setErr('Escribe el nombre de la categoría.');
    if (!name.trim()) return setErr('El producto necesita un nombre.');
    for (const v of vs) {
      if (!v.name.trim()) return setErr('Cada tamaño necesita un nombre (ej. Normal, Personal, Pareja).');
      if (!(parseFloat(v.price) >= 0)) return setErr(`Revisa el precio de "${v.name}".`);
      if (!(parseInt(v.salsas, 10) >= 0) || !(parseInt(v.dips, 10) >= 0)) return setErr(`Revisa las salsas/dips de "${v.name}".`);
    }
    setBusy(true);
    try {
      let category = catId;
      if (catId === NEW_CAT) {
        const max = Math.max(0, ...categories.map((c) => c.sort_order));
        const c = await supabase.from('categories').insert({ name: newCat.trim(), sort_order: max + 1 }).select('id').single();
        if (c.error || !c.data) throw new Error('No se pudo crear la categoría.');
        category = c.data.id;
      }
      const last = await supabase.from('products').select('sort_order').eq('category_id', category).order('sort_order', { ascending: false }).limit(1);
      const order = ((last.data?.[0] as any)?.sort_order ?? 0) + 1;
      const p = await supabase
        .from('products')
        .insert({ category_id: category, name: name.trim(), description: desc.trim() || null, cook_minutes: cook.trim() === '' ? null : parseInt(cook, 10), sort_order: order })
        .select('id')
        .single();
      if (p.error || !p.data) throw new Error('No se pudo crear el producto.');
      const v = await supabase.from('product_variants').insert(
        vs.map((x, i) => ({
          product_id: p.data.id,
          name: x.name.trim(),
          base_price: parseFloat(x.price),
          included_salsas: parseInt(x.salsas, 10),
          included_dips: parseInt(x.dips, 10),
          sort_order: i,
        }))
      );
      if (v.error) {
        await supabase.from('products').delete().eq('id', p.data.id); // no dejar un producto sin tamaños
        throw new Error('No se pudieron guardar los tamaños. Intenta de nuevo.');
      }
      onCreated();
    } catch (e: any) {
      setErr(e.message ?? 'No se pudo guardar. Revisa tu conexión a internet.');
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Nuevo producto">
      <div className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-lg desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-y-auto p-5">
          <h2 className="text-lg font-bold">Nuevo producto</h2>
          <div className="mt-3 grid gap-3">
            <label className="grid gap-1 text-sm">
              Categoría
              <select className="field" value={catId} onChange={(e) => setCatId(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value={NEW_CAT}>+ Nueva categoría…</option>
              </select>
            </label>
            {catId === NEW_CAT && <input className="field" placeholder="Nombre de la nueva categoría" value={newCat} onChange={(e) => setNewCat(e.target.value)} />}
            <label className="grid gap-1 text-sm">
              Nombre del producto
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
            <label className="grid gap-1 text-sm">
              Descripción (opcional)
              <input className="field" value={desc} onChange={(e) => setDesc(e.target.value)} />
            </label>
            <label className="grid gap-1 text-sm">
              Tiempo de cocción en minutos (opcional, para el timer de cocina)
              <input className="field" inputMode="numeric" value={cook} onChange={(e) => setCook(e.target.value)} />
            </label>

            {vs.map((v, i) => (
              <div key={v.id} className="grid gap-2 rounded-[10px] border p-3" style={{ borderColor: 'var(--line)' }}>
                <label className="grid gap-1 text-sm">
                  {vs.length > 1 ? `Tamaño ${i + 1}` : 'Tamaño'} (ej. Normal, Personal, Pareja)
                  <input className="field" value={v.name} onChange={(e) => patchV(v.id, { name: e.target.value })} />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <label className="grid gap-1 text-xs">
                    Precio
                    <input className="field text-right" inputMode="decimal" value={v.price} onChange={(e) => patchV(v.id, { price: e.target.value })} />
                  </label>
                  <label className="grid gap-1 text-xs">
                    Salsas incl.
                    <input className="field text-right" inputMode="numeric" value={v.salsas} onChange={(e) => patchV(v.id, { salsas: e.target.value })} />
                  </label>
                  <label className="grid gap-1 text-xs">
                    Dips incl.
                    <input className="field text-right" inputMode="numeric" value={v.dips} onChange={(e) => patchV(v.id, { dips: e.target.value })} />
                  </label>
                </div>
                {vs.length > 1 && (
                  <button type="button" className="w-fit text-sm underline" onClick={() => setVs((l) => l.filter((x) => x.id !== v.id))}>
                    Quitar este tamaño
                  </button>
                )}
              </div>
            ))}
            <button type="button" className="btn border-dashed" onClick={() => setVs((l) => [...l, { id: crypto.randomUUID(), name: '', price: '', salsas: '0', dips: '0', active: true }])}>
              + Agregar otro tamaño
            </button>

            {err && (
              <p role="alert" className="text-sm" style={{ color: RED }}>
                {err}
              </p>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t p-4" style={{ borderColor: 'var(--line)' }}>
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-cta" disabled={busy} onClick={save}>
            {busy ? 'Guardando…' : 'Crear producto'}
          </button>
        </div>
      </div>
    </div>
  );
}

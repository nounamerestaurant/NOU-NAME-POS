'use client';
import { useState } from 'react';
import type { Catalog, Modifier, NewItem, Product } from '@/types/pos';
import { money, productUnit } from '@/lib/pricing';

export function SauceGrid({
  title,
  options,
  picked,
  setPicked,
  included,
  extraPrice,
}: {
  title: string;
  options: Modifier[];
  picked: Modifier[];
  setPicked: (m: Modifier[]) => void;
  included: number;
  extraPrice: number;
}) {
  const count = (id: string) => picked.filter((m) => m.id === id).length;
  const add = (m: Modifier) => setPicked([...picked, m]);
  const remove = (m: Modifier) => {
    const i = picked.map((p) => p.id).lastIndexOf(m.id);
    if (i >= 0) setPicked(picked.filter((_, j) => j !== i));
  };
  const extra = Math.max(0, picked.length - included);

  return (
    <section className="mt-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <span className="text-sm" style={{ color: picked.length < included ? '#B42318' : 'var(--muted)' }}>
          {picked.length} de {included} incluidas
          {extra > 0 && ` · ${extra} extra (+${money(extra * extraPrice)})`}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 desk:grid-cols-3">
        {options.map((m) => {
          const n = count(m.id);
          return (
            <div
              key={m.id}
              className="flex items-stretch overflow-hidden rounded-[10px] border bg-white"
              style={{ borderColor: n ? 'var(--ink)' : 'var(--line)' }}
            >
              <button
                type="button"
                onClick={() => add(m)}
                className="flex min-h-[48px] flex-1 items-center gap-2 px-3 text-left text-sm font-medium"
              >
                <span
                  className="h-4 w-4 shrink-0 rounded-full border border-black/10"
                  style={{ background: m.color ?? '#ccc' }}
                />
                {m.name}
              </button>
              {n > 0 && (
                <button
                  type="button"
                  onClick={() => remove(m)}
                  aria-label={`Quitar ${m.name}`}
                  className="w-12 border-l text-sm font-bold"
                  style={{ borderColor: 'var(--line)' }}
                >
                  {n} −
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// Categorías cuyos dips incluidos son siempre Ranch (se precargan; se pueden cambiar con "Cambiar dips")
const AUTO_RANCH_CATEGORIES = ['Alitas', 'Boneless'];

export default function ItemModal({
  product,
  catalog,
  channelId,
  initialVariantId,
  onClose,
  onAdd,
}: {
  product: Product;
  catalog: Catalog;
  channelId: string;
  initialVariantId?: string;
  onClose: () => void;
  onAdd: (item: NewItem) => void;
}) {
  const ranch = catalog.dips.find((d) => d.name.trim().toLowerCase() === 'ranch');
  const categoryName = catalog.categories.find((c) => c.id === product.category_id)?.name ?? '';
  const autoRanch = !!ranch && AUTO_RANCH_CATEGORIES.includes(categoryName);
  const defaultDips = (v: { included_dips: number }): Modifier[] =>
    autoRanch && ranch ? Array.from({ length: v.included_dips }, () => ranch) : [];

  const startVariant = product.variants.find((v) => v.id === initialVariantId) ?? product.variants[0];
  const [variantId, setVariantId] = useState(startVariant.id);
  const [salsas, setSalsas] = useState<Modifier[]>([]);
  const [dips, setDips] = useState<Modifier[]>(() => defaultDips(startVariant));
  const [editDips, setEditDips] = useState(false); // abre el selector completo de dips
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState('');

  const variant = product.variants.find((v) => v.id === variantId)!;
  const unit = productUnit(variant, salsas, dips, channelId, catalog.extras);
  const missingS = Math.max(0, variant.included_salsas - salsas.length);
  const missingD = Math.max(0, variant.included_dips - dips.length);
  const ready = missingS === 0 && missingD === 0;

  const hint = [
    missingS > 0 && `${missingS} ${missingS === 1 ? 'salsa' : 'salsas'}`,
    missingD > 0 && `${missingD} ${missingD === 1 ? 'dip' : 'dips'}`,
  ]
    .filter(Boolean)
    .join(' y ');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
    >
      <div
        className="flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-xl desk:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="overflow-y-auto p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">{product.name}</h2>
              {product.description && <p className="text-sm text-[var(--muted)]">{product.description}</p>}
            </div>
            <button className="btn" onClick={onClose} aria-label="Cerrar">
              Cerrar
            </button>
          </div>

          {product.variants.length > 1 && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              {product.variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  disabled={!!v.unavailable}
                  onClick={() => {
                    setVariantId(v.id);
                    setDips(defaultDips(v)); // el Ranch incluido se ajusta al tamaño
                    setEditDips(false);
                  }}
                  className={`btn flex flex-col items-start py-2 text-left ${v.id === variantId ? 'btn-primary' : ''}`}
                >
                  <span>{v.name}</span>
                  <span className="text-sm font-normal opacity-80">
                    {v.unavailable ?? money(v.channelPrices[channelId] ?? v.base_price)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {variant.included_salsas > 0 && (
            <SauceGrid
              title="Salsas"
              options={catalog.salsas}
              picked={salsas}
              setPicked={setSalsas}
              included={variant.included_salsas}
              extraPrice={catalog.extras.salsa}
            />
          )}
          {variant.included_dips > 0 && autoRanch && !editDips && (
            <section className="mt-5 flex items-center justify-between gap-2 rounded-[10px] border bg-white px-3 py-2" style={{ borderColor: 'var(--line)' }}>
              <span className="text-sm">
                <span className="font-semibold">Dips:</span> Ranch × {variant.included_dips}{' '}
                <span className="text-[var(--muted)]">(incluido)</span>
              </span>
              <button type="button" className="btn min-h-[40px] px-3 text-sm" onClick={() => setEditDips(true)}>
                Cambiar / extra
              </button>
            </section>
          )}
          {variant.included_dips > 0 && (!autoRanch || editDips) && (
            <SauceGrid
              title="Dips"
              options={catalog.dips}
              picked={dips}
              setPicked={setDips}
              included={variant.included_dips}
              extraPrice={catalog.extras.dip}
            />
          )}

          <input
            className="field mt-5"
            placeholder="Nota para cocina (sin picante, bien dorado…)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex items-center gap-3 border-t p-4" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center rounded-[10px] border bg-white" style={{ borderColor: 'var(--line)' }}>
            <button className="h-12 w-12 text-xl" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Menos">
              −
            </button>
            <span className="w-8 text-center font-semibold">{qty}</span>
            <button className="h-12 w-12 text-xl" onClick={() => setQty(qty + 1)} aria-label="Más">
              +
            </button>
          </div>
          <button
            className="btn btn-primary flex-1"
            disabled={!ready}
            onClick={() => {
              onAdd({ kind: 'product', productName: product.name, variant, salsas, dips, qty, notes });
              onClose();
            }}
          >
            {ready ? `Agregar · ${money(unit * qty)}` : `Falta elegir ${hint}`}
          </button>
        </div>
      </div>
    </div>
  );
}

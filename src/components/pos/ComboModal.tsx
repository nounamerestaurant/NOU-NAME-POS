'use client';
import { useState } from 'react';
import type { Catalog, Combo, ComboPart, Modifier, NewItem } from '@/types/pos';
import { comboPrice, comboUnit, money } from '@/lib/pricing';
import { SauceGrid } from './ItemModal';

type SlotState = { optionIndex: number; salsas: Modifier[]; dips: Modifier[] };

// Productos cuyos dips incluidos son siempre Ranch (se precargan; se pueden cambiar)
const AUTO_RANCH_PRODUCTS = ['Alitas', 'Boneless'];

export default function ComboModal({
  combo,
  catalog,
  channelId,
  onClose,
  onAdd,
}: {
  combo: Combo;
  catalog: Catalog;
  channelId: string;
  onClose: () => void;
  onAdd: (item: NewItem) => void;
}) {
  const ranch = catalog.dips.find((d) => d.name.trim().toLowerCase() === 'ranch');
  const defaultDips = (slot: Combo['slots'][number], optionIndex: number): Modifier[] =>
    ranch && AUTO_RANCH_PRODUCTS.includes(slot.options[optionIndex]?.productName)
      ? Array.from({ length: slot.included_dips }, () => ranch)
      : [];
  const [state, setState] = useState<Record<string, SlotState>>(
    Object.fromEntries(combo.slots.map((s) => [s.id, { optionIndex: 0, salsas: [], dips: defaultDips(s, 0) }]))
  );
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState('');

  const patch = (slotId: string, p: Partial<SlotState>) =>
    setState((s) => ({ ...s, [slotId]: { ...s[slotId], ...p } }));

  const parts: ComboPart[] = combo.slots.map((slot) => {
    const st = state[slot.id];
    const opt = slot.options[st.optionIndex];
    return {
      slot,
      productName: opt.productName,
      variant: opt.variant,
      priceDelta: opt.price_delta,
      salsas: st.salsas,
      dips: st.dips,
    };
  });

  const unit = comboUnit(combo, parts, catalog.extras, channelId);
  const missing = parts.reduce(
    (n, p) =>
      n +
      Math.max(0, p.slot.included_salsas - p.salsas.length) +
      Math.max(0, p.slot.included_dips - p.dips.length),
    0
  );
  const ready = missing === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={combo.name}
    >
      <div
        className="flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-xl desk:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="overflow-y-auto p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">{combo.name}</h2>
              <p className="text-sm text-[var(--muted)]">
                {combo.description} · {money(comboPrice(combo, channelId))}
              </p>
            </div>
            <button className="btn" onClick={onClose}>
              Cerrar
            </button>
          </div>

          {combo.slots.map((slot) => {
            const st = state[slot.id];
            return (
              <div key={slot.id} className="mt-6 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
                <h3 className="text-lg font-bold">{slot.label}</h3>

                {slot.options.length > 1 && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {slot.options.map((o, i) => (
                      <button
                        key={o.variant.id}
                        type="button"
                        disabled={!!o.variant.unavailable}
                        onClick={() => patch(slot.id, { optionIndex: i, dips: defaultDips(slot, i) })}
                        className={`btn flex flex-col items-start py-2 text-left ${i === st.optionIndex ? 'btn-primary' : ''}`}
                      >
                        <span>
                          {o.productName} {o.variant.name}
                        </span>
                        {o.variant.unavailable ? (
                          <span className="text-sm font-normal opacity-80">{o.variant.unavailable}</span>
                        ) : (
                          o.price_delta > 0 && <span className="text-sm font-normal opacity-80">+{money(o.price_delta)}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {slot.included_salsas > 0 && (
                  <SauceGrid
                    title="Salsas"
                    options={catalog.salsas}
                    picked={st.salsas}
                    setPicked={(m) => patch(slot.id, { salsas: m })}
                    included={slot.included_salsas}
                    extraPrice={catalog.extras.salsa}
                  />
                )}
                {slot.included_dips > 0 && (
                  <SauceGrid
                    title="Dips"
                    options={catalog.dips}
                    picked={st.dips}
                    setPicked={(m) => patch(slot.id, { dips: m })}
                    included={slot.included_dips}
                    extraPrice={catalog.extras.dip}
                  />
                )}
              </div>
            );
          })}

          <input
            className="field mt-5"
            placeholder="Nota para cocina"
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
              onAdd({ kind: 'combo', combo, parts, qty, notes });
              onClose();
            }}
          >
            {ready
              ? `Agregar · ${money(unit * qty)}`
              : `Falta elegir ${missing} ${missing === 1 ? 'salsa' : 'salsas'}`}
          </button>
        </div>
      </div>
    </div>
  );
}

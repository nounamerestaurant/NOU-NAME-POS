'use client';
import { useState } from 'react';
import type { NewItem } from '@/types/pos';
import { money } from '@/lib/pricing';

export default function CustomItemModal({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (item: NewItem) => void;
}) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState(1);

  const priceNum = parseFloat(price) || 0;
  const ready = name.trim().length > 0 && priceNum > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Producto libre"
    >
      <div
        className="w-full rounded-t-2xl bg-[var(--paper)] p-5 desk:max-w-md desk:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Producto libre</h2>
            <p className="text-sm text-[var(--muted)]">Para cobrar algo que no está en el menú. No descuenta inventario.</p>
          </div>
          <button className="btn" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <input
          className="field mt-4"
          placeholder="Concepto (ej. Orden especial de 750 g)"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="field mt-2 text-xl"
          inputMode="decimal"
          placeholder="Precio unitario"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />

        <div className="mt-4 flex items-center gap-3">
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
              onAdd({ kind: 'custom', name: name.trim(), price: priceNum, qty });
              onClose();
            }}
          >
            {ready ? `Agregar · ${money(priceNum * qty)}` : 'Escribe concepto y precio'}
          </button>
        </div>
      </div>
    </div>
  );
}

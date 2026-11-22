'use client';
import { useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';

const REASONS = ['Error de captura', 'El cliente canceló', 'Producto no disponible', 'Pedido duplicado', 'Otro'] as const;

type Props = {
  orderId: string;
  code: string; // los 4 caracteres que aparecen en el ticket
  total: number;
  onClose: () => void;
  onDone: () => void;
};

/** Cancela con motivo obligatorio. El pedido no se borra: queda con estado "cancelado". */
export default function CancelOrderModal({ orderId, code, total, onClose, onDone }: Props) {
  const [reason, setReason] = useState<string>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('fn_cancel_order', {
      p_order_id: orderId,
      p_reason: [reason, note.trim()].filter(Boolean).join(' · '),
    });
    setBusy(false);
    if (error) return setError(error.message);
    onDone();
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 desk:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Cancelar pedido ${code}`}
    >
      <div className="w-full rounded-t-2xl bg-[var(--paper)] p-5 desk:max-w-md desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">
          Cancelar pedido #{code} · {money(total)}
        </h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          El pedido no se borra: queda como cancelado para auditoría. Regresa el inventario y deja de sumar en caja y reportes.
          Si fue a crédito, baja el saldo del cliente.
        </p>

        <p className="mt-4 text-sm font-medium">Motivo</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={reason === r}
              className="btn btn-pay min-h-[40px] px-3 text-sm"
              onClick={() => setReason(r)}
            >
              {r}
            </button>
          ))}
        </div>
        <input className="field mt-3" placeholder="Nota (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />

        {error && (
          <p className="mt-3 text-sm" role="alert" style={{ color: '#B42318' }}>
            {error}
          </p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn" onClick={onClose}>
            Volver
          </button>
          <button className="btn btn-cta" disabled={busy || reason === ''} onClick={confirm}>
            {busy ? 'Cancelando…' : 'Cancelar pedido'}
          </button>
        </div>
      </div>
    </div>
  );
}

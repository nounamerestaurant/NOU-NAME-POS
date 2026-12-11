'use client';
import { useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { isPlatformChannel } from '@/lib/channels';
import CustomerPicker from '@/components/pos/CustomerPicker';

export type CollectOrder = {
  id: string;
  code: string;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  channelName: string;
  channelCode: string;
  commissionPct: number;
  customerName: string | null;
  customerPhone: string | null;
  customerId: string | null;
};

type Method = 'efectivo' | 'transferencia' | 'tarjeta' | 'credito';
const PAY: [Method, string][] = [
  ['efectivo', 'Efectivo'],
  ['transferencia', 'Transfer.'],
  ['tarjeta', 'Tarjeta'],
  ['credito', 'Crédito'],
];
const RED = '#B42318';

/** Cobro al final: método de pago, descuento, crédito o pago anticipado de la app. Aquí se genera el ticket. */
export default function CollectOrderModal({ order, onClose, onDone }: { order: CollectOrder; onClose: () => void; onDone: (orderId: string) => void }) {
  const isPlatform = isPlatformChannel({ code: order.channelCode });
  const [discount, setDiscount] = useState(order.discount > 0 ? String(order.discount) : '');
  const [method, setMethod] = useState<Method>('efectivo');
  const [platformCash, setPlatformCash] = useState(false); // plataforma: false = pago anticipado / a espera de pago
  const [received, setReceived] = useState('');
  const [account, setAccount] = useState<{ id: string; name: string; balance: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const disc = Math.max(0, parseFloat(discount) || 0);
  const total = Math.max(0, Math.round((order.subtotal - disc + order.deliveryFee) * 100) / 100);
  const commission = (total * order.commissionPct) / 100;
  const got = parseFloat(received) || 0;

  const finalMethod: 'efectivo' | 'transferencia' | 'tarjeta' | 'credito' | 'plataforma' = isPlatform ? (platformCash ? 'efectivo' : 'plataforma') : method;
  const discountOk = disc <= order.subtotal;
  const valid =
    total > 0 &&
    discountOk &&
    (finalMethod !== 'credito' || !!account) &&
    (finalMethod !== 'efectivo' || isPlatform || got === 0 || got >= total);

  async function collect() {
    setBusy(true);
    setErr(null);
    const cash = finalMethod === 'efectivo' ? (got > 0 ? got : total) : null;
    const { error } = await supabase.rpc('fn_collect_order', {
      p: {
        order_id: order.id,
        discount: disc,
        customer_id: finalMethod === 'credito' ? account?.id : null,
        customer_name: account?.name ?? null,
        customer_phone: null,
        payments: [{ id: crypto.randomUUID(), method: finalMethod, amount: total, cash_received: cash }],
      },
    });
    setBusy(false);
    if (error) return setErr(error.message);
    onDone(order.id);
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Cobrar pedido">
      <div className="flex max-h-[96vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-md desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-y-auto p-5">
          <h2 className="text-xl font-bold">
            Cobrar #{order.code} · {order.channelName}
          </h2>
          {order.customerName && <p className="text-sm text-[var(--muted)]">{order.customerName}</p>}

          <div className="mt-3 grid gap-1 text-sm">
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">Subtotal</span>
              <span>{money(order.subtotal)}</span>
            </div>
            {order.deliveryFee > 0 && (
              <div className="flex justify-between">
                <span className="text-[var(--muted)]">Envío a domicilio</span>
                <span>{money(order.deliveryFee)}</span>
              </div>
            )}
            <label className="mt-1 flex items-center justify-between gap-2">
              Descuento
              <input className="field w-28 text-right" inputMode="decimal" placeholder="$0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </label>
            {!discountOk && (
              <p role="alert" className="text-xs" style={{ color: RED }}>
                El descuento no puede ser mayor al subtotal.
              </p>
            )}
          </div>

          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-[var(--muted)]">Total</span>
            <span className="text-4xl font-bold">{money(total)}</span>
          </div>
          {isPlatform && order.commissionPct > 0 && (
            <p className="text-right text-sm text-[var(--muted)]">
              Comisión {order.commissionPct}%: {money(commission)} · Neto {money(total - commission)}
            </p>
          )}

          <div className="mt-4">
            {isPlatform ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={platformCash} className="btn btn-pay px-2 text-sm" style={{ minHeight: 48 }} onClick={() => setPlatformCash(true)}>
                    Efectivo
                  </button>
                  <button type="button" aria-pressed={!platformCash} className="btn btn-pay px-2 text-sm" style={{ minHeight: 48 }} onClick={() => setPlatformCash(false)}>
                    Pago anticipado de la app
                  </button>
                </div>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {platformCash
                    ? 'Te pagaron en el momento: entra a caja. La comisión queda como cargo de la plataforma.'
                    : `El cliente ya pagó en la app. Se suma a lo que ${order.channelName} te debe hasta que registres su depósito.`}
                </p>
                {platformCash && (
                  <div className="mt-2 grid gap-1">
                    <label className="text-sm text-[var(--muted)]" htmlFor="collect-platform-cash">
                      Lo que me entregó {order.channelName} (efectivo)
                    </label>
                    <input
                      id="collect-platform-cash"
                      className="field text-right"
                      inputMode="decimal"
                      placeholder={`${total.toFixed(2)} · vacío = el total`}
                      value={received}
                      onChange={(e) => setReceived(e.target.value)}
                    />
                    <p className="text-xs text-[var(--muted)]">
                      Neto que te corresponde {money(total - commission)} · Sobrante {money(Math.round(((got > 0 ? got : total) - (total - commission)) * 100) / 100)}: se resta a lo que {order.channelName} te debe.
                      {order.commissionPct === 0 && ' Captura la comisión de esta plataforma en Plataformas para que el neto sea correcto.'}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="grid grid-cols-4 gap-1">
                {PAY.map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={method === id} className="btn btn-pay px-1 text-xs" style={{ minHeight: 48 }} onClick={() => setMethod(id)}>
                    {label}
                  </button>
                ))}
              </div>
            )}

            {!isPlatform && method === 'efectivo' && (
              <div className="mt-2 flex items-center gap-2">
                <input className="field text-right" inputMode="decimal" placeholder="Recibido (opcional)" aria-label="Efectivo recibido" value={received} onChange={(e) => setReceived(e.target.value)} />
                {got > 0 && (
                  <span className="shrink-0 whitespace-nowrap text-sm font-semibold" style={{ color: got >= total ? 'inherit' : RED }}>
                    {got >= total ? `Cambio ${money(got - total)}` : `Faltan ${money(total - got)}`}
                  </span>
                )}
              </div>
            )}

            {!isPlatform && method === 'credito' && (
              <div className="mt-2 rounded-[10px] border p-3" style={{ borderColor: account ? 'var(--line)' : RED }}>
                {account ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{account.name}</p>
                      <p className="text-xs text-[var(--muted)]">
                        Debe {money(account.balance)} · esta venta suma {money(total)}
                      </p>
                    </div>
                    <button className="btn px-3 text-sm" style={{ minHeight: 40 }} onClick={() => setPicking(true)}>
                      Cambiar
                    </button>
                  </div>
                ) : (
                  <button className="btn w-full" onClick={() => setPicking(true)}>
                    Elegir o crear cliente (obligatorio)
                  </button>
                )}
              </div>
            )}
          </div>

          {err && (
            <p role="alert" className="mt-3 text-sm" style={{ color: RED }}>
              {err}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t p-4" style={{ borderColor: 'var(--line)' }}>
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-cta text-lg" disabled={busy || !valid} onClick={collect}>
            {busy ? 'Cobrando…' : `Cobrar ${money(total)}`}
          </button>
        </div>
      </div>

      {picking && (
        <CustomerPicker
          onClose={() => setPicking(false)}
          onPick={(c) => {
            setAccount({ id: c.id, name: c.name, balance: c.balance });
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

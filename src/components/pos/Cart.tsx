'use client';
import { useState } from 'react';
import type { Catalog, CartItem, PayMethod } from '@/types/pos';
import CustomerPicker from './CustomerPicker';
import { useCart } from '@/stores/cart';
import { cartTotals, comboExtras, money, productExtras, unitPrice } from '@/lib/pricing';
import { isPlatformChannel } from '@/lib/channels';

const PAY: [PayMethod, string][] = [
  ['efectivo', 'Efectivo'],
  ['transferencia', 'Transfer.'],
  ['tarjeta', 'Tarjeta'],
  ['credito', 'Crédito'],
];

function extrasText(e: { salsas: number; dips: number }) {
  const parts = [e.salsas > 0 && `${e.salsas} salsa`, e.dips > 0 && `${e.dips} dip`].filter(Boolean);
  return parts.length ? `Extras: ${parts.join(' y ')}` : null;
}

function LineDetails({ it }: { it: CartItem }) {
  const muted = 'text-sm text-[var(--muted)]';
  if (it.kind === 'custom') return <p className={muted}>Producto libre</p>;

  if (it.kind === 'combo') {
    const extra = extrasText(comboExtras(it.parts));
    return (
      <>
        {it.parts.map((p) => (
          <p key={p.slot.id} className={muted}>
            {p.productName} {p.variant.name}
            {p.salsas.length > 0 && ` · Salsas: ${p.salsas.map((m) => m.name).join(', ')}`}
            {p.dips.length > 0 && ` · Dips: ${p.dips.map((m) => m.name).join(', ')}`}
          </p>
        ))}
        {extra && <p className={muted}>{extra}</p>}
      </>
    );
  }

  const extra = extrasText(productExtras(it.variant, it.salsas, it.dips));
  return (
    <>
      {it.salsas.length > 0 && <p className={muted}>Salsas: {it.salsas.map((m) => m.name).join(', ')}</p>}
      {it.dips.length > 0 && <p className={muted}>Dips: {it.dips.map((m) => m.name).join(', ')}</p>}
      {extra && <p className={muted}>{extra}</p>}
    </>
  );
}

export default function Cart({
  catalog,
  onCheckout,
  busy,
  onClose,
}: {
  catalog: Catalog;
  onCheckout: (method: PayMethod | null, cashReceived?: number) => void; // null = comandar (cobro al entregar)
  busy: boolean;
  onClose?: () => void; // solo en móvil (hoja inferior)
}) {
  const s = useCart();
  const [picking, setPicking] = useState(false);
  const channel = catalog.channels.find((c) => c.id === s.channelId) ?? catalog.channels[0];
  const isPlatform = isPlatformChannel(channel);
  const fee = s.ownDelivery && !isPlatform ? s.deliveryFee : 0;
  // Con venta rápida apagada se comanda sin pago ni descuento: eso se elige al cobrar, ya entregado el pedido
  const comanda = !s.quickSale;
  const t = cartTotals(s.items, channel.id, catalog.extras, comanda ? 0 : s.discount, fee);
  const commission = (t.total * channel.commission_pct) / 100;

  const showCustomer = isPlatform || s.ownDelivery || channel.code === 'whatsapp';

  // Plataformas (Rappi, Uber, DiDi): o te pagan en efectivo en el momento, o queda a espera de su depósito
  const method: PayMethod = isPlatform
    ? s.platformCash
      ? 'efectivo'
      : 'plataforma'
    : s.payMethod === 'plataforma'
      ? 'efectivo'
      : s.payMethod;
  const received = parseFloat(s.cashReceived) || 0;
  // A crédito es obligatorio elegir (o crear) un cliente
  const canPay =
    comanda ||
    (method !== 'efectivo' || isPlatform || received === 0 || received >= t.total) && (method !== 'credito' || !!s.account);

  function pickChannel(c: { id: string; code: string }) {
    s.setChannel(c.id);
    // Las plataformas ponen su propio repartidor: no aplica envío propio
    if (isPlatformChannel(c)) s.setOwnDelivery(false);
  }

  return (
    <div className="flex h-full flex-col bg-[var(--panel)]">
      <div className="flex items-center justify-between border-b p-4" style={{ borderColor: 'var(--line)' }}>
        <h2 className="text-lg font-bold">Pedido</h2>
        {onClose && (
          <button className="btn" onClick={onClose}>
            Seguir agregando
          </button>
        )}
      </div>

      {/* Canal de venta */}
      <div className="grid grid-cols-3 gap-2 p-3">
        {catalog.channels.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={c.id === channel.id}
            onClick={() => pickChannel(c)}
            className="btn btn-channel min-h-[44px] px-2 text-sm"
          >
            {c.name}
          </button>
        ))}
      </div>

      {/* Líneas */}
      <div className="flex-1 overflow-y-auto px-3">
        {s.items.length === 0 && (
          <p className="py-10 text-center text-sm text-[var(--muted)]">Toca un producto para empezar el pedido.</p>
        )}
        <ul className="divide-y" style={{ borderColor: 'var(--line)' }}>
          {s.items.map((it) => {
            const unit = unitPrice(it, channel.id, catalog.extras);
            const name =
              it.kind === 'product' ? it.productName : it.kind === 'combo' ? it.combo.name : it.name;
            return (
              <li key={it.key} className="py-3">
                <div className="flex justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {name}
                      {it.kind === 'product' && (
                        <span className="font-normal text-[var(--muted)]"> {it.variant.name}</span>
                      )}
                    </p>
                    <LineDetails it={it} />
                    {it.notes && <p className="text-sm italic text-[var(--muted)]">{it.notes}</p>}
                  </div>
                  <p className="shrink-0 font-semibold">{money(unit * it.qty)}</p>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <button className="btn min-h-[40px] w-10 px-0" onClick={() => s.setQty(it.key, it.qty - 1)} aria-label="Menos">
                    −
                  </button>
                  <span className="w-6 text-center">{it.qty}</span>
                  <button className="btn min-h-[40px] w-10 px-0" onClick={() => s.setQty(it.key, it.qty + 1)} aria-label="Más">
                    +
                  </button>
                  <button className="ml-auto text-sm underline" onClick={() => s.remove(it.key)}>
                    Quitar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        {s.items.length > 0 && (
          <div className="mt-3 grid gap-2 pb-3">
            {/* Envío a domicilio: monto capturado a mano (repartidor externo, pago por km). No aplica a Rappi / Uber */}
            {!isPlatform && (
              <label className="flex min-h-[44px] items-center gap-3 rounded-[10px] border px-3" style={{ borderColor: 'var(--line)' }}>
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={s.ownDelivery}
                  onChange={(e) => s.setOwnDelivery(e.target.checked)}
                />
                <span className="font-medium">Envío a domicilio</span>
              </label>
            )}

            {showCustomer && (
              <>
                {isPlatform && (
                  <input
                    className="field"
                    placeholder={`# de pedido en ${channel.name}`}
                    value={s.customer.externalRef}
                    onChange={(e) => s.setCustomer({ externalRef: e.target.value })}
                  />
                )}
                <input className="field" placeholder="Nombre del cliente" value={s.customer.name} onChange={(e) => s.setCustomer({ name: e.target.value })} />
                {!isPlatform && (
                  <input className="field" inputMode="tel" placeholder="Teléfono" value={s.customer.phone} onChange={(e) => s.setCustomer({ phone: e.target.value })} />
                )}
              </>
            )}

            {s.ownDelivery && !isPlatform && (
              <>
                <input className="field" placeholder="Dirección de entrega" value={s.customer.address} onChange={(e) => s.setCustomer({ address: e.target.value })} />
                <label className="flex items-center justify-between gap-2 text-sm">
                  Costo del envío (monto)
                  <input
                    className="field w-28 text-right"
                    inputMode="decimal"
                    placeholder="$0"
                    value={s.deliveryFee || ''}
                    onChange={(e) => s.setDeliveryFee(parseFloat(e.target.value))}
                  />
                </label>
              </>
            )}
          </div>
        )}
      </div>

      {/* Totales */}
      <div className="border-t p-4" style={{ borderColor: 'var(--line)' }}>
        {!comanda && (
          <label className="flex items-center justify-between gap-2 text-sm">
            Descuento
            <input
              className="field w-28 text-right"
              inputMode="decimal"
              value={s.discount || ''}
              placeholder="$0"
              onChange={(e) => s.setDiscount(parseFloat(e.target.value))}
            />
          </label>
        )}
        {fee > 0 && (
          <div className="mt-2 flex justify-between text-sm text-[var(--muted)]">
            <span>Envío a domicilio</span>
            <span>{money(fee)}</span>
          </div>
        )}
        <div className="mt-3 flex items-baseline justify-between">
          <span className="text-[var(--muted)]">Total</span>
          <span className="text-3xl font-bold">{money(t.total)}</span>
        </div>
        {isPlatform && channel.commission_pct > 0 && (
          <p className="text-right text-sm text-[var(--muted)]">
            Comisión {channel.commission_pct}%: {money(commission)} · Neto {money(t.total - commission)}
          </p>
        )}
        {comanda && (
          <p className="mt-3 rounded-[10px] px-3 py-2 text-sm" style={{ background: 'rgba(0,0,0,0.05)' }}>
            El método de pago, el descuento y el pago anticipado de la app se eligen al <strong>cobrar</strong>, cuando entregues el pedido (Pedidos en curso).
          </p>
        )}
        {/* Método de pago */}
        {!comanda && (
        <>
        <div className="mt-3">
          {isPlatform ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={s.platformCash}
                  className="btn btn-pay min-h-[44px] px-2 text-sm"
                  onClick={() => s.setPlatformCash(true)}
                >
                  Efectivo
                </button>
                <button
                  type="button"
                  aria-pressed={!s.platformCash}
                  className="btn btn-pay min-h-[44px] px-2 text-sm"
                  onClick={() => s.setPlatformCash(false)}
                >
                  A espera de pago
                </button>
              </div>
              <p className="mt-1 text-xs text-[var(--muted)]">
                {s.platformCash
                  ? 'Te pagaron en el momento: entra a caja. La comisión queda como cargo de la plataforma.'
                  : `Se suma a lo que ${channel.name} te debe hasta que registres su depósito.`}
              </p>
            </>
          ) : (
            <div className="grid grid-cols-4 gap-1">
              {PAY.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={method === id}
                  className="btn btn-pay min-h-[40px] px-1 text-xs"
                  onClick={() => s.setPayMethod(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {method === 'efectivo' && isPlatform && (
            <div className="mt-2 grid gap-1">
              <label className="text-sm text-[var(--muted)]" htmlFor="platform-cash">
                Lo que me entregó {channel.name} (efectivo)
              </label>
              <input
                id="platform-cash"
                className="field text-right"
                inputMode="decimal"
                placeholder={`${t.total.toFixed(2)} · vacío = el total`}
                value={s.cashReceived}
                onChange={(e) => s.setCashReceived(e.target.value)}
              />
              {(() => {
                const got = received > 0 ? received : t.total;
                const net = t.total - commission;
                const extra = Math.round((got - net) * 100) / 100;
                return (
                  <p className="text-xs text-[var(--muted)]">
                    Neto que te corresponde {money(net)} · Sobrante {money(extra)}: se resta a lo que {channel.name} te debe, como depósito anticipado.
                    {channel.commission_pct === 0 && ' Captura la comisión de esta plataforma en Plataformas para que el neto sea correcto.'}
                  </p>
                );
              })()}
            </div>
          )}
          {method === 'efectivo' && !isPlatform && (
            <div className="mt-2 flex items-center gap-2">
              <input
                className="field text-right"
                inputMode="decimal"
                placeholder="Recibido (opcional)"
                aria-label="Efectivo recibido"
                value={s.cashReceived}
                onChange={(e) => s.setCashReceived(e.target.value)}
              />
              {received > 0 && (
                <span className="shrink-0 whitespace-nowrap text-sm font-semibold" style={{ color: received >= t.total ? 'inherit' : '#B42318' }}>
                  {received >= t.total ? `Cambio ${money(received - t.total)}` : `Faltan ${money(t.total - received)}`}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Cliente obligatorio para vender a crédito */}
        {method === 'credito' && (
          <div
            className="mt-2 rounded-[10px] border p-3"
            style={{ borderColor: s.account ? 'var(--line)' : '#B42318' }}
          >
            {s.account ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{s.account.name}</p>
                  <p className="text-xs text-[var(--muted)]">
                    Debe {money(s.account.balance)} · esta venta suma {money(t.total)}
                  </p>
                </div>
                <button className="btn min-h-[40px] px-3 text-sm" onClick={() => setPicking(true)}>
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
        </>
        )}
        {picking && (
          <CustomerPicker
            onClose={() => setPicking(false)}
            onPick={(c) => {
              s.setAccount({ id: c.id, name: c.name, balance: c.balance });
              s.setCustomer({
                name: c.name,
                phone: c.phone ?? '',
                ...(s.ownDelivery && c.address ? { address: c.address } : {}),
              });
              setPicking(false);
            }}
          />
        )}

        {/* Interruptor de venta rápida */}
        <button
          type="button"
          role="switch"
          aria-checked={s.quickSale}
          onClick={() => s.setQuickSale(!s.quickSale)}
          className="mt-3 flex w-full items-center justify-between gap-3 rounded-[10px] border px-3 py-2 text-left"
          style={{ borderColor: 'var(--line)' }}
        >
          <span>
            <span className="block text-sm font-semibold">Venta rápida</span>
            <span className="block text-xs text-[var(--muted)]">
              {s.quickSale ? 'Cobra, marca entregado y abre el ticket' : 'Manda el pedido a cocina; se cobra al entregar'}
            </span>
          </span>
          <span
            aria-hidden
            className="relative h-6 w-11 shrink-0 rounded-full"
            style={{ background: s.quickSale ? 'var(--brand-red)' : 'var(--line)' }}
          >
            <span
              className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all"
              style={{ left: s.quickSale ? 22 : 2 }}
            />
          </span>
        </button>

        <button
          className="btn btn-cta mt-3 w-full text-lg"
          disabled={busy || s.items.length === 0 || !canPay}
          onClick={() => onCheckout(comanda ? null : method, !comanda && method === 'efectivo' && received > 0 ? received : undefined)}
        >
          {busy
            ? 'Guardando…'
            : comanda
              ? 'Comandar pedido'
              : method === 'credito' && !s.account
                ? 'Elige un cliente para continuar'
                : method === 'credito'
                  ? 'Registrar a crédito y generar ticket'
                  : method === 'plataforma'
                    ? 'Registrar a espera de pago y generar ticket'
                    : 'Cobrar y generar ticket'}
        </button>
      </div>
    </div>
  );
}

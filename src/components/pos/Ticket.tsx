import type { OrderLine, OrderPayload } from '@/types/pos';
import { money } from '@/lib/pricing';
import { isPlatformName } from '@/lib/channels';

const methodLabel: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  plataforma: 'Pago pendiente de plataforma',
  credito: 'Crédito',
};

const row = { display: 'flex', justifyContent: 'space-between', gap: 6 } as const;

function Mods({ line }: { line: OrderLine }) {
  const salsas = line.modifiers.filter((m) => m.group_name === 'Salsa').map((m) => m.modifier_name);
  const dips = line.modifiers.filter((m) => m.group_name === 'Dip').map((m) => m.modifier_name);
  return (
    <>
      {salsas.length > 0 && <div>&nbsp;&nbsp;Salsas: {salsas.join(', ')}</div>}
      {dips.length > 0 && <div>&nbsp;&nbsp;Dips: {dips.join(', ')}</div>}
    </>
  );
}

/** Oculto en pantalla; solo se ve al imprimir (ver globals.css). */
export default function Ticket({ order, paper }: { order: OrderPayload | null; paper: '58' | '80' }) {
  if (!order) return null;
  const pay = order.payments[0];
  const change = pay?.cash_received != null ? pay.cash_received - order.total : 0;
  const topLevel = order.items.filter((i) => !i.parent_item_id);

  return (
    <div id="ticket" className={`paper-${paper}`}>
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '1.3em' }}>Nou Name</div>
      <div style={{ textAlign: 'center' }}>Alitas y boneless</div>
      <hr />
      <div>Pedido #{order.folio_local}</div>
      <div>{new Date(order.created_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</div>
      <div>Canal: {order.channel_name}</div>
      {order.external_ref && <div>Ref: {order.external_ref}</div>}
      {order.customer_name && <div>Cliente: {order.customer_name}</div>}
      {order.customer_phone && <div>Tel: {order.customer_phone}</div>}
      {order.own_delivery && <div style={{ fontWeight: 700 }}>ENVÍO A DOMICILIO</div>}
      {order.delivery_address && <div>Entrega: {order.delivery_address}</div>}
      <hr />

      {topLevel.map((it) => {
        const children = order.items.filter((c) => c.parent_item_id === it.id);
        return (
          <div key={it.id} style={{ marginBottom: '0.6em' }}>
            <div style={row}>
              <span>
                {it.quantity} x {it.product_name} {it.variant_name ?? ''}
              </span>
              <span>{money(it.line_total)}</span>
            </div>
            <Mods line={it} />
            {children.map((c) => (
              <div key={c.id} style={{ marginTop: 2 }}>
                <div>
                  &nbsp;&nbsp;• {c.quantity / it.quantity > 1 ? `${c.quantity / it.quantity} x ` : ''}
                  {c.product_name} {c.variant_name}
                </div>
                <div style={{ paddingLeft: '1.2em' }}>
                  <Mods line={c} />
                </div>
              </div>
            ))}
            {it.notes && <div>&nbsp;&nbsp;Nota: {it.notes}</div>}
          </div>
        );
      })}

      <hr />
      <div style={row}>
        <span>Subtotal</span>
        <span>{money(order.subtotal)}</span>
      </div>
      {order.discount > 0 && (
        <div style={row}>
          <span>Descuento</span>
          <span>-{money(order.discount)}</span>
        </div>
      )}
      {order.delivery_fee > 0 && (
        <div style={row}>
          <span>Envío a domicilio</span>
          <span>{money(order.delivery_fee)}</span>
        </div>
      )}
      <div style={{ ...row, fontWeight: 700, fontSize: '1.2em' }}>
        <span>TOTAL</span>
        <span>{money(order.total)}</span>
      </div>
      {pay && (
        <div style={pay.method === 'credito' ? { fontWeight: 700 } : undefined}>
          {pay.method === 'credito' ? 'VENTA A CRÉDITO (pendiente de pago)' : `Pago: ${methodLabel[pay.method]}`}
        </div>
      )}
      {pay?.cash_received != null && !(isPlatformName(order.channel_name) && pay.method === 'efectivo') && (
        <>
          <div>Recibido: {money(pay.cash_received)}</div>
          <div>Cambio: {money(Math.max(0, change))}</div>
        </>
      )}
      <hr />
      <div style={{ textAlign: 'center' }}>¡Gracias por tu pedido!</div>
    </div>
  );
}

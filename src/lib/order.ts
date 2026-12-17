import type { CartItem, Channel, Extras, Modifier, OrderLine, OrderPayload, PayMethod } from '@/types/pos';
import type { Customer } from '@/stores/cart';
import { cartTotals, unitPrice } from '@/lib/pricing';

type Args = {
  items: CartItem[];
  channel: Channel;
  extras: Extras;
  customer: Customer;
  discount: number;
  ownDelivery: boolean;
  deliveryFee: number;
  method: PayMethod | null; // null = comanda: se manda a cocina sin pago, se cobra al entregar
  cashReceived?: number;
  status: 'nuevo' | 'en_preparacion' | 'entregado';
  customerId?: string | null;
  createdAt?: string; // fecha y hora de la venta (para pedidos importados de otro día)
};

// Las primeras N salsas/dips son gratis; el resto lleva el precio de extra.
function mods(list: Modifier[], group: 'Salsa' | 'Dip', included: number, extraPrice: number): OrderLine['modifiers'] {
  return list.map((m, i) => ({
    id: crypto.randomUUID(),
    modifier_id: m.id,
    group_name: group,
    modifier_name: m.name,
    price_delta: i >= included ? extraPrice : 0,
  }));
}

export function buildOrder(a: Args): OrderPayload {
  const id = crypto.randomUUID();
  const fee = a.ownDelivery ? a.deliveryFee : 0;
  const totals = cartTotals(a.items, a.channel.id, a.extras, a.discount, fee);
  const lines: OrderLine[] = [];

  for (const it of a.items) {
    const unit = unitPrice(it, a.channel.id, a.extras);
    const lineId = crypto.randomUUID();
    const notes = it.notes?.trim() || null;

    if (it.kind === 'product') {
      lines.push({
        id: lineId,
        parent_item_id: null,
        variant_id: it.variant.id,
        combo_id: null,
        product_name: it.productName,
        variant_name: it.variant.name,
        unit_price: unit,
        quantity: it.qty,
        line_total: unit * it.qty,
        notes,
        modifiers: [
          ...mods(it.salsas, 'Salsa', it.variant.included_salsas, a.extras.salsa),
          ...mods(it.dips, 'Dip', it.variant.included_dips, a.extras.dip),
        ],
      });
    } else if (it.kind === 'combo') {
      // Renglón padre con el precio cerrado...
      lines.push({
        id: lineId,
        parent_item_id: null,
        variant_id: null,
        combo_id: it.combo.id,
        product_name: it.combo.name,
        variant_name: null,
        unit_price: unit,
        quantity: it.qty,
        line_total: unit * it.qty,
        notes,
        modifiers: [],
      });
      // ...y un hijo por cada parte a $0: así se descuenta el inventario de cada receta.
      for (const p of it.parts) {
        lines.push({
          id: crypto.randomUUID(),
          parent_item_id: lineId,
          variant_id: p.variant.id,
          combo_id: null,
          product_name: p.productName,
          variant_name: p.variant.name,
          unit_price: 0,
          quantity: it.qty * p.slot.quantity,
          line_total: 0,
          notes: null,
          modifiers: [
            ...mods(p.salsas, 'Salsa', p.slot.included_salsas, a.extras.salsa),
            ...mods(p.dips, 'Dip', p.slot.included_dips, a.extras.dip),
          ],
        });
      }
    } else {
      // Producto libre: sin variante, sin receta, no mueve inventario
      lines.push({
        id: lineId,
        parent_item_id: null,
        variant_id: null,
        combo_id: null,
        product_name: it.name,
        variant_name: null,
        unit_price: unit,
        quantity: it.qty,
        line_total: unit * it.qty,
        notes,
        modifiers: [],
      });
    }
  }

  return {
    id,
    folio_local: id.slice(0, 4).toUpperCase(),
    channel_id: a.channel.id,
    channel_name: a.channel.name,
    external_ref: a.customer.externalRef.trim() || null,
    customer_name: a.customer.name.trim() || null,
    customer_phone: a.customer.phone.trim() || null,
    delivery_address: a.ownDelivery ? a.customer.address.trim() || null : null,
    subtotal: totals.subtotal,
    discount: a.discount,
    delivery_fee: fee,
    own_delivery: a.ownDelivery,
    status: a.status,
    customer_id: a.customerId ?? null,
    total: totals.total,
    notes: null,
    created_at: a.createdAt ?? new Date().toISOString(),
    items: lines,
    payments: a.method
      ? [
          {
            id: crypto.randomUUID(),
            method: a.method,
            amount: totals.total,
            cash_received: a.method === 'efectivo' ? a.cashReceived ?? totals.total : null,
          },
        ]
      : [],
  };
}

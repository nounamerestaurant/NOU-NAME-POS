import { supabase } from '@/lib/supabase/client';
import type { OrderPayload } from '@/types/pos';

/**
 * Reconstruye el pedido tal como lo imprime el ticket, a partir de lo guardado
 * en Supabase. Sirve para reimprimir cualquier pedido, no solo el último.
 * Requiere internet.
 */
export async function fetchOrderForTicket(id: string): Promise<OrderPayload> {
  const { data, error } = await supabase
    .from('orders')
    .select(
      'id,channel_id,external_ref,customer_name,customer_phone,delivery_address,' +
        'subtotal,discount,delivery_fee,total,notes,status,created_at,sales_channels(name),' +
        'payments(id,method,amount,cash_received),' +
        'order_items(id,parent_item_id,variant_id,combo_id,product_name,variant_name,unit_price,quantity,line_total,notes,' +
        'order_item_modifiers(id,modifier_id,group_name,modifier_name,price_delta))'
    )
    .eq('id', id)
    .single();
  if (error || !data) throw new Error(error?.message ?? 'No se encontró el pedido');

  const o = data as any;
  const deliveryFee = Number(o.delivery_fee);
  return {
    id: o.id,
    folio_local: String(o.id).slice(0, 4).toUpperCase(), // mismo código corto que se imprimió al cobrar
    channel_id: o.channel_id,
    channel_name: o.sales_channels?.name ?? '',
    external_ref: o.external_ref,
    customer_name: o.customer_name,
    customer_phone: o.customer_phone,
    delivery_address: o.delivery_address,
    subtotal: Number(o.subtotal),
    discount: Number(o.discount),
    delivery_fee: deliveryFee,
    own_delivery: deliveryFee > 0,
    status: o.status,
    customer_id: null,
    total: Number(o.total),
    notes: o.notes,
    created_at: o.created_at,
    items: (o.order_items ?? []).map((i: any) => ({
      id: i.id,
      parent_item_id: i.parent_item_id,
      variant_id: i.variant_id,
      combo_id: i.combo_id,
      product_name: i.product_name,
      variant_name: i.variant_name,
      unit_price: Number(i.unit_price),
      quantity: i.quantity,
      line_total: Number(i.line_total),
      notes: i.notes,
      modifiers: (i.order_item_modifiers ?? []).map((m: any) => ({
        id: m.id,
        modifier_id: m.modifier_id,
        group_name: m.group_name,
        modifier_name: m.modifier_name,
        price_delta: Number(m.price_delta),
      })),
    })),
    payments: (o.payments ?? []).map((p: any) => ({
      id: p.id,
      method: p.method,
      amount: Number(p.amount),
      cash_received: p.cash_received == null ? null : Number(p.cash_received),
    })),
  };
}

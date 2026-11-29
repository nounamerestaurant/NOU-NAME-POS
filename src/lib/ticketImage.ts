import type { OrderLine, OrderPayload } from '@/types/pos';
import { money } from '@/lib/pricing';
import { isPlatformName } from '@/lib/channels';

/**
 * Dibuja el ticket en un canvas (sin librerías) para verlo en pantalla y mandarlo
 * como imagen por WhatsApp. Mismo contenido que components/pos/Ticket.tsx.
 */

const METHOD: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  plataforma: 'Pago pendiente de plataforma',
  credito: 'Crédito',
};
const FONT = '"Courier New", Courier, monospace';

function paint(ctx: CanvasRenderingContext2D, order: OrderPayload, W: number, base: number, draw: boolean): number {
  const PAD = 18;
  const inner = W - PAD * 2;
  let y = PAD;

  const setFont = (size: number, bold = false) => {
    ctx.font = `${bold ? '700 ' : ''}${size}px ${FONT}`;
  };
  const lh = (size: number) => Math.round(size * 1.4);

  const wrap = (t: string, width: number): string[] => {
    const out: string[] = [];
    for (const para of String(t).split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        const test = line ? line + ' ' + word : word;
        if (ctx.measureText(test).width <= width || !line) {
          line = test;
          // palabra más larga que el renglón: se parte
          while (ctx.measureText(line).width > width && line.length > 1) {
            let cut = line.length - 1;
            while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > width) cut--;
            out.push(line.slice(0, cut));
            line = line.slice(cut);
          }
        } else {
          out.push(line);
          line = word;
        }
      }
      out.push(line);
    }
    return out;
  };

  const text = (t: string, o: { size?: number; bold?: boolean; align?: 'left' | 'center'; indent?: number } = {}) => {
    const { size = base, bold = false, align = 'left', indent = 0 } = o;
    setFont(size, bold);
    for (const line of wrap(t, inner - indent)) {
      if (draw) {
        ctx.textAlign = align;
        ctx.fillText(line, align === 'center' ? W / 2 : PAD + indent, y + size);
      }
      y += lh(size);
    }
  };

  const row = (left: string, right: string, o: { size?: number; bold?: boolean; indent?: number } = {}) => {
    const { size = base, bold = false, indent = 0 } = o;
    setFont(size, bold);
    const rw = ctx.measureText(right).width;
    const lines = wrap(left, inner - indent - rw - 12);
    lines.forEach((line, i) => {
      if (draw) {
        ctx.textAlign = 'left';
        ctx.fillText(line, PAD + indent, y + size);
        if (i === 0) {
          ctx.textAlign = 'right';
          ctx.fillText(right, W - PAD, y + size);
        }
      }
      y += lh(size);
    });
  };

  const rule = () => {
    y += 4;
    if (draw) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#000';
      ctx.beginPath();
      ctx.moveTo(PAD, y);
      ctx.lineTo(W - PAD, y);
      ctx.stroke();
      ctx.restore();
    }
    y += 10;
  };

  const mods = (line: OrderLine, indent: number) => {
    const salsas = line.modifiers.filter((m) => m.group_name === 'Salsa').map((m) => m.modifier_name);
    const dips = line.modifiers.filter((m) => m.group_name === 'Dip').map((m) => m.modifier_name);
    if (salsas.length) text(`Salsas: ${salsas.join(', ')}`, { indent });
    if (dips.length) text(`Dips: ${dips.join(', ')}`, { indent });
  };

  const pay = order.payments[0];
  const platformCash = isPlatformName(order.channel_name) && pay?.method === 'efectivo';
  const change = pay?.cash_received != null ? pay.cash_received - order.total : 0;

  text('Nou Name', { size: Math.round(base * 1.45), bold: true, align: 'center' });
  text('Alitas y boneless', { align: 'center' });
  rule();
  text(`Pedido #${order.folio_local}`);
  text(new Date(order.created_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }));
  text(`Canal: ${order.channel_name}`);
  if (order.external_ref) text(`Ref: ${order.external_ref}`);
  if (order.customer_name) text(`Cliente: ${order.customer_name}`);
  if (order.customer_phone) text(`Tel: ${order.customer_phone}`);
  if (order.own_delivery) text('ENVÍO A DOMICILIO', { bold: true });
  if (order.delivery_address) text(`Entrega: ${order.delivery_address}`);
  rule();

  for (const it of order.items.filter((i) => !i.parent_item_id)) {
    row(`${it.quantity} x ${it.product_name} ${it.variant_name ?? ''}`.trim(), money(it.line_total));
    mods(it, 14);
    for (const c of order.items.filter((x) => x.parent_item_id === it.id)) {
      const q = c.quantity / it.quantity;
      text(`• ${q > 1 ? q + ' x ' : ''}${c.product_name} ${c.variant_name ?? ''}`.trim(), { indent: 14 });
      mods(c, 28);
    }
    if (it.notes) text(`Nota: ${it.notes}`, { indent: 14 });
    y += 6;
  }

  rule();
  row('Subtotal', money(order.subtotal));
  if (order.discount > 0) row('Descuento', `-${money(order.discount)}`);
  if (order.delivery_fee > 0) row('Envío a domicilio', money(order.delivery_fee));
  row('TOTAL', money(order.total), { size: Math.round(base * 1.25), bold: true });
  if (pay) {
    text(pay.method === 'credito' ? 'VENTA A CRÉDITO (pendiente de pago)' : `Pago: ${METHOD[pay.method] ?? pay.method}`, {
      bold: pay.method === 'credito',
    });
  }
  if (pay?.cash_received != null && !platformCash) {
    text(`Recibido: ${money(pay.cash_received)}`);
    text(`Cambio: ${money(Math.max(0, change))}`);
  }
  rule();
  text('¡Gracias por tu pedido!', { align: 'center' });
  return y + PAD;
}

export function renderTicketCanvas(order: OrderPayload, paper: '58' | '80'): HTMLCanvasElement {
  const W = paper === '58' ? 384 : 576;
  const base = paper === '58' ? 15 : 19;
  const S = 2; // doble resolución para que se lea nítido en WhatsApp

  const probe = document.createElement('canvas').getContext('2d')!;
  const H = paint(probe, order, W, base, false);

  const canvas = document.createElement('canvas');
  canvas.width = W * S;
  canvas.height = H * S;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(S, S);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  paint(ctx, order, W, base, true);
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}

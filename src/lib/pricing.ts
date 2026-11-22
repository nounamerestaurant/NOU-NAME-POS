import type { CartItem, Combo, ComboPart, Extras, Modifier, Variant } from '@/types/pos';

export const money = (n: number) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(n);

// ---------- Producto normal ----------
export function productExtras(variant: Variant, salsas: Modifier[], dips: Modifier[]) {
  return {
    salsas: Math.max(0, salsas.length - variant.included_salsas),
    dips: Math.max(0, dips.length - variant.included_dips),
  };
}

/** Precio del canal (o base) + salsas/dips extra */
export function productUnit(
  variant: Variant,
  salsas: Modifier[],
  dips: Modifier[],
  channelId: string,
  extras: Extras
) {
  const base = variant.channelPrices[channelId] ?? variant.base_price;
  const e = productExtras(variant, salsas, dips);
  return base + e.salsas * extras.salsa + e.dips * extras.dip;
}

// ---------- Combo ----------
export function partExtras(p: ComboPart) {
  return {
    salsas: Math.max(0, p.salsas.length - p.slot.included_salsas),
    dips: Math.max(0, p.dips.length - p.slot.included_dips),
  };
}

export function comboExtras(parts: ComboPart[]) {
  return parts.reduce(
    (acc, p) => {
      const e = partExtras(p);
      return { salsas: acc.salsas + e.salsas, dips: acc.dips + e.dips };
    },
    { salsas: 0, dips: 0 }
  );
}

/** Precio cerrado del combo + mejoras de tamaño + salsas/dips extra */
export function comboPrice(combo: Combo, channelId: string): number {
  return combo.channelPrices?.[channelId] ?? combo.price;
}

export function comboUnit(combo: Combo, parts: ComboPart[], extras: Extras, channelId = '') {
  const e = comboExtras(parts);
  const upgrades = parts.reduce((s, p) => s + p.priceDelta, 0);
  return comboPrice(combo, channelId) + upgrades + e.salsas * extras.salsa + e.dips * extras.dip;
}

// ---------- Cualquier línea del carrito ----------
export function unitPrice(item: CartItem, channelId: string, extras: Extras): number {
  switch (item.kind) {
    case 'product':
      return productUnit(item.variant, item.salsas, item.dips, channelId, extras);
    case 'combo':
      return comboUnit(item.combo, item.parts, extras, channelId);
    case 'custom':
      return item.price;
  }
}

export function cartTotals(
  items: CartItem[],
  channelId: string,
  extras: Extras,
  discount: number,
  deliveryFee: number
) {
  const subtotal = items.reduce((s, it) => s + unitPrice(it, channelId, extras) * it.qty, 0);
  const total = Math.max(0, subtotal - discount) + deliveryFee;
  return { subtotal, total };
}

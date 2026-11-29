/** Formato legible de cantidades y costos guardados en unidad base (g, ml, pza). */
export function fmtQty(qty: number, unit: string): string {
  const n = (x: number, d = 2) => String(+x.toFixed(d));
  if (unit === 'g') return qty >= 1000 ? `${n(qty / 1000)} kg` : `${n(qty, 1)} g`;
  if (unit === 'ml') return qty >= 1000 ? `${n(qty / 1000)} L` : `${n(qty, 1)} ml`;
  return `${n(qty, 1)} ${unit}`;
}

/** Costo por unidad "de compra": por kg, por litro o por pieza. */
export function fmtUnitCost(cost: number, unit: string): string {
  const m = (x: number) => `$${x.toFixed(2)}`;
  if (unit === 'g') return `${m(cost * 1000)}/kg`;
  if (unit === 'ml') return `${m(cost * 1000)}/L`;
  return `${m(cost)}/${unit}`;
}

export type Channel = {
  id: string;
  code: 'mostrador' | 'llevar' | 'whatsapp' | 'rappi' | 'uber' | string;
  name: string;
  commission_pct: number;
  is_delivery: boolean;
};

export type Modifier = { id: string; name: string; color: string | null };

export type Variant = {
  id: string;
  name: string;
  base_price: number;
  included_salsas: number;
  included_dips: number;
  channelPrices: Record<string, number>; // channel_id -> precio especial
  unavailable?: string | null; // motivo si no se puede vender (Pausado / Agotado: insumo)
};

export type Product = {
  id: string;
  category_id: string;
  name: string;
  description: string | null;
  variants: Variant[];
};

export type Category = { id: string; name: string };

export type Extras = { salsa: number; dip: number };

// ---------- Combos ----------
export type ComboSlot = {
  id: string;
  label: string;
  quantity: number;
  included_salsas: number;
  included_dips: number;
  options: { variant: Variant; productName: string; price_delta: number }[];
};

export type Combo = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  only_direct?: boolean; // (si se activa) no se ofrece en Rappi / Uber / DiDi
  channelPrices?: Record<string, number>; // channel_id -> precio en apps
  unavailable?: string | null;
  slots: ComboSlot[];
};

export type Catalog = {
  categories: Category[];
  products: Product[];
  combos: Combo[];
  channels: Channel[];
  salsas: Modifier[];
  dips: Modifier[];
  extras: Extras;
  features?: { board: boolean; alerts: boolean; menu: boolean }; // funciones de Plataformas (apagadas por defecto)
};

// ---------- Carrito ----------
type Base = { key: string; qty: number; notes?: string };

export type ProductLine = Base & {
  kind: 'product';
  productName: string;
  variant: Variant;
  salsas: Modifier[]; // se permiten repetidas
  dips: Modifier[];
};

export type ComboPart = {
  slot: ComboSlot;
  productName: string;
  variant: Variant;
  priceDelta: number;
  salsas: Modifier[];
  dips: Modifier[];
};

export type ComboLine = Base & { kind: 'combo'; combo: Combo; parts: ComboPart[] };

export type CustomLine = Base & { kind: 'custom'; name: string; price: number };

export type CartItem = ProductLine | ComboLine | CustomLine;

export type NewItem = Omit<ProductLine, 'key'> | Omit<ComboLine, 'key'> | Omit<CustomLine, 'key'>;

// ---------- Pedido ----------
export type PayMethod = 'efectivo' | 'transferencia' | 'tarjeta' | 'plataforma' | 'credito';

export type OrderLine = {
  id: string;
  parent_item_id: string | null; // los hijos de un combo apuntan al renglón del combo
  variant_id: string | null;
  combo_id: string | null;
  product_name: string;
  variant_name: string | null;
  unit_price: number;
  quantity: number;
  line_total: number;
  notes: string | null;
  modifiers: { id: string; modifier_id: string; group_name: 'Salsa' | 'Dip'; modifier_name: string; price_delta: number }[];
};

// Es exactamente el JSON que recibe fn_create_order (los campos extra se ignoran)
export type OrderPayload = {
  id: string;
  folio_local: string;
  channel_id: string;
  channel_name: string;
  external_ref: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  own_delivery: boolean;
  status: 'nuevo' | 'en_preparacion' | 'entregado'; // entregado = venta rápida; nuevo = pedido de plataforma por aceptar
  customer_id: string | null; // obligatorio cuando el pago es a crédito
  total: number;
  notes: string | null;
  created_at: string;
  items: OrderLine[];
  payments: { id: string; method: PayMethod; amount: number; cash_received: number | null }[];
};

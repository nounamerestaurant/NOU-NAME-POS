import { create } from 'zustand';
import type { CartItem, NewItem, PayMethod } from '@/types/pos';

// Cliente elegido para vender a crédito (fiado)
export type Account = { id: string; name: string; balance: number };

export type Customer = { name: string; phone: string; address: string; externalRef: string };

const emptyCustomer: Customer = { name: '', phone: '', address: '', externalRef: '' };

type CartState = {
  items: CartItem[];
  channelId: string | null;
  customer: Customer;
  discount: number;
  ownDelivery: boolean; // envío con repartidor propio (no Rappi/Uber)
  deliveryFee: number;
  quickSale: boolean; // venta rápida: cobra, marca entregado e imprime
  payMethod: PayMethod;
  platformCash: boolean; // pedido de plataforma: true = pagado en efectivo, false = a espera de pago
  cashReceived: string;
  account: Account | null;
  add: (item: NewItem) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  setChannel: (id: string) => void;
  setCustomer: (patch: Partial<Customer>) => void;
  setDiscount: (n: number) => void;
  setOwnDelivery: (on: boolean) => void;
  setDeliveryFee: (n: number) => void;
  setQuickSale: (on: boolean) => void;
  setPayMethod: (m: PayMethod) => void;
  setPlatformCash: (on: boolean) => void;
  setCashReceived: (v: string) => void;
  setAccount: (a: Account | null) => void;
  clear: () => void;
};

export const useCart = create<CartState>((set) => ({
  items: [],
  channelId: null,
  customer: emptyCustomer,
  discount: 0,
  ownDelivery: false,
  deliveryFee: 0,
  quickSale: true, // siempre inicia activada; no se guarda entre sesiones
  payMethod: 'efectivo',
  platformCash: false, // la mayoría de los pedidos de plataforma quedan a espera de pago
  cashReceived: '',
  account: null,
  add: (item) =>
    set((s) => ({ items: [...s.items, { ...item, key: crypto.randomUUID() } as CartItem] })),
  setQty: (key, qty) =>
    set((s) => ({
      items: qty <= 0 ? s.items.filter((i) => i.key !== key) : s.items.map((i) => (i.key === key ? { ...i, qty } : i)),
    })),
  remove: (key) => set((s) => ({ items: s.items.filter((i) => i.key !== key) })),
  setChannel: (channelId) => set({ channelId }),
  setCustomer: (patch) => set((s) => ({ customer: { ...s.customer, ...patch } })),
  setDiscount: (discount) => set({ discount: Math.max(0, discount || 0) }),
  // Al apagar el envío propio se limpia la tarifa para que no se cobre por error
  setOwnDelivery: (ownDelivery) => set((s) => ({ ownDelivery, deliveryFee: ownDelivery ? s.deliveryFee : 0 })),
  setDeliveryFee: (deliveryFee) => set({ deliveryFee: Math.max(0, deliveryFee || 0) }),
  setQuickSale: (quickSale) => set({ quickSale }),
  setPayMethod: (payMethod) => set({ payMethod }),
  setPlatformCash: (platformCash) => set({ platformCash }),
  setCashReceived: (cashReceived) => set({ cashReceived }),
  setAccount: (account) => set({ account }),
  // quickSale y payMethod se conservan entre pedidos a propósito
  clear: () =>
    set({ items: [], customer: emptyCustomer, discount: 0, ownDelivery: false, deliveryFee: 0, cashReceived: '', account: null, platformCash: false }),
}));

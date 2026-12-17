'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import type { Catalog, Combo, OrderPayload, PayMethod, Product, Variant } from '@/types/pos';
import { supabase } from '@/lib/supabase/client';
import { loadCatalog } from '@/lib/catalog';
import { useCart } from '@/stores/cart';
import { useOutbox } from '@/hooks/useOutbox';
import { cartTotals, comboPrice, money } from '@/lib/pricing';
import ItemModal from '@/components/pos/ItemModal';
import ComboModal from '@/components/pos/ComboModal';
import CustomItemModal from '@/components/pos/CustomItemModal';
import Cart from '@/components/pos/Cart';
import { buildOrder } from '@/lib/order';
import { db, submitOrder } from '@/lib/offline/db';
import { useTicketPrinter } from '@/hooks/useTicketPrinter';
import { isPlatformChannel, isPlatformName } from '@/lib/channels';
import NavMenu from '@/components/NavMenu';
import { ViewToggle } from '@/components/ViewMode';
import { NAV_LINKS } from '@/lib/nav';

export default function TerminalPage() {
  const router = useRouter();
  const cart = useCart();
  const { online, pending } = useOutbox();
  const printer = useTicketPrinter();

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Product | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(undefined);
  const [selectedCombo, setSelectedCombo] = useState<Combo | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false); // hoja del carrito en móvil
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ order: OrderPayload; change: number; quick: boolean } | null>(null);
  const [activeCount, setActiveCount] = useState(0);
  const [lastOrder, setLastOrder] = useState<OrderPayload | null>(null);
  const [cashOpen, setCashOpen] = useState<boolean | null>(null);

  // Sesión + catálogo
  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession(); // funciona sin internet (sesión local)
      if (!data.session) return router.replace('/login');
      try {
        const c = await loadCatalog();
        setCatalog(c);
        setCategoryId(c.combos.length ? 'combos' : c.categories[0]?.id ?? null);
        // /terminal?canal=uber (desde Plataformas) abre la terminal con esa app ya elegida
        const wanted = new URLSearchParams(window.location.search).get('canal');
        const wantedCh = wanted ? c.channels.find((x) => x.code === wanted) : null;
        if (wantedCh) {
          useCart.getState().setChannel(wantedCh.id);
          useCart.getState().setOwnDelivery(false);
        } else if (!useCart.getState().channelId) {
          useCart.getState().setChannel((c.channels.find((x) => x.code === 'mostrador') ?? c.channels[0]).id);
        }
      } catch {
        setError('No se pudo cargar el menú. Conéctate a internet una vez para guardarlo en este dispositivo.');
      }
    })();
    // Último pedido guardado en el dispositivo: permite reimprimir aunque se haya recargado la app
    db.kv
      .get('lastOrder')
      .then((r) => r && setLastOrder(r.value as OrderPayload))
      .catch(() => {});
  }, [router]);

  // Avisos que necesitan internet: caja abierta y pedidos en curso
  useEffect(() => {
    if (!online) return;
    const refresh = () => {
      supabase
        .from('cash_sessions')
        .select('id', { count: 'exact', head: true })
        .is('closed_at', null)
        .then(({ count, error }) => setCashOpen(error ? null : (count ?? 0) > 0));
      supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .in('status', ['nuevo', 'en_preparacion', 'listo'])
        .then(({ count, error }) => {
          if (!error) setActiveCount(count ?? 0);
        });
    };
    refresh();
    const soon = setTimeout(refresh, 3000); // da tiempo a que el pedido recién cobrado se sincronice
    const timer = setInterval(refresh, 30000);
    return () => {
      clearTimeout(soon);
      clearInterval(timer);
    };
  }, [online, lastOrder]);

  // El aviso de cobro se cierra solo
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 12000);
    return () => clearTimeout(t);
  }, [notice]);

  const products = useMemo(
    () => catalog?.products.filter((p) => p.category_id === categoryId) ?? [],
    [catalog, categoryId]
  );

  if (error) return <main className="p-6">{error}</main>;
  if (!catalog) return <main className="p-6 text-[var(--muted)]">Cargando menú…</main>;

  const channelId = cart.channelId ?? catalog.channels[0].id;
  const isPlatformSale = isPlatformChannel(catalog.channels.find((c) => c.id === channelId));
  const fee = cart.ownDelivery && !isPlatformSale ? cart.deliveryFee : 0;
  // Las promos de venta directa no se ofrecen en las apps
  const visibleCombos = catalog.combos.filter((c) => !(c.only_direct && isPlatformSale));
  const totals = cartTotals(cart.items, channelId, catalog.extras, cart.discount, fee);
  const count = cart.items.reduce((n, i) => n + i.qty, 0);

  // Un producto sin salsas/dips ni tamaños se agrega directo con un toque
  function tapProduct(p: Product) {
    if (p.variants.every((x) => x.unavailable)) return; // agotado o pausado
    const v = p.variants[0];
    if (p.variants.length === 1 && v.included_salsas === 0 && v.included_dips === 0) {
      cart.add({ kind: 'product', productName: p.name, variant: v, salsas: [], dips: [], qty: 1 });
    } else {
      setSelectedVariantId(undefined);
      setSelected(p);
    }
  }

  // Categoría con un solo producto (Alitas, Boneless): se muestran sus tamaños directo, sin paso intermedio
  const single = categoryId !== 'combos' && products.length === 1 && products[0].variants.length > 1 ? products[0] : null;

  function tapVariant(p: Product, v: Variant) {
    if (v.unavailable) return;
    if (v.included_salsas === 0 && v.included_dips === 0) {
      cart.add({ kind: 'product', productName: p.name, variant: v, salsas: [], dips: [], qty: 1 });
    } else {
      setSelectedVariantId(v.id);
      setSelected(p);
    }
  }

  // Cobro en un solo paso. Venta rápida: entregado + ticket + terminal limpia.
  // Sin venta rápida: queda "en preparación" en Pedidos en curso.
  const checkout = async (method: PayMethod | null, cashReceived?: number) => {
    const s = useCart.getState();
    if (s.items.length === 0 || busy) return;
    const channel = catalog.channels.find((c) => c.id === s.channelId) ?? catalog.channels[0];
    const isPlatform = isPlatformChannel(channel);
    const quick = s.quickSale;
    if (method === 'credito' && !s.account) return; // el crédito exige cliente
    const comanda = !quick || method === null; // comanda: se manda a cocina sin pago; el cobro es al entregar

    const order = buildOrder({
      items: s.items,
      channel,
      extras: catalog.extras,
      customer: s.customer,
      discount: comanda ? 0 : s.discount, // el descuento de una comanda se pone al cobrar
      ownDelivery: s.ownDelivery && !isPlatform,
      deliveryFee: s.deliveryFee,
      method: comanda ? null : method,
      cashReceived,
      // Los pedidos de Rappi / Uber / DiDi entran como "nuevo" (con alerta) y se aceptan en Pedidos
      status: quick ? 'entregado' : isPlatform && catalog.features?.alerts ? 'nuevo' : 'en_preparacion',
      customerId: !comanda && method === 'credito' ? s.account?.id ?? null : null,
    });

    setBusy(true);
    try {
      await submitOrder(order); // guarda en el dispositivo y sube en segundo plano
      s.clear(); // la terminal queda lista para el siguiente pedido
      if (!comanda) {
        setLastOrder(order);
        db.kv.put({ key: 'lastOrder', value: order }).catch(() => {}); // para reimprimir después
      }
      setCartOpen(false);
      const paid = order.payments[0];
      setNotice({
        order,
        quick,
        change: !isPlatform && paid?.cash_received != null ? Math.max(0, paid.cash_received - order.total) : 0,
      });
      if (!comanda) printer.print(order);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-dvh flex-col desk:flex-row">
      {/* Zona de productos */}
      <section className="flex min-h-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-2 bg-brand-black px-3 py-2 text-white desk:gap-3 desk:px-4">
          <h1 className="shrink-0">
            <BrandLogo className="h-9 w-auto desk:h-10" />
          </h1>
          <span
            className="rounded-full px-3 py-1 text-xs desk:text-sm"
            style={{ background: online ? '#E7F1E8' : '#FCE9E7', color: online ? '#1E5B2A' : '#8F2218' }}
          >
            {online ? 'En línea' : 'Sin internet'}
            <span className="hidden desk:inline">{online ? '' : ' · guardando en el dispositivo'}</span>
          </span>
          {pending > 0 && <span className="text-xs text-white/70 desk:text-sm">{pending} por sincronizar</span>}

          {/* Escritorio: barra de secciones */}
          <nav aria-label="Secciones" className="hidden flex-wrap gap-1 desk:flex">
            {NAV_LINKS.filter((l) => l.href !== '/terminal').map((l) => (
              <Link key={l.href} href={l.href} className="nav-link">
                {l.href === '/pedidos' && activeCount > 0 ? `${l.label} (${activeCount})` : l.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-1 text-sm">
            <div className="hidden items-center gap-1 desk:flex">
              <button
                onClick={() => lastOrder && printer.print(lastOrder)}
                disabled={!lastOrder}
                className="nav-link disabled:opacity-40"
                title={lastOrder ? `Ver ticket #${lastOrder.folio_local}` : 'Aún no hay ticket'}
              >
                Ticket{lastOrder ? ` #${lastOrder.folio_local}` : ''}
              </button>
              <span className="ml-2 text-white/70">Ticket</span>
              {(['58', '80'] as const).map((p) => (
                <button key={p} onClick={() => printer.setPaper(p)} aria-pressed={printer.paper === p} className="nav-link">
                  {p} mm
                </button>
              ))}
              <span className="ml-2" />
              <ViewToggle />
            </div>

            {/* Celular: todo en el menú */}
            <NavMenu
              badges={{ '/pedidos': activeCount }}
              extra={
                <>
                  <button
                    className="btn"
                    disabled={!lastOrder}
                    onClick={() => lastOrder && printer.print(lastOrder)}
                  >
                    🧾 Ver / compartir último ticket{lastOrder ? ` #${lastOrder.folio_local}` : ''}
                  </button>
                  <div>
                    <p className="mb-1 text-sm text-[var(--muted)]">Ancho del ticket</p>
                    <div className="grid grid-cols-2 gap-2">
                      {(['58', '80'] as const).map((p) => (
                        <button key={p} aria-pressed={printer.paper === p} className="btn btn-pay min-h-[44px]" onClick={() => printer.setPaper(p)}>
                          {p} mm
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              }
            />
          </div>
        </header>

        {cashOpen === false && (
          <Link href="/caja" className="block px-4 py-2 text-sm font-medium" style={{ background: '#FFF4D6' }}>
            No hay caja abierta: las ventas no se contarán en el arqueo. Toca aquí para abrirla.
          </Link>
        )}

        <nav className="flex gap-2 overflow-x-auto px-4 py-3" aria-label="Categorías">
          {visibleCombos.length > 0 && (
            <button
              onClick={() => setCategoryId('combos')}
              className={`btn shrink-0 ${categoryId === 'combos' ? 'btn-primary' : ''}`}
            >
              Combos
            </button>
          )}
          {catalog.categories.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategoryId(c.id)}
              className={`btn shrink-0 ${c.id === categoryId ? 'btn-primary' : ''}`}
            >
              {c.name}
            </button>
          ))}
          <button className="btn ml-auto shrink-0 border-dashed" onClick={() => setCustomOpen(true)}>
            + Producto libre
          </button>
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-24 desk:pb-4">
          <div className="grid grid-cols-2 gap-3 desk:grid-cols-4">
            {categoryId === 'combos' &&
              visibleCombos.map((c) => (
                <button
                  key={c.id}
                  disabled={!!c.unavailable}
                  onClick={() => setSelectedCombo(c)}
                  className="flex min-h-[104px] flex-col justify-between rounded-xl border bg-[var(--panel)] p-3 text-left active:scale-[0.98] disabled:opacity-50"
                  style={{ borderColor: 'var(--ink)' }}
                >
                  <span className="font-semibold leading-tight">{c.name}</span>
                  {c.description && (
                    <span className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">{c.description}</span>
                  )}
                  <span className="mt-2 text-lg font-bold">{c.unavailable ? <span className="text-sm" style={{ color: '#B42318' }}>{c.unavailable}</span> : money(comboPrice(c, channelId))}</span>
                </button>
              ))}
            {single &&
              single.variants.map((v) => {
                const inc = [
                  v.included_salsas > 0 && `${v.included_salsas} ${v.included_salsas === 1 ? 'salsa' : 'salsas'}`,
                  v.included_dips > 0 && `${v.included_dips} ${v.included_dips === 1 ? 'dip' : 'dips'}`,
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <button
                    key={v.id}
                    disabled={!!v.unavailable}
                    onClick={() => tapVariant(single, v)}
                    className="flex min-h-[104px] flex-col justify-between rounded-xl border bg-[var(--panel)] p-3 text-left active:scale-[0.98] disabled:opacity-50"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <span className="font-semibold leading-tight">{v.name}</span>
                    {inc && <span className="mt-1 text-xs text-[var(--muted)]">Incluye {inc}</span>}
                    <span className="mt-2 text-lg font-bold">
                      {v.unavailable ? <span className="text-sm" style={{ color: '#B42318' }}>{v.unavailable}</span> : money(v.channelPrices[channelId] ?? v.base_price)}
                    </span>
                  </button>
                );
              })}
            {!single && products.map((p) => {
              const prices = p.variants.map((v) => v.channelPrices[channelId] ?? v.base_price);
              const min = Math.min(...prices);
              return (
                <button
                  key={p.id}
                  disabled={p.variants.every((x) => x.unavailable)}
                  onClick={() => tapProduct(p)}
                  className="flex min-h-[104px] flex-col justify-between rounded-xl border bg-[var(--panel)] p-3 text-left active:scale-[0.98] disabled:opacity-50"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <span className="font-semibold leading-tight">{p.name}</span>
                  {p.description && (
                    <span className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">{p.description}</span>
                  )}
                  <span className="mt-2 text-lg font-bold">
                    {p.variants.every((x) => x.unavailable) ? (
                      <span className="text-sm" style={{ color: '#B42318' }}>
                        {p.variants[0]?.unavailable}
                      </span>
                    ) : (
                      <>
                        {prices.length > 1 && <span className="text-sm font-normal text-[var(--muted)]">desde </span>}
                        {money(min)}
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Carrito en escritorio */}
      <aside className="hidden w-[400px] shrink-0 border-l desk:block" style={{ borderColor: 'var(--line)' }}>
        <Cart catalog={catalog} onCheckout={checkout} busy={busy} />
      </aside>

      {/* Barra inferior en móvil */}
      {count > 0 && (
        <button
          onClick={() => setCartOpen(true)}
          className="btn btn-primary fixed inset-x-4 bottom-4 z-40 flex items-center justify-between desk:hidden"
        >
          <span>Ver pedido · {count}</span>
          <span>{money(totals.total)}</span>
        </button>
      )}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--panel)] desk:hidden">
          <Cart
            catalog={catalog}
            onClose={() => setCartOpen(false)}
            onCheckout={checkout}
            busy={busy}
          />
        </div>
      )}

      {selected && (
        <ItemModal
          product={selected}
          catalog={catalog}
          channelId={channelId}
          initialVariantId={selectedVariantId}
          onClose={() => setSelected(null)}
          onAdd={cart.add}
        />
      )}

      {selectedCombo && (
        <ComboModal
          combo={selectedCombo}
          catalog={catalog}
          channelId={channelId}
          onClose={() => setSelectedCombo(null)}
          onAdd={cart.add}
        />
      )}

      {customOpen && <CustomItemModal onClose={() => setCustomOpen(false)} onAdd={cart.add} />}


      {notice && (
        <div
          className="fixed inset-x-3 top-3 z-[70] mx-auto max-w-md rounded-xl border bg-[var(--panel)] p-4 shadow-lg"
          style={{ borderColor: 'var(--ink)' }}
          role="status"
        >
          <p className="font-bold">
            Pedido #{notice.order.folio_local} · {money(notice.order.total)}
          </p>
          <p className="text-sm text-[var(--muted)]">
            {notice.order.payments.length === 0
              ? 'Comanda enviada a cocina. El ticket se genera al cobrar (Pedidos en curso).'
              : notice.order.payments[0]?.method === 'credito'
              ? 'Venta a crédito: se sumó al saldo del cliente.'
              : notice.order.payments[0]?.method === 'plataforma'
                ? `A espera de pago: se sumó a la cuenta de ${notice.order.channel_name}.`
                : isPlatformName(notice.order.channel_name) && notice.order.payments[0]?.method === 'efectivo'
                  ? `Cobrado en efectivo. El sobrante se restó a lo que ${notice.order.channel_name} te debe.`
                : notice.quick
                ? 'Cobrado y entregado.'
                : 'Cobrado. Quedó en preparación (Pedidos en curso).'}
          </p>
          {notice.change > 0 && <p className="mt-1 text-2xl font-bold">Cambio {money(notice.change)}</p>}
          <div className="mt-3 flex gap-2">
            {notice.order.payments.length > 0 && (
              <button className="btn min-h-[40px] flex-1" onClick={() => printer.print(notice.order)}>
                {/whatsapp/i.test(notice.order.channel_name) ? 'Enviar ticket por WhatsApp' : 'Ver / compartir ticket'}
              </button>
            )}
            <button className="btn btn-primary min-h-[40px] flex-1" onClick={() => setNotice(null)}>
              Listo
            </button>
          </div>
        </div>
      )}

      {printer.ticket}
    </div>
  );
}

'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import OrderStatusBadge from '@/components/OrderStatusBadge';
import CancelOrderModal from '@/components/CancelOrderModal';
import { money } from '@/lib/pricing';
import { useTicketPrinter } from '@/hooks/useTicketPrinter';
import { fetchOrderForTicket } from '@/lib/ticket';
import CollectOrderModal from '@/components/CollectOrderModal';
import { isPlatformChannel } from '@/lib/channels';

type Item = {
  id: string;
  parent_item_id: string | null;
  product_name: string;
  variant_name: string | null;
  quantity: number;
  notes: string | null;
  cook_minutes: number | null; // tiempo de cocción del producto (null = sin timer)
  cook_label: string | null; // nombre de la opción principal (ej. Crudas)
  cook_alt_minutes: number | null; // segunda opción (ej. Precocidas 7 min)
  cook_alt_label: string | null;
  fryer: 'F1' | 'F2' | null;
  cook_started_at: string | null;
  cook_done_at: string | null;
  cook_duration_min: number | null; // minutos de la opción que se eligió al iniciar
  cook_option_label: string | null;
  order_item_modifiers: { group_name: string | null; modifier_name: string }[];
};

type Order = {
  id: string;
  status: 'nuevo' | 'en_preparacion' | 'listo' | 'entregado'; // nuevo = pedido de app por aceptar; entregado = solo si aún no se cobra
  ready_at: string | null;
  accepted_at: string | null;
  paid: boolean;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  customer_id: string | null;
  customer_phone: string | null;
  channel_code: string;
  commission_pct: number;
  created_at: string;
  total: number;
  customer_name: string | null;
  delivery_address: string | null;
  external_ref: string | null;
  channel: string;
  items: Item[];
};

const RED = '#B42318';
const GREEN = '#1E5B2A';
const AMBER_TX = '#8A5A00';

const minutesSince = (ts: string, now: number) => Math.max(0, Math.floor((now - new Date(ts).getTime()) / 60000));
const clock = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

const PREFRY_MIN = 8; // precocción de alitas (timer aparte, sin pedido)
const FRYERS = {
  F1: { temp: 190, max: 'máx. 4 órdenes', note: 'aceite más limpio' },
  F2: { temp: 180, max: 'máx. 1 kg', note: '' },
} as const;

const durationOf = (it: Item) => it.cook_duration_min ?? it.cook_minutes;

/** Segundos que faltan (negativo = ya pasó el tiempo) */
const remaining = (it: Item, now: number) => {
  const d = durationOf(it);
  return it.cook_started_at && d ? Math.ceil((new Date(it.cook_started_at).getTime() + d * 60000 - now) / 1000) : null;
};

const FEMININE = /^(alitas|papas|costillas)/i;
/** "BONELESS LISTOS", "ALITAS LISTAS"… según el producto */
const readyText = (name: string) => `${name.trim().toUpperCase()} ${FEMININE.test(name.trim()) ? 'LISTAS' : 'LISTOS'}`;

function Mods({ item, big }: { item: Item; big: boolean }) {
  const by = (g: string) => item.order_item_modifiers.filter((m) => m.group_name === g).map((m) => m.modifier_name);
  const salsas = by('Salsa');
  const dips = by('Dip');
  const cls = big ? 'text-xl' : 'text-base';
  return (
    <>
      {salsas.length > 0 && <p className={`${cls} text-[var(--muted)]`}>Salsas: {salsas.join(', ')}</p>}
      {dips.length > 0 && <p className={`${cls} text-[var(--muted)]`}>Dips: {dips.join(', ')}</p>}
    </>
  );
}

/** Una fila de la franja de timers: botones para iniciar, cuenta regresiva o aviso de "sacar" */
function TimerRow({
  it, now, onStart, onDone, onReset,
}: {
  it: Item; now: number; onStart: (minutes: number, label: string | null) => void; onDone: () => void; onReset: () => void;
}) {
  const rem = remaining(it, now);
  const dur = durationOf(it) ?? 1;
  const total = dur * 60;
  const finished = rem !== null && rem <= 0 && !it.cook_done_at;
  const done = !!it.cook_done_at;
  const label = `${it.product_name} ${it.variant_name ?? ''}`.trim();
  const fr = it.fryer ? FRYERS[it.fryer] : null;

  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] px-3 py-2 ${finished ? 'animate-pulse' : ''}`}
      style={{ background: finished ? RED : done ? '#E7F1E8' : 'rgba(0,0,0,0.06)', color: finished ? '#fff' : 'inherit' }}
    >
      <div className="min-w-[150px] flex-1">
        <p className="truncate text-lg font-bold leading-tight">{label}</p>
        <p className="text-sm font-semibold opacity-80">
          {it.fryer && fr ? `${it.fryer} · ${fr.temp}° · ${fr.max}` : ''}
          {it.cook_option_label && rem !== null ? ` · ${it.cook_option_label} ${dur} min` : ''}
        </p>
        {rem !== null && !done && !finished && (
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/15" aria-hidden>
            <div className="h-2 rounded-full bg-black" style={{ width: `${Math.min(100, Math.max(0, ((total - rem) / total) * 100))}%` }} />
          </div>
        )}
      </div>

      {rem === null && !done && (
        <div className="flex shrink-0 gap-2">
          <button className="btn btn-primary min-h-[56px] px-4 text-xl" onClick={() => onStart(it.cook_minutes ?? 0, it.cook_label)}>
            ▶ {it.cook_label ? `${it.cook_label} ` : ''}
            {it.cook_minutes} min
          </button>
          {it.cook_alt_minutes ? (
            <button className="btn btn-primary min-h-[56px] px-4 text-xl" onClick={() => onStart(it.cook_alt_minutes as number, it.cook_alt_label)}>
              ▶ {it.cook_alt_label} {it.cook_alt_minutes} min
            </button>
          ) : null}
        </div>
      )}
      {rem !== null && !done && !finished && (
        <>
          <span className="shrink-0 text-4xl font-bold tabular-nums">{clock(rem)}</span>
          <button className="btn shrink-0 px-3 text-sm" style={{ minHeight: 48 }} onClick={onReset} aria-label={`Reiniciar timer de ${label}`}>
            ↺
          </button>
        </>
      )}
      {finished && (
        <>
          <span className="shrink-0 text-2xl font-extrabold">¡SACAR!</span>
          <button className="btn shrink-0 px-5 text-xl" style={{ minHeight: 56, color: 'var(--ink)' }} onClick={onDone}>
            Listo ✓
          </button>
        </>
      )}
      {done && (
        <>
          <span className="shrink-0 text-xl font-bold" style={{ color: GREEN }}>
            ✓ Listo
          </span>
          <button className="btn shrink-0 px-3 text-sm" style={{ minHeight: 48 }} onClick={onReset} aria-label={`Reiniciar timer de ${label}`}>
            ↺
          </button>
        </>
      )}
    </div>
  );
}

/** Tablero de pedidos: nuevo → en producción → listo → por cobrar. Con platformsOnly solo muestra Rappi / Uber / DiDi. */
export default function OrdersBoard({ platformsOnly = false }: { platformsOnly?: boolean }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [collectId, setCollectId] = useState<string | null>(null); // pedido que se está cobrando
  const [kitchen, setKitchen] = useState(false); // modo cocina: pantalla completa, letras grandes
  const [sound, setSound] = useState(true);
  const [silenced, setSilenced] = useState<Set<string>>(new Set()); // avisos ya silenciados con un toque
  const [prefryEnd, setPrefryEnd] = useState<number | null>(null); // precocción de alitas (8 min)
  const printer = useTicketPrinter();
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    try {
      if (localStorage.getItem('kitchenMode') === 'on') setKitchen(true);
      if (localStorage.getItem('kitchenSound') === 'off') setSound(false);
      const pf = Number(localStorage.getItem('prefryEnd'));
      if (pf > Date.now() - 3600000) setPrefryEnd(pf);
    } catch {}
  }, []);
  const chooseKitchen = (on: boolean) => {
    setKitchen(on);
    try {
      localStorage.setItem('kitchenMode', on ? 'on' : 'off');
    } catch {}
  };
  const chooseSound = (on: boolean) => {
    setSound(on);
    try {
      localStorage.setItem('kitchenSound', on ? 'on' : 'off');
    } catch {}
  };

  async function reprint(id: string) {
    setBusyId(id);
    try {
      printer.print(await fetchOrderForTicket(id));
    } catch {
      setError('No se pudo cargar el ticket. Revisa tu conexión a internet.');
    } finally {
      setBusyId(null);
    }
  }

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('orders')
      .select(
        'id,status,created_at,ready_at,accepted_at,total,subtotal,discount,delivery_fee,customer_id,customer_phone,paid_at,customer_name,delivery_address,external_ref,sales_channels(name,code,commission_pct),' +
          'order_items(id,parent_item_id,product_name,variant_name,quantity,notes,cook_started_at,cook_done_at,cook_duration_min,cook_option_label,' +
          'product_variants(products(cook_minutes,cook_label,cook_alt_minutes,cook_alt_label,fryer)),order_item_modifiers(group_name,modifier_name))'
      )
      // En producción, a espera de entregar y por cobrar (entregados que todavía no tienen pago)
      .or('status.in.(nuevo,en_preparacion,listo),and(status.eq.entregado,paid_at.is.null)')
      .order('created_at', { ascending: true });
    if (error) {
      setError('No se pudieron cargar los pedidos. Revisa tu conexión a internet. (Si es la primera vez, corre las migraciones 017 a 020 en Supabase).');
      setLoading(false);
      return;
    }
    setError(null);
    setOrders(
      (data ?? [])
        .filter((o: any) => !platformsOnly || isPlatformChannel({ code: o.sales_channels?.code ?? '' }))
        .map((o: any) => ({
        id: o.id,
        status: o.status,
        paid: !!o.paid_at,
        subtotal: Number(o.subtotal),
        discount: Number(o.discount),
        delivery_fee: Number(o.delivery_fee),
        customer_id: o.customer_id,
        customer_phone: o.customer_phone,
        channel_code: o.sales_channels?.code ?? '',
        commission_pct: Number(o.sales_channels?.commission_pct ?? 0),
        created_at: o.created_at,
        ready_at: o.ready_at,
        accepted_at: o.accepted_at,
        total: Number(o.total),
        customer_name: o.customer_name,
        delivery_address: o.delivery_address,
        external_ref: o.external_ref,
        channel: o.sales_channels?.name ?? '',
        items: (o.order_items ?? []).map((i: any) => ({
          id: i.id,
          parent_item_id: i.parent_item_id,
          product_name: i.product_name,
          variant_name: i.variant_name,
          quantity: i.quantity,
          notes: i.notes,
          cook_minutes: i.product_variants?.products?.cook_minutes ?? null,
          cook_label: i.product_variants?.products?.cook_label ?? null,
          cook_alt_minutes: i.product_variants?.products?.cook_alt_minutes ?? null,
          cook_alt_label: i.product_variants?.products?.cook_alt_label ?? null,
          fryer: i.product_variants?.products?.fryer ?? null,
          cook_started_at: i.cook_started_at,
          cook_done_at: i.cook_done_at,
          cook_duration_min: i.cook_duration_min,
          cook_option_label: i.cook_option_label,
          order_item_modifiers: i.order_item_modifiers ?? [],
        })),
      }))
    );
    setLoading(false);
  }, [platformsOnly]);

  useEffect(() => {
    load();
    const poll = setInterval(load, 15000);
    return () => clearInterval(poll);
  }, [load]);

  // Reloj de 1 segundo para las cuentas regresivas
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Modo cocina: pantalla encendida mientras se usa
  useEffect(() => {
    if (!kitchen) return;
    let lock: any = null;
    const ask = async () => {
      try {
        lock = await (navigator as any).wakeLock?.request('screen');
      } catch {}
    };
    ask();
    const onVis = () => document.visibilityState === 'visible' && ask();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      lock?.release?.().catch?.(() => {});
    };
  }, [kitchen]);

  // Avisos de "listo": uno por cada platillo que ya terminó y no se ha silenciado, más la precocción
  const prefryRem = prefryEnd ? Math.ceil((prefryEnd - now) / 1000) : null;
  const lines: { key: string; title: string; sub: string }[] = orders.flatMap((o) =>
    o.items
      .filter((i) => {
        const r = remaining(i, now);
        return r !== null && r <= 0 && !i.cook_done_at && !silenced.has(i.id);
      })
      .map((i) => ({
        key: i.id,
        title: readyText(i.product_name),
        sub: `Pedido #${o.id.slice(0, 4).toUpperCase()} · ${`${i.product_name} ${i.variant_name ?? ''}`.trim()}${i.cook_option_label ? ` · ${i.cook_option_label}` : ''}`,
      }))
  );
  // Pedidos nuevos de las apps por aceptar: alerta hasta que se acepten o se silencien con un toque
  for (const o of orders) {
    if (o.status === 'nuevo' && !silenced.has(`new-${o.id}`)) {
      const n = o.items.filter((i) => !i.parent_item_id).reduce((s, i) => s + i.quantity, 0);
      lines.unshift({ key: `new-${o.id}`, title: 'PEDIDO NUEVO', sub: `${o.channel} · #${o.id.slice(0, 4).toUpperCase()} · ${n} ${n === 1 ? 'artículo' : 'artículos'}` });
    }
  }
  if (prefryRem !== null && prefryRem <= 0 && !silenced.has('prefry')) {
    lines.push({ key: 'prefry', title: 'PRECOCCIÓN DE ALITAS LISTA', sub: 'Saca las alitas de la freidora' });
  }
  // Platillos pasados de tiempo que siguen sin marcarse listos (aunque ya se haya silenciado el aviso)
  const pendingOut = orders.reduce(
    (n, o) => n + o.items.filter((i) => { const r = remaining(i, now); return r !== null && r <= 0 && !i.cook_done_at; }).length,
    0
  );

  // Un toque en cualquier parte de la pantalla silencia el aviso
  const silenceAll = () => {
    setSilenced((prev) => new Set([...prev, ...lines.map((l) => l.key)]));
    if (lines.some((l) => l.key === 'prefry')) {
      setPrefryEnd(null);
      try {
        localStorage.removeItem('prefryEnd');
      } catch {}
    }
  };

  const alarming = lines.length > 0;
  useEffect(() => {
    if (!alarming || !sound) return;
    const beep = () => {
      try {
        const ctx = audio.current;
        if (ctx) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          osc.frequency.value = 880;
          gain.gain.value = 0.15;
          osc.connect(gain).connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.35);
        }
        navigator.vibrate?.([300, 150, 300]);
      } catch {}
    };
    beep();
    const id = setInterval(beep, 2000);
    return () => clearInterval(id);
  }, [alarming, sound]);

  const unlockAudio = () => {
    // El navegador solo deja sonar el audio después de un toque: aquí se prepara
    try {
      audio.current ??= new (window.AudioContext || (window as any).webkitAudioContext)();
      audio.current.resume?.();
    } catch {}
  };
  // La primera vez que se toca la pantalla se prepara el audio, para que las alertas puedan sonar
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);
  const startPrefry = () => {
    unlockAudio();
    const end = Date.now() + PREFRY_MIN * 60000;
    setPrefryEnd(end);
    setSilenced((prev) => {
      const n = new Set(prev);
      n.delete('prefry');
      return n;
    });
    try {
      localStorage.setItem('prefryEnd', String(end));
    } catch {}
  };
  const cancelPrefry = () => {
    setPrefryEnd(null);
    try {
      localStorage.removeItem('prefryEnd');
    } catch {}
  };

  async function act(id: string, op: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusyId(id);
    setError(null);
    const { error } = await op();
    setBusyId(null);
    if (error) return setError(error.message);
    load();
  }

  // Timers: se guardan en la base para que sobrevivan a una recarga o a otro celular
  async function setTimer(
    itemId: string,
    patch: { cook_started_at?: string | null; cook_done_at?: string | null; cook_duration_min?: number | null; cook_option_label?: string | null }
  ) {
    setOrders((os) => os.map((o) => ({ ...o, items: o.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) })));
    const { error } = await supabase.from('order_items').update(patch).eq('id', itemId);
    if (error) {
      setError('No se pudo guardar el timer. Revisa tu conexión.');
      load();
    }
  }
  const startTimer = (id: string, minutes: number, label: string | null) => {
    unlockAudio();
    setSilenced((prev) => {
      const n = new Set(prev);
      n.delete(id);
      return n;
    });
    setTimer(id, { cook_started_at: new Date().toISOString(), cook_done_at: null, cook_duration_min: minutes, cook_option_label: label });
  };
  const doneTimer = (id: string) => setTimer(id, { cook_done_at: new Date().toISOString() });
  const resetTimer = (id: string) => setTimer(id, { cook_started_at: null, cook_done_at: null, cook_duration_min: null, cook_option_label: null });

  const markReady = (id: string) =>
    act(id, () => supabase.from('orders').update({ status: 'listo', ready_at: new Date().toISOString() }).eq('id', id));
  const acceptOrder = (id: string) =>
    act(id, () => supabase.from('orders').update({ status: 'en_preparacion', accepted_at: new Date().toISOString() }).eq('id', id));
  const markDelivered = (id: string) =>
    act(id, () => supabase.from('orders').update({ status: 'entregado', delivered_at: new Date().toISOString() }).eq('id', id));

  if (loading) return <p className="text-[var(--muted)]">Cargando pedidos…</p>;
  const target = orders.find((o) => o.id === cancelId) ?? null;
  const big = kitchen;

  // Etapas: en producción -> a espera de entregar -> por cobrar. La cocina solo ve lo que falta por preparar.
  const visible = kitchen ? orders.filter((o) => o.status === 'nuevo' || o.status === 'en_preparacion') : orders;
  const sections = [
    { id: 'new', title: 'Nuevos por aceptar', list: visible.filter((o) => o.status === 'nuevo') },
    { id: 'prep', title: 'En producción', list: visible.filter((o) => o.status === 'en_preparacion') },
    { id: 'ready', title: platformsOnly ? 'Listos para repartidor' : 'A espera de entregar', list: visible.filter((o) => o.status === 'listo') },
    { id: 'collect', title: 'Por cobrar', list: visible.filter((o) => o.status === 'entregado') },
  ].filter((sec) => sec.list.length > 0);
  const collecting = orders.find((o) => o.id === collectId) ?? null;

  const prefryButton =
    prefryEnd === null ? (
      <button className={kitchen ? 'nav-link' : 'btn'} onClick={startPrefry}>
        ⏲ Precocción alitas {PREFRY_MIN} min
      </button>
    ) : (
      <span className={`inline-flex items-center gap-2 rounded-[10px] px-3 py-1 text-lg font-bold ${prefryRem !== null && prefryRem <= 0 ? 'animate-pulse' : ''}`} style={{ background: 'var(--brand-yellow)', color: '#000' }}>
        Precocción {clock(Math.max(0, prefryRem ?? 0))}
        <button className="underline" onClick={cancelPrefry} aria-label="Cancelar precocción">
          ✕
        </button>
      </span>
    );

  const alarmOverlay = lines.length > 0 && (
    <div
      className="fixed inset-0 z-[80] flex cursor-pointer flex-col items-center justify-center gap-5 p-6 text-center"
      style={{ background: 'rgba(160,0,0,0.95)', color: '#fff', touchAction: 'manipulation' }}
      onPointerDown={silenceAll}
      role="alertdialog"
      aria-live="assertive"
      aria-label="Platillos listos"
    >
      {lines.slice(0, 3).map((l) => (
        <div key={l.key}>
          <p className="font-extrabold leading-tight" style={{ fontSize: 'clamp(36px, 9vw, 96px)' }}>
            {l.title}
          </p>
          <p className="mt-1 text-xl font-semibold opacity-90">{l.sub}</p>
        </div>
      ))}
      {lines.length > 3 && <p className="text-3xl font-bold">+{lines.length - 3} más</p>}
      <p className="mt-2 text-xl font-semibold opacity-90">Toca cualquier parte de la pantalla para silenciar</p>
    </div>
  );

  const body = (
    <>
      {alarmOverlay}
      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}
      {visible.length === 0 && !error && <p className="card text-xl text-[var(--muted)]">{kitchen ? 'No hay comandas por preparar.' : platformsOnly ? 'No hay pedidos de apps pendientes.' : 'No hay pedidos pendientes.'}</p>}

      {/* Las tarjetas se acomodan solas: 1, 2, 3… columnas según el ancho (ideal con el celular acostado) */}
      <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${big ? 360 : 320}px, 1fr))`, alignItems: 'start' }}>
        {sections.flatMap((sec) => [
          ...(kitchen
            ? []
            : [
                <h2 key={`h-${sec.id}`} className="text-lg font-bold" style={{ gridColumn: '1 / -1' }}>
                  {sec.title} ({sec.list.length})
                </h2>,
              ]),
          ...sec.list.map((o) => {
          const isPlat = isPlatformChannel({ code: o.channel_code });
          // Control de tiempos: sin aceptar > 3 min, en producción > 20 min, esperando repartidor > 10 min
          const since = o.status === 'listo' && o.ready_at ? o.ready_at : o.created_at;
          const mins = minutesSince(since, now);
          const limit = o.status === 'nuevo' ? 3 : o.status === 'en_preparacion' ? 20 : o.status === 'listo' ? 10 : Infinity;
          const late = mins >= limit;
          const stageNote = o.status === 'nuevo' ? 'sin aceptar' : o.status === 'en_preparacion' ? 'desde que llegó' : o.status === 'listo' ? (isPlat ? 'esperando repartidor' : 'sin entregar') : '';
          const top = o.items.filter((i) => !i.parent_item_id);
          const timed = o.items.filter((i) => i.cook_minutes);
          return (
            <article key={o.id} className="card" style={{ borderColor: late ? (o.status === 'nuevo' ? RED : AMBER_TX) : o.status === 'nuevo' ? RED : 'var(--line)', borderWidth: late || o.status === 'nuevo' ? 2 : 1 }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className={`${big ? 'text-3xl' : 'text-xl'} font-extrabold leading-tight`}>
                    #{o.id.slice(0, 4).toUpperCase()} · {o.channel}
                  </h2>
                  <p className={`${big ? 'text-lg' : 'text-sm'} text-[var(--muted)]`}>
                    {[o.customer_name, o.external_ref && `Ref ${o.external_ref}`, o.delivery_address].filter(Boolean).join(' · ') || 'Sin datos de cliente'}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className={`${big ? 'text-4xl' : 'text-2xl'} font-extrabold tabular-nums`} style={{ color: late ? (o.status === 'nuevo' ? RED : AMBER_TX) : 'inherit' }}>
                    {mins} min
                  </p>
                  {stageNote && <p className="text-xs text-[var(--muted)]">{stageNote}</p>}
                  <div className="mt-1 flex items-center justify-end gap-2">
                    {o.status === 'nuevo' || o.status === 'en_preparacion' ? (
                      <OrderStatusBadge status={o.status} />
                    ) : (
                      <span className="status status-listo">{o.status === 'listo' ? (isPlat ? 'Listo para repartidor' : 'A espera de entregar') : 'Por cobrar'}</span>
                    )}
                    {!big && <span className="text-sm font-semibold">{money(o.total)}</span>}
                  </div>
                </div>
              </div>

              <ul className="mt-3 grid gap-3">
                {top.map((it) => (
                  <li key={it.id}>
                    <p className={`${big ? 'text-3xl' : 'text-xl'} font-bold leading-tight`}>
                      {it.quantity} × {it.product_name} {it.variant_name ?? ''}
                    </p>
                    <Mods item={it} big={big} />
                    {o.items
                      .filter((c) => c.parent_item_id === it.id)
                      .map((c) => (
                        <div key={c.id} className="pl-3">
                          <p className={`${big ? 'text-2xl' : 'text-lg'} font-semibold`}>
                            • {c.product_name} {c.variant_name}
                          </p>
                          <div className="pl-3">
                            <Mods item={c} big={big} />
                          </div>
                        </div>
                      ))}
                    {it.notes && <p className={`${big ? 'text-xl' : 'text-base'} font-semibold italic`} style={{ color: RED }}>Nota: {it.notes}</p>}
                  </li>
                ))}
              </ul>

              {/* Franja de timers: uno por cada platillo que se cocina */}
              {timed.length > 0 && o.status === 'en_preparacion' && (
                <div className="mt-4 grid gap-2 rounded-[12px] p-2" style={{ background: 'var(--brand-yellow)' }} aria-label="Timers de cocción">
                  {timed.map((it) => (
                    <TimerRow key={it.id} it={it} now={now} onStart={(m, l) => startTimer(it.id, m, l)} onDone={() => doneTimer(it.id)} onReset={() => resetTimer(it.id)} />
                  ))}
                </div>
              )}

              <div className={`mt-4 grid gap-2 ${big ? 'grid-cols-1' : o.paid ? 'grid-cols-[1fr_auto_auto]' : 'grid-cols-[1fr_auto]'}`}>
                {o.status === 'nuevo' && (
                  <button className={`btn btn-cta ${big ? 'min-h-[64px] text-2xl' : 'text-lg'}`} disabled={busyId === o.id} onClick={() => acceptOrder(o.id)}>
                    Aceptar y preparar
                  </button>
                )}
                {o.status === 'en_preparacion' && (
                  <button className={`btn btn-primary ${big ? 'min-h-[64px] text-2xl' : ''}`} disabled={busyId === o.id} onClick={() => markReady(o.id)}>
                    Marcar listo
                  </button>
                )}
                {o.status === 'listo' && (
                  <button className="btn btn-primary" disabled={busyId === o.id} onClick={() => markDelivered(o.id)}>
                    {isPlat ? 'Entregado al repartidor' : 'Marcar entregado'}
                  </button>
                )}
                {o.status === 'entregado' && (
                  <button className="btn btn-cta text-lg" disabled={busyId === o.id} onClick={() => setCollectId(o.id)}>
                    Cobrar {money(o.total)}
                  </button>
                )}
                {!big && o.paid && (
                  <button className="btn" disabled={busyId === o.id} onClick={() => reprint(o.id)}>
                    Ticket
                  </button>
                )}
                {!big && (
                  <button className="btn" disabled={busyId === o.id} onClick={() => setCancelId(o.id)}>
                    Cancelar
                  </button>
                )}
              </div>
            </article>
          );
        }),
        ])}
      </div>

      {printer.ticket}

      {collecting && (
        <CollectOrderModal
          order={{
            id: collecting.id,
            code: collecting.id.slice(0, 4).toUpperCase(),
            subtotal: collecting.subtotal,
            discount: collecting.discount,
            deliveryFee: collecting.delivery_fee,
            channelName: collecting.channel,
            channelCode: collecting.channel_code,
            commissionPct: collecting.commission_pct,
            customerName: collecting.customer_name,
            customerPhone: collecting.customer_phone,
            customerId: collecting.customer_id,
          }}
          onClose={() => setCollectId(null)}
          onDone={async (id) => {
            setCollectId(null);
            load();
            try {
              printer.print(await fetchOrderForTicket(id)); // el ticket se genera al cobrar
            } catch {
              setError('Se cobró, pero no se pudo abrir el ticket. Búscalo en Ventas.');
            }
          }}
        />
      )}

      {target && (
        <CancelOrderModal
          orderId={target.id}
          code={target.id.slice(0, 4).toUpperCase()}
          total={target.total}
          onClose={() => setCancelId(null)}
          onDone={() => {
            setCancelId(null);
            load();
          }}
        />
      )}
    </>
  );

  // ---------- Modo cocina: pantalla completa ----------
  if (kitchen) {
    return (
      <div className="fixed inset-0 z-[60] overflow-y-auto bg-[var(--paper)]">
        <div className="sticky top-0 z-10 flex items-center gap-3 bg-brand-black px-4 py-2 text-white">
          <span className="text-xl font-extrabold">COCINA</span>
          <span className="text-lg text-white/80">{orders.length} {orders.length === 1 ? 'pedido' : 'pedidos'}</span>
          {pendingOut > 0 && <span className="animate-pulse rounded-full bg-[var(--brand-red)] px-3 py-1 text-sm font-bold">¡Hay platillos por sacar!</span>}
          <div className="ml-auto flex items-center gap-2">
            {prefryButton}
            <button className="nav-link" aria-pressed={sound} onClick={() => chooseSound(!sound)}>
              {sound ? '🔔 Sonido' : '🔕 Silencio'}
            </button>
            <button className="nav-link" onClick={() => chooseKitchen(false)}>
              Salir
            </button>
          </div>
        </div>
        <p className="bg-black/85 px-4 pb-2 text-sm text-white/80">
          F1 · {FRYERS.F1.temp}° · {FRYERS.F1.max} · {FRYERS.F1.note} &nbsp;|&nbsp; F2 · {FRYERS.F2.temp}° · {FRYERS.F2.max}
        </p>
        <div className="grid gap-4 p-4">{body}</div>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Pedidos en curso</h1>
        <div className="flex flex-wrap items-center gap-2">
          {prefryButton}
          <button className="btn btn-cta" onClick={() => chooseKitchen(true)}>
            Modo cocina
          </button>
        </div>
      </div>
      <p className="text-sm text-[var(--muted)]">
        Aquí aparecen los pedidos que cobraste con la venta rápida apagada. Se actualiza solo cada 15 segundos. En &quot;Modo cocina&quot; verás las letras grandes y los timers de cocción.
      </p>
      {body}
    </div>
  );
}

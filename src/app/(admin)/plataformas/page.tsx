'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase/client';
import OrdersBoard from '@/components/OrdersBoard';
import PlatformHistory from '@/components/PlatformHistory';
import PlatformMenu from '@/components/PlatformMenu';
import PlatformAccounts from '@/components/PlatformAccounts';
import SuggestionsPanel from '@/components/SuggestionsPanel';
import PlatformImport from '@/components/PlatformImport';

type Tab = 'importar' | 'pedidos' | 'menu' | 'cuentas' | 'funciones';
type Flags = { board: boolean; alerts: boolean; menu: boolean };

const KEYS: Record<keyof Flags, string> = { board: 'feat_plat_board', alerts: 'feat_plat_alerts', menu: 'feat_plat_menu' };
const FEATURES: { id: keyof Flags; title: string; text: string }[] = [
  {
    id: 'board',
    title: 'Pedidos de apps',
    text: 'Pestaña con el tablero de Uber Eats, DiDi Food y Rappi, captura rápida con la app ya elegida e historial del día con cancelaciones.',
  },
  {
    id: 'alerts',
    title: 'Alerta de pedidos nuevos',
    text: 'Los pedidos de apps que captures entran como "Nuevo" y suena una alerta hasta que los aceptes. Apagado: entran directo a producción, como antes.',
  },
  {
    id: 'menu',
    title: 'Menú y disponibilidad',
    text: 'Precios por app, pausar platillos y combos, y avisos de insumos agotados que tú autorizas (Apagar / Ignorar). Apagado: el POS vende todo normal.',
  },
];
const CAPTURE = [
  { code: 'uber', label: 'Uber Eats' },
  { code: 'didi', label: 'DiDi Food' },
  { code: 'rappi', label: 'Rappi' },
];

/** Plataformas 1.0. Las funciones nuevas empiezan apagadas; se encienden en la pestaña Funciones. */
export default function PlataformasPage() {
  const [flags, setFlags] = useState<Flags>({ board: false, alerts: false, menu: false });
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('importar');
  const [pending, setPending] = useState(0); // sugerencias por autorizar
  const [version, setVersion] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  const loadFlags = useCallback(async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value').in('key', Object.values(KEYS));
    if (error) {
      setErr('No se pudieron leer las funciones. Revisa tu internet y que ya corriste la migración 021 en Supabase.');
      setLoaded(true);
      return;
    }
    const on = (k: string) => (data ?? []).find((r: any) => r.key === k)?.value === 'on';
    setFlags({ board: on(KEYS.board), alerts: on(KEYS.alerts), menu: on(KEYS.menu) });
    setLoaded(true);
  }, []);

  useEffect(() => {
    loadFlags();
  }, [loadFlags]);

  // Pestaña inicial: la del enlace si está disponible; si no, Cuentas por cobrar
  useEffect(() => {
    if (!loaded) return;
    const h = window.location.hash.replace('#', '') as Tab;
    if ((h === 'pedidos' && flags.board) || (h === 'menu' && flags.menu) || h === 'cuentas' || h === 'funciones' || h === 'importar') setTab(h);
    else setTab('importar');
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (t: Tab) => {
    setTab(t);
    history.replaceState(null, '', `#${t}`);
  };

  async function toggle(id: keyof Flags) {
    const next = !flags[id];
    setFlags((f) => ({ ...f, [id]: next }));
    const { error } = await supabase.from('app_settings').upsert({ key: KEYS[id], value: next ? 'on' : 'off' }, { onConflict: 'key' });
    if (error) {
      setErr('No se pudo guardar el cambio.');
      loadFlags();
    } else setErr(null);
  }

  const tabs: [Tab, string][] = [
    ['importar', 'Importar pedidos'],
    ...(flags.board ? ([['pedidos', 'Pedidos']] as [Tab, string][]) : []),
    ...(flags.menu ? ([['menu', `Menú y disponibilidad${pending ? ` (${pending})` : ''}`]] as [Tab, string][]) : []),
    ['cuentas', 'Cuentas por cobrar'],
    ['funciones', 'Funciones'],
  ];

  if (!loaded) return <p className="text-[var(--muted)]">Cargando…</p>;

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Plataformas</h1>

      {err && (
        <p className="card" role="alert" style={{ color: '#B42318', borderColor: '#B42318' }}>
          {err}
        </p>
      )}

      {/* Avisos de insumos agotados: solo pasa algo cuando tú oprimes Apagar / Reactivar / Ignorar */}
      {flags.menu && <SuggestionsPanel onCount={setPending} onChanged={() => setVersion((v) => v + 1)} />}

      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Plataformas">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} aria-pressed={tab === id} className="btn btn-pay px-3 text-sm" style={{ minHeight: 44 }} onClick={() => choose(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'importar' && <PlatformImport />}

      {tab === 'pedidos' && flags.board && (
        <>
          <section className="card">
            <p className="text-sm font-semibold">Capturar un pedido de una app</p>
            <p className="text-xs text-[var(--muted)]">
              Cuando llegue un pedido a la tablet de la app, captúralo aquí y síguelo hasta que lo recoja el repartidor.
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {CAPTURE.map((c) => (
                <Link key={c.code} href={`/terminal?canal=${c.code}`} className="btn btn-primary px-2 text-center text-sm" style={{ minHeight: 48 }}>
                  + {c.label}
                </Link>
              ))}
            </div>
          </section>
          <OrdersBoard platformsOnly />
          <PlatformHistory />
        </>
      )}
      {tab === 'menu' && flags.menu && <PlatformMenu key={version} />}
      {tab === 'cuentas' && <PlatformAccounts />}

      {tab === 'funciones' && (
        <section className="grid gap-2">
          <p className="text-sm text-[var(--muted)]">
            Estas funciones empiezan apagadas. Enciéndelas cuando quieras. El POS no está conectado a Uber Eats, DiDi Food ni Rappi:
            nunca cambia nada en ellas por su cuenta.
          </p>
          {FEATURES.map((f) => (
            <div key={f.id} className="card flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{f.title}</p>
                <p className="text-sm text-[var(--muted)]">{f.text}</p>
              </div>
              <button className="btn btn-pay shrink-0 px-3 text-sm" style={{ minHeight: 44 }} aria-pressed={flags[f.id]} onClick={() => toggle(f.id)}>
                {flags[f.id] ? 'Encendida' : 'Apagada'}
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

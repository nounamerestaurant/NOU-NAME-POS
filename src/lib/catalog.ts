import { supabase } from '@/lib/supabase/client';
import { db } from '@/lib/offline/db';
import { isPlatformChannel } from '@/lib/channels';
import type { Catalog, Combo, Modifier, Product, Variant } from '@/types/pos';

type ModRow = { id: string; name: string; color: string | null; sort_order: number; is_active: boolean };

async function fetchCatalog(): Promise<Catalog> {
  const [cats, prods, chans, groups, settings, comboRows] = await Promise.all([
    supabase.from('categories').select('id,name,sort_order').eq('is_active', true).order('sort_order'),
    supabase
      .from('products')
      .select(
        'id,category_id,name,description,sort_order,' +
          'product_variants(id,name,base_price,included_salsas,included_dips,sort_order,is_active,paused,' +
          'variant_channel_prices(channel_id,price))'
      )
      .eq('is_active', true)
      .order('sort_order'),
    supabase.from('sales_channels').select('id,code,name,commission_pct,is_delivery').order('sort_order'),
    supabase.from('modifier_groups').select('kind,modifiers(id,name,color,sort_order,is_active)'),
    supabase.from('app_settings').select('key,value'),
    supabase
      .from('combos')
      .select(
        'id,name,description,price,sort_order,only_direct,app_price,paused,' +
          'combo_slots(id,label,quantity,included_salsas,included_dips,sort_order,' +
          'combo_slot_options(variant_id,price_delta))'
      )
      .eq('is_active', true)
      .order('sort_order'),
  ]);

  for (const r of [cats, prods, chans, groups, settings, comboRows]) if (r.error) throw r.error;

  // Funciones de Plataformas: empiezan apagadas y se encienden en Plataformas → Funciones
  const flag = (k: string) => ((settings.data ?? []) as any[]).find((s) => s.key === k)?.value === 'on';
  const features = { board: flag('feat_plat_board'), alerts: flag('feat_plat_alerts'), menu: flag('feat_plat_menu') };

  const pickMods = (kind: string): Modifier[] => {
    const g = (groups.data ?? []).find((x: any) => x.kind === kind) as any;
    const rows: ModRow[] = g?.modifiers ?? [];
    return rows
      .filter((m) => m.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(({ id, name, color }) => ({ id, name, color }));
  };

  const setting = (key: string, fallback: number) =>
    Number((settings.data ?? []).find((s: any) => s.key === key)?.value ?? fallback);

  const products: Product[] = (prods.data ?? []).map((p: any) => ({
    id: p.id,
    category_id: p.category_id,
    name: p.name,
    description: p.description,
    variants: (p.product_variants ?? [])
      .filter((v: any) => v.is_active)
      .sort((a: any, b: any) => a.sort_order - b.sort_order)
      .map(
        (v: any): Variant => ({
          id: v.id,
          name: v.name,
          base_price: Number(v.base_price),
          included_salsas: v.included_salsas,
          included_dips: v.included_dips,
          // Solo se bloquea lo que TÚ pausaste (nunca se pausa solo). Con la función apagada, todo se vende normal.
          unavailable: features.menu && v.paused ? 'Pausado' : null,
          channelPrices: Object.fromEntries(
            (v.variant_channel_prices ?? []).map((cp: any) => [cp.channel_id, Number(cp.price)])
          ),
        })
      ),
  }));

  // Índice variante -> (producto, variante) para armar los huecos de cada combo
  const variantIndex = new Map<string, { productName: string; variant: Variant }>();
  for (const p of products) for (const v of p.variants) variantIndex.set(v.id, { productName: p.name, variant: v });

  const platformIds = (chans.data ?? []).filter((ch: any) => isPlatformChannel(ch)).map((ch: any) => ch.id as string);

  const combos: Combo[] = (comboRows.data ?? []).map((c: any) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    price: Number(c.price),
    only_direct: !!c.only_direct,
    channelPrices:
      c.app_price != null
        ? Object.fromEntries(platformIds.map((id) => [id, Number(c.app_price)]))
        : {},
    slots: (c.combo_slots ?? [])
      .sort((a: any, b: any) => a.sort_order - b.sort_order)
      .map((s: any) => ({
        id: s.id,
        label: s.label,
        quantity: s.quantity,
        included_salsas: s.included_salsas,
        included_dips: s.included_dips,
        options: (s.combo_slot_options ?? [])
          .map((o: any) => {
            const hit = variantIndex.get(o.variant_id);
            return hit && { ...hit, price_delta: Number(o.price_delta) };
          })
          .filter(Boolean),
      }))
      .filter((s: any) => s.options.length > 0),
  }));

  // Un combo no se puede vender si está pausado o si algún hueco se quedó sin opciones disponibles
  for (const c of combos) {
    const blockedSlot = c.slots.find((s) => s.options.every((o) => o.variant.unavailable));
    const raw = (comboRows.data ?? []).find((x: any) => x.id === c.id) as any;
    c.unavailable = !features.menu ? null : raw?.paused ? 'Pausado' : blockedSlot ? `Sin opciones: ${blockedSlot.label}` : null;
  }

  return {
    features,
    categories: (cats.data ?? []).map((c: any) => ({ id: c.id, name: c.name })),
    products,
    combos,
    channels: (chans.data ?? []).map((c: any) => ({ ...c, commission_pct: Number(c.commission_pct) })),
    salsas: pickMods('salsa'),
    dips: pickMods('dip'),
    extras: { salsa: setting('extra_salsa_price', 15), dip: setting('extra_dip_price', 15) },
  };
}

/** Intenta online; si falla, usa la última copia guardada en el dispositivo. */
export async function loadCatalog(): Promise<Catalog> {
  try {
    const catalog = await fetchCatalog();
    await db.kv.put({ key: 'catalog', value: catalog });
    return catalog;
  } catch (err) {
    const cached = await db.kv.get('catalog');
    if (cached) {
      const c = cached.value as Catalog;
      return { ...c, combos: c.combos ?? [] }; // copias guardadas antes de los combos
    }
    throw err;
  }
}

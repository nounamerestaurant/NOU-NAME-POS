'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { computeSuggestions, type Suggestion } from '@/lib/platformSuggestions';

/** Avisos de "pausar / reactivar" por insumos: solo pasa algo cuando tú oprimes Apagar, Reactivar o Ignorar. */
export default function SuggestionsPanel({ onChanged, onCount }: { onChanged?: () => void; onCount?: (n: number) => void }) {
  const [list, setList] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [i, r, v] = await Promise.all([
      supabase.from('ingredients').select('id,name,out_of_stock,suggestion_ignored').eq('is_active', true),
      supabase.from('recipe_items').select('variant_id,ingredient_id'),
      supabase.from('product_variants').select('id,name,paused,paused_reason,products(name)').eq('is_active', true),
    ]);
    if (i.error || r.error || v.error) return; // sin migración 021 o sin internet: no se muestra nada
    const sugs = computeSuggestions(
      ((i.data ?? []) as any[]).map((x) => ({ id: x.id, name: x.name, out: !!x.out_of_stock, ignored: !!x.suggestion_ignored })),
      (r.data ?? []) as any[],
      ((v.data ?? []) as any[]).map((x) => ({ id: x.id, label: `${x.products?.name ?? ''} ${x.name}`.trim(), paused: !!x.paused, reason: x.paused_reason }))
    );
    setList(sugs);
    onCount?.(sugs.length);
  }, [onCount]);

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  async function run(key: string, op: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(key);
    setError(null);
    const { error } = await op();
    setBusy(null);
    if (error) return setError('No se pudo guardar. Revisa tu conexión.');
    await load();
    onChanged?.();
  }

  if (list.length === 0) return null;

  return (
    <section className="grid gap-2" aria-label="Sugerencias de disponibilidad">
      {list.map((s) => {
        const key = `${s.kind}-${s.ingredientId}`;
        const pausar = s.kind === 'pausar';
        return (
          <div key={key} className="card" style={{ borderColor: pausar ? '#B42318' : '#1E5B2A', borderWidth: 2 }}>
            <p className="font-semibold">
              {pausar ? `Se agotó ${s.ingredient}` : `Volvió a haber ${s.ingredient}`}
            </p>
            <p className="text-sm text-[var(--muted)]">
              {pausar ? 'Platillos que lo usan: ' : 'Platillos pausados por ese insumo: '}
              {s.labels.join(' · ')}
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {pausar
                ? 'No se pausa nada hasta que lo autorices. Apagar solo los bloquea en el POS; en Uber Eats, DiDi y Rappi tienes que pausarlos tú.'
                : 'Siguen pausados hasta que los reactives.'}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                className="btn btn-cta"
                disabled={busy === key}
                onClick={() =>
                  run(key, () =>
                    pausar
                      ? supabase.from('product_variants').update({ paused: true, paused_reason: s.ingredient }).in('id', s.variantIds)
                      : supabase.from('product_variants').update({ paused: false, paused_reason: null }).in('id', s.variantIds)
                  )
                }
              >
                {pausar ? `Apagar ${s.variantIds.length}` : `Reactivar ${s.variantIds.length}`}
              </button>
              <button
                className="btn"
                disabled={busy === key}
                onClick={() =>
                  run(key, () =>
                    pausar
                      ? supabase.from('ingredients').update({ suggestion_ignored: true }).eq('id', s.ingredientId)
                      : supabase.from('product_variants').update({ paused_reason: null }).in('id', s.variantIds)
                  )
                }
              >
                Ignorar
              </button>
            </div>
          </div>
        );
      })}
      {error && (
        <p role="alert" className="text-sm" style={{ color: '#B42318' }}>
          {error}
        </p>
      )}
    </section>
  );
}

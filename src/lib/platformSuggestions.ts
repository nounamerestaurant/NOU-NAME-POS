/** Sugerencias de pausa: el POS avisa, pero nunca pausa nada sin que tú lo autorices. */
export type SugIng = { id: string; name: string; out: boolean; ignored: boolean };
export type SugVar = { id: string; label: string; paused: boolean; reason: string | null };
export type Suggestion = {
  kind: 'pausar' | 'reactivar';
  ingredientId: string;
  ingredient: string;
  variantIds: string[];
  labels: string[];
};

export function computeSuggestions(ings: SugIng[], recipes: { variant_id: string; ingredient_id: string }[], vars: SugVar[]): Suggestion[] {
  const out: Suggestion[] = [];
  for (const i of ings) {
    const used = new Set(recipes.filter((r) => r.ingredient_id === i.id).map((r) => r.variant_id));
    if (i.out && !i.ignored) {
      const list = vars.filter((v) => used.has(v.id) && !v.paused);
      if (list.length) out.push({ kind: 'pausar', ingredientId: i.id, ingredient: i.name, variantIds: list.map((v) => v.id), labels: list.map((v) => v.label) });
    }
    if (!i.out) {
      const list = vars.filter((v) => v.paused && v.reason === i.name);
      if (list.length) out.push({ kind: 'reactivar', ingredientId: i.id, ingredient: i.name, variantIds: list.map((v) => v.id), labels: list.map((v) => v.label) });
    }
  }
  return out;
}

/**
 * Lee el texto de un pedido de Uber Eats / DiDi Food / Rappi (pegado o sacado de una captura con OCR)
 * y lo convierte en un borrador con los productos, salsas y dips de TU menú.
 * Funciona por vocabulario: reconoce cada renglón comparándolo con tu menú y con los nombres que ya aprendió
 * de cada app ("alias"), así que no depende de cómo se acomode la pantalla.
 */
export type PlatformCode = 'uber' | 'didi' | 'rappi';

export type VocabVariant = { id: string; productName: string; variantName: string; label: string; single: boolean };
export type Vocab = {
  variants: VocabVariant[];
  combos: { id: string; name: string }[];
  salsas: { id: string; name: string }[];
  dips: { id: string; name: string }[];
  aliases: { platform: string; alias: string; kind: 'variant' | 'combo' | 'salsa' | 'dip' | 'ignore'; targetId: string | null }[];
};

export type Target = { type: 'variant' | 'combo' | 'salsa' | 'dip' | 'ignore'; id: string | null; label: string; score: number };
export type Confidence = 'alta' | 'dudosa' | 'ninguna';
export type ParsedMod = { raw: string; qty: number; target: Target | null; candidates: Target[]; confidence: Confidence; key: string };
export type ParsedItem = { raw: string; qty: number; target: Target | null; candidates: Target[]; confidence: Confidence; key: string; mods: ParsedMod[] };
export type ParsedOrder = {
  platform: PlatformCode | null;
  externalRef: string | null;
  customerName: string | null;
  createdAt: string | null; // ISO
  listTotal: number | null; // subtotal a precio de lista que muestra la app (para compararlo con el del POS)
  items: ParsedItem[];
  warnings: string[];
};

// ---------- normalización ----------
const STOP = new Set(['de', 'la', 'el', 'los', 'las', 'con', 'y', 'a', 'en', 'tu', 'tus', 'elige', 'un', 'una', 'del', 'mx', 'mxn', 'x']);

export function normText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d+(?:[.,]\d+)?)\s*kg\b/g, (_, n) => String(Math.round(parseFloat(String(n).replace(',', '.')) * 1000)))
    .replace(/(\d+)\s*(?:gr|g|gramos)\b/g, '$1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stem(t: string): string {
  if (t.length > 5 && t.endsWith('es')) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

export function toks(s: string): string[] {
  return normText(s)
    .split(' ')
    .filter((t) => t && !STOP.has(t))
    .map(stem);
}
const hasDigit = (t: string) => /\d/.test(t);

function lev(a: string, b: string): number {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
const tokEq = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && lev(a, b) <= 1);

/** Qué tanto se parece el texto del renglón a un nombre del menú (1 = todas sus palabras están) */
function score(q: string[], cand: string[]): number {
  const words = cand.filter((t) => !hasDigit(t));
  const nums = cand.filter(hasDigit);
  if (words.length === 0) return 0;
  const wHit = words.filter((w) => q.some((t) => tokEq(t, w))).length;
  const nHit = nums.filter((n) => q.includes(n)).length;
  const recall = wHit / words.length;
  if (wHit === 0) return 0;
  const unmatchedCand = cand.length - wHit - nHit;
  const unmatchedQ = q.filter((t) => !cand.some((c) => tokEq(t, c))).length;
  const exact = q.length === cand.length && unmatchedCand === 0 && unmatchedQ === 0 ? 0.1 : 0; // mismo conjunto de palabras
  return recall + 0.15 * nHit + exact - 0.02 * unmatchedCand - 0.02 * Math.min(5, unmatchedQ);
}

type Pool = { type: 'variant' | 'combo' | 'salsa' | 'dip'; id: string; label: string; t: string[] }[];

function buildPools(v: Vocab) {
  const items: Pool = [
    ...v.variants.flatMap((x) => {
      const full = { type: 'variant' as const, id: x.id, label: x.label, t: toks(x.label) };
      return x.single ? [full, { ...full, t: toks(x.productName) }] : [full];
    }),
    ...v.combos.map((c) => ({ type: 'combo' as const, id: c.id, label: c.name, t: toks(c.name) })),
  ];
  const salsas: Pool = v.salsas.map((s) => ({ type: 'salsa', id: s.id, label: s.name, t: toks(s.name) }));
  const dips: Pool = v.dips.map((s) => ({ type: 'dip', id: s.id, label: s.name, t: toks(s.name) }));
  return { items, salsas, dips };
}

function rank(q: string[], pool: Pool, bonus = 0): Target[] {
  const best = new Map<string, Target>();
  for (const c of pool) {
    const sc = score(q, c.t) + (score(q, c.t) > 0 ? bonus : 0);
    if (sc <= 0.4) continue;
    const key = `${c.type}:${c.id}`;
    if (!best.has(key) || best.get(key)!.score < sc) best.set(key, { type: c.type, id: c.id, label: c.label, score: sc });
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

function decide(cands: Target[]): { target: Target | null; confidence: Confidence } {
  if (cands.length === 0) return { target: null, confidence: 'ninguna' };
  const [a, b] = cands;
  const sameName = !!b && normText(a.label) === normText(b.label) && a.type !== b.type && ['salsa', 'dip'].includes(a.type) && ['salsa', 'dip'].includes(b.type);
  const unique = !b || sameName || a.score - b.score >= 0.03 || (a.type === b.type && a.id === b.id);
  if (a.score >= 0.9 && unique) return { target: a, confidence: 'alta' };
  return { target: a, confidence: 'dudosa' };
}

// ---------- lectura de líneas ----------
const IGNORE = /(pedidos|articulo|total|oferta|ajuste|cuota|entregad|calific|tarde|cargos|comision|ganancia|precio|usuario|cubiertos|cancelar|productos y notas|historial|buscar|metodo|finalizado|tienda|cerrada|propina|envio|descuento|impuesto|servicio|marketing|repartidor|recoleccion|ventas)/;
const HEADING = /^(elige|escoge|selecciona|salsas?$|dips?$|aderezos?$|extras?$|complementos?$|bebidas?$)/;

function cleanLine(raw: string) {
  let t = raw.replace(/@/g, '0');
  const amounts: number[] = [];
  t = t.replace(/(?:MXN|MX\$?|\$)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi, (_, n) => {
    amounts.push(parseFloat(String(n).replace(/,/g, '')));
    return ' ';
  });
  t = t.replace(/[|¦—–_©®⋮•·«»“”"=\\]+/g, ' ').replace(/\s+/g, ' ').trim();
  const positivePrice = amounts.some((a) => a > 0);
  const m = t.match(/^[^\d]{0,5}?(\d{1,2})\s*(?:[x×*%]\s*|\s+)(.+)$/i);
  return { qty: m ? parseInt(m[1], 10) : null, text: (m ? m[2] : t).trim(), positivePrice };
}

const MONTHS: Record<string, number> = { ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5, jul: 6, ago: 7, sep: 8, oct: 9, nov: 10, dic: 11 };

export function parseDate(text: string, now = new Date()): string | null {
  const m = normText(text.replace(/\./g, '')).match(/(\d{1,2}) (?:de )?(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\w* (?:(?:de )?(\d{4}) )?(\d{1,2})(?: (\d{2}))? ?([ap]) ?m\b/);
  if (!m) return null;
  let year = m[3] ? parseInt(m[3], 10) : now.getFullYear();
  let h = parseInt(m[4], 10) % 12;
  if (m[6] === 'p') h += 12;
  const d = new Date(year, MONTHS[m[2]], parseInt(m[1], 10), h, m[5] ? parseInt(m[5], 10) : 0);
  if (!m[3] && d.getTime() > now.getTime() + 86400000) d.setFullYear(year - 1);
  return d.toISOString();
}

export function detectPlatform(text: string): PlatformCode | null {
  const n = normText(text);
  if (/\bdidi\b|productos y notas|cargos de didi/.test(n)) return 'didi';
  if (/\bubereats\b|\buber\b|cuota de servicio de marketing|oferta especial|\belige (tu|tus)\b/.test(n)) return 'uber';
  if (/\brappi\b/.test(n)) return 'rappi';
  return null;
}

export function parsePlatformText(text: string, vocab: Vocab, opts: { platform?: PlatformCode | null; now?: Date } = {}): ParsedOrder {
  const platform = opts.platform ?? detectPlatform(text);
  const pools = buildPools(vocab);
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const warnings: string[] = [];

  // Encabezado
  let externalRef: string | null = null;
  let customerName: string | null = null;
  const head = lines.slice(0, 25);
  if (platform !== 'didi') {
    for (const l of head) {
      const m = l.match(/^[^A-Za-z0-9]*([A-Za-zÁÉÍÓÚÑáéíóúñ][A-Za-zÁÉÍÓÚÑáéíóúñ .'-]{1,30}?)\s*[•·+*]\s*([0-9A-Z]{4,6})\b/);
      if (m && !/uber|merchant|order/i.test(m[1])) {
        customerName = m[1].trim().replace(/^[xX×]\s+/, '');
        externalRef = /^[0-9AFO]{5}$/.test(m[2]) ? m[2].replace(/O/g, '0') : m[2];
        break;
      }
    }
  }
  if (!externalRef) {
    const m = text.match(/#\s*(\d{1,4})\b/);
    if (m) externalRef = `#${m[1]}`;
  }
  const createdAt = parseDate(text, opts.now);

  // Zona de artículos
  const nl = lines.map(normText);
  let start = nl.findIndex((l) => /articulos?\b/.test(l) || /productos y notas/.test(l));
  let end = nl.findIndex((l, i) => i > start && /^(subtotal|precio total del producto|ganancias totales|cargos de didi)/.test(l));
  const bounded = start >= 0 && end > start;
  if (!bounded) {
    start = -1;
    end = lines.length;
    warnings.push('No pude ubicar dónde empiezan y terminan los artículos; revisa el borrador con cuidado.');
  }

  const items: ParsedItem[] = [];
  let group: 'salsa' | 'dip' | null = null;
  const ids = (n: number) => `${Date.now().toString(36)}-${n}`;
  const aliasOf = (n: string) => vocab.aliases.find((a) => a.platform === platform && a.alias === n) ?? vocab.aliases.find((a) => a.alias === n && a.platform === '*');

  for (let i = start + 1; i < end; i++) {
    const c = cleanLine(lines[i]);
    const n = normText(c.text);
    if (!n) continue;
    if (HEADING.test(n)) {
      group = /dip|aderezo/.test(n) ? 'dip' : 'salsa';
      continue;
    }
    if (c.qty === null) continue; // los renglones de pedido siempre empiezan con la cantidad
    if (IGNORE.test(n) && !pools.items.some((p) => score(toks(c.text), p.t) >= 0.9)) continue;
    if (!/[a-z]{3,}/.test(n)) continue; // sin palabras reales (horas, números, íconos)

    const q = toks(c.text);
    if (q.length === 0) continue;
    const key = normText(c.text).split(' ').map(stem).join(' ');

    // 1) Alias aprendido
    const al = aliasOf(key);
    let cands: Target[] = [];
    if (al) {
      if (al.kind === 'ignore') continue;
      const label = [...vocab.variants.map((v) => [v.id, v.label]), ...vocab.combos.map((x) => [x.id, x.name]), ...vocab.salsas.map((x) => [x.id, x.name]), ...vocab.dips.map((x) => [x.id, x.name])].find(
        ([id]) => id === al.targetId
      )?.[1];
      cands = [{ type: al.kind, id: al.targetId, label: String(label ?? c.text), score: 1.5 }];
    } else {
      // 2) Parecido con el menú. Con precio positivo es un platillo; con $0 y bajo un "Elige…" es salsa o dip.
      const itemCands = rank(q, pools.items, c.positivePrice ? 0.05 : 0);
      const modPrefer: 'salsa' | 'dip' = group ?? 'salsa';
      const modCands = [
        ...rank(q, modPrefer === 'dip' ? pools.dips : pools.salsas, group && !c.positivePrice ? 0.05 : 0),
        ...rank(q, modPrefer === 'dip' ? pools.salsas : pools.dips, 0),
      ].sort((a, b) => b.score - a.score);
      cands = [...itemCands, ...modCands].sort((a, b) => b.score - a.score).slice(0, 4);
    }

    const { target, confidence } = decide(cands);
    const isMod = target ? target.type === 'salsa' || target.type === 'dip' : !!group && !c.positivePrice;
    // Un renglón que no reconozco solo cuenta si parece de verdad un artículo (con precio) o una salsa dentro de un grupo "Elige…"
    if (!target) {
      if (!bounded) continue;
      if (isMod ? c.qty > 9 : !c.positivePrice) continue;
    }

    if (isMod) {
      const last = items[items.length - 1];
      const mod: ParsedMod = { raw: c.text, qty: c.qty, target, candidates: cands.filter((x) => x.type === 'salsa' || x.type === 'dip'), confidence, key };
      if (last) last.mods.push(mod);
      else warnings.push(`"${c.text}" parece una salsa o dip pero no encontré a qué platillo pertenece.`);
    } else {
      items.push({ raw: c.text, qty: c.qty, target, candidates: cands.filter((x) => x.type === 'variant' || x.type === 'combo'), confidence, key, mods: [] });
      group = null;
    }
  }

  if (items.length === 0) warnings.push('No encontré ningún platillo en el texto.');
  void ids;

  // Subtotal a precio de lista que dice la app
  let listTotal: number | null = null;
  for (let i = 0; i < lines.length && listTotal === null; i++) {
    if (/^subtotal\b/.test(nl[i]) || /precio total del producto/.test(nl[i])) {
      const m = lines[i].replace(/@/g, '0').match(/(\d[\d,]*\.\d{2})/);
      if (m) listTotal = parseFloat(m[1].replace(/,/g, ''));
    }
  }
  return { platform, externalRef, customerName, createdAt, listTotal, items, warnings };
}

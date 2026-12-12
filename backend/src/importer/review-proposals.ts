import { parseAdultName } from '../metadata/porndb-match';

/**
 * « À vérifier » : pour chaque release, la proposition de fiche (parmi celles déjà trouvées par la recherche) qui correspond VRAIMENT à son titre.
 * Rien n'est envoyé sur cette base : la liste est montrée au staff, qui coche ce qui est juste. Une proposition n'existe que si
 *  - le titre est le même (accents, ponctuation, article, « & » / « and », chiffres romains ignorés) ou presque (même mots à 85 %) ;
 *  - les NUMÉROS sont identiques (« Titre 2 » n'est jamais « Titre ») ;
 *  - l'année est cohérente (un an d'écart ; trois si le studio du nom est celui de la fiche) ;
 *  - une seule fiche répond, nettement mieux que les autres.
 */
export interface ReviewSuggestion { id: string; title: string; subtitle?: string; thumbnail?: string | null }
export interface Proposal { suggestion: ReviewSuggestion; score: number; level: 'exact' | 'probable'; year: number | null }

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' };
const ARTICLES = new Set(['the', 'a', 'an', 'le', 'la', 'les', 'l', 'un', 'une', 'des']);
const flat = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const isNum = (t: string) => /^\d+$/.test(t);

export function titleTokens(s: unknown): string[] {
  const t = String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map((w) => ROMAN[w] ?? w);
  while (t.length > 1 && ARTICLES.has(t[0])) t.shift();
  return t;
}

/** Part des mots communs (coefficient de Dice, doublons comptés). */
function dice(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const pool = new Map<string, number>();
  for (const w of b) pool.set(w, (pool.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of a) { const n = pool.get(w) ?? 0; if (n > 0) { common++; pool.set(w, n - 1); } }
  return (2 * common) / (a.length + b.length);
}

const yearOf = (subtitle?: string): number | null => {
  const m = [...String(subtitle ?? '').matchAll(/\b((?:19|20)\d{2})\b/g)];
  return m.length ? Number(m[m.length - 1][1]) : null;
};

export function bestProposal(d: { title?: string | null; year?: number | string | null; suggestions?: ReviewSuggestion[] | null }, releaseName: string): Proposal | null {
  const want = titleTokens(d.title);
  if (want.length === 0) return null;
  const year = Number(d.year) > 1900 ? Number(d.year) : null;
  const studio = parseAdultName(releaseName).studio;
  const scored: { s: ReviewSuggestion; sim: number; score: number; y: number | null; gap: number }[] = [];
  for (const s of d.suggestions ?? []) {
    if (!s?.id || String(s.id).startsWith('studio:')) continue;
    const got = titleTokens(s.title);
    if (got.length === 0) continue;
    // Le nom du studio est parfois écrit devant le titre dans la release (« Raven.Productions.Titre ») : on essaie aussi sans lui.
    const wants = [want];
    for (const part of String(s.subtitle ?? '').split('·').map((x) => titleTokens(x))) {
      if (part.length && part.length < want.length && part.every((w, i) => want[i] === w)) wants.push(want.slice(part.length));
    }
    let sim = 0, w = want;
    for (const cand of wants) { const v = dice(cand, got); if (v > sim) { sim = v; w = cand; } }
    if (sim < 0.85) continue;
    if (w.filter(isNum).join(',') !== got.filter(isNum).join(',')) continue; // « 2 » n'est pas « 3 », ni « Part 1 » le film entier
    const y = yearOf(s.subtitle);
    const studioHit = !!studio && flat(studio).length >= 3 && flat(s.subtitle).includes(flat(studio));
    const gap = year && y ? Math.abs(y - year) : 0;
    if (gap > (studioHit ? 3 : 1)) continue;
    scored.push({ s, sim, y, gap, score: sim + (year && y && gap === 0 ? 0.05 : 0) + (studioHit ? 0.05 : 0) });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) return null;
  if (scored[1] && best.score - scored[1].score < 0.1) return null; // deux fiches possibles : à toi de choisir
  return { suggestion: best.s, score: Math.round(best.score * 100) / 100, level: best.sim === 1 && best.gap <= 1 ? 'exact' : 'probable', year: best.y };
}

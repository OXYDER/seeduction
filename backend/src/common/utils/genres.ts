/**
 * Les genres viennent de plusieurs sources (TMDB en français ou en anglais, TVmaze, saisie à la main) : « Science-Fiction », « Science-fiction » et « Sci-Fi & Fantasy »
 * désignent la même chose. Ici, chaque écriture est ramenée à un nom unique, pour que le catalogue n'affiche chaque genre qu'une fois, avec le bon compte.
 */

/** Forme de comparaison : sans accents, sans majuscules, sans ponctuation. */
export const genreKey = (raw: string): string =>
  raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Clé de comparaison → nom affiché (deux noms quand la source regroupe deux genres : « Sci-Fi & Fantasy »). */
const ALIASES: Record<string, string[]> = {};
const alias = (names: string[], ...writings: string[]) => { for (const w of [...writings, ...(names.length === 1 ? names : [])]) ALIASES[genreKey(w)] = names; };
alias(['Action']);
alias(['Aventure'], 'adventure');
alias(['Action', 'Aventure'], 'action and adventure', 'action et aventure', 'action aventure');
alias(['Animation'], 'anime', 'animated');
alias(['Biographie'], 'biography', 'biopic', 'biographique');
alias(['Comédie'], 'comedy', 'comedie');
alias(['Crime'], 'policier', 'criminel');
alias(['Documentaire'], 'documentary', 'docu');
alias(['Drame'], 'drama', 'dramatique');
alias(['Familial'], 'family', 'famille');
alias(['Fantastique'], 'fantasy', 'fantaisie');
alias(['Science-fiction'], 'science fiction', 'sci fi', 'scifi', 'sf');
alias(['Science-fiction', 'Fantastique'], 'sci fi and fantasy', 'science fiction and fantastique', 'science fiction et fantastique', 'science fiction fantastique');
alias(['Guerre'], 'war');
alias(['Guerre', 'Politique'], 'war and politics', 'guerre et politique', 'war politics');
alias(['Politique'], 'politics');
alias(['Histoire'], 'history', 'historique');
alias(['Horreur'], 'horror', 'epouvante', 'epouvante horreur');
alias(['Jeunesse'], 'kids', 'children', 'enfants');
alias(['Musique'], 'music', 'musical', 'comedie musicale');
alias(['Mystère'], 'mystery');
alias(['Romance'], 'romantic', 'romantique');
alias(['Sport'], 'sports');
alias(['Téléfilm'], 'tv movie', 'telefilm');
alias(['Téléréalité'], 'reality', 'reality tv', 'tele realite');
alias(['Thriller'], 'suspense');
alias(['Western']);
alias(['Actualités'], 'news');
alias(['Feuilleton'], 'soap');
alias(['Talk-show'], 'talk', 'talk show');
alias(['Court métrage'], 'short');

/** Le ou les noms d'affichage d'un genre écrit n'importe comment ; vide si le genre est vide. */
export function canonicalGenres(raw: string): string[] {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const key = genreKey(text);
  if (!key) return [];
  return ALIASES[key] ?? [text.charAt(0).toUpperCase() + text.slice(1)];
}

/** Les genres d'une fiche, unifiés et sans répétition (l'ordre d'origine est gardé). */
export function cleanGenres(list: unknown, max = 6): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    for (const name of canonicalGenres(String(raw))) {
      const key = genreKey(name);
      if (!seen.has(key)) { seen.add(key); out.push(name); }
    }
  }
  return out.slice(0, max);
}

export interface GenreCount { name: string; n: number; variants: string[] }

/**
 * Compte les CONTENUS (pas les releases) par genre unifié : un contenu compte une fois dans un genre dès qu'une de ses releases le porte.
 * `variants` liste les écritures d'origine : la liste d'un genre les cherche toutes, elle contient donc exactement les contenus comptés.
 */
export function countGenres(rows: { grp: string; genres: string[] | null }[]): GenreCount[] {
  const byKey = new Map<string, { names: Map<string, number>; groups: Set<string>; variants: Set<string> }>();
  for (const r of rows) {
    for (const raw of r.genres ?? []) {
      for (const name of canonicalGenres(raw)) {
        const key = genreKey(name);
        let e = byKey.get(key);
        if (!e) byKey.set(key, (e = { names: new Map(), groups: new Set(), variants: new Set() }));
        e.names.set(name, (e.names.get(name) ?? 0) + 1);
        e.groups.add(r.grp);
        e.variants.add(raw);
      }
    }
  }
  return [...byKey.values()]
    .map((e) => ({ name: [...e.names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0], n: e.groups.size, variants: [...e.variants] }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'fr'));
}

/** Les genres d'une fiche (ses entités « GENRE »), tels qu'on les recopie sur le torrent : c'est là que le catalogue les compte et les filtre. */
export const ficheGenres = (entities: { type: string; name: string }[]): string[] =>
  [...new Set(entities.filter((e) => e.type === 'GENRE').map((e) => e.name.trim()).filter(Boolean))].slice(0, 8);

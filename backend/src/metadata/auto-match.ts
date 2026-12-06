import { looseKey } from './title-search';

/**
 * Correspondance automatique d'une release avec une fiche (import automatique). TMDB d'abord ; si rien n'est trouvé, d'autres sources gratuites prennent le relais,
 * toujours avec la même prudence : le titre doit être IDENTIQUE (à l'article et au pluriel près) et l'année compatible. Une fiche douteuse est pire que pas de fiche.
 */
export interface AutoMatch {
  /** Identifiant de fiche : celui de TMDB (sans préfixe), ou « tvm:… » / « imdb:tt… » / « mal:… » quand seule une autre source connaît l'œuvre. */
  id: string;
  genreIds: number[];
  title: string;
  year?: string;
  originalLanguage?: string;
  via: 'tmdb' | 'imdb' | 'tvmaze' | 'jikan';
}

const yearNum = (d: unknown): number | undefined => (/^\d{4}/.test(String(d ?? '')) ? Number(String(d).slice(0, 4)) : undefined);

/**
 * Parmi des candidats au même titre : ceux dont l'année est à un an près ; sinon (séries seulement, dont l'année du nom est souvent celle de l'ÉPISODE) l'unique
 * candidat de ce titre, quelle que soit son année. Un film n'est jamais accepté avec une autre année.
 */
export function pickByYear<T>(candidates: { item: T; year?: number }[], wanted: number | undefined, relaxed: boolean): T | null {
  if (candidates.length === 0) return null;
  const fits = wanted ? candidates.filter((c) => !c.year || Math.abs(c.year - wanted) <= 1) : candidates;
  if (fits.length > 0) return fits[0].item;
  return relaxed && candidates.length === 1 ? candidates[0].item : null;
}

export interface ImdbHit { id: string; title: string; year?: number }

/** IMDb (suggestions publiques) : l'œuvre au titre identique, du bon genre (film ou série). */
export function pickImdbHit(res: any, type: 'movie' | 'tv', wanted: string, year?: number): ImdbHit | null {
  const okType = type === 'tv' ? ['tvSeries', 'tvMiniSeries'] : ['movie', 'tvMovie'];
  const hits = (Array.isArray(res?.d) ? res.d : []).filter((r: any) => /^tt\d{5,10}$/.test(String(r?.id ?? '')) && okType.includes(String(r?.qid ?? '')) && looseKey(String(r?.l ?? '')) === wanted);
  return pickByYear(hits.map((r: any) => ({ item: { id: String(r.id), title: String(r.l), year: typeof r.y === 'number' ? r.y : undefined } as ImdbHit, year: typeof r.y === 'number' ? r.y : undefined })), year, type === 'tv');
}

/** Seulement l'identifiant « tt… » de la même œuvre. */
export const pickImdb = (res: any, type: 'movie' | 'tv', wanted: string, year?: number): string | null => pickImdbHit(res, type, wanted, year)?.id ?? null;

/** TVmaze : la série au titre identique. */
export function pickTvmaze(rows: any, wanted: string, year?: number): any | null {
  const hits = (Array.isArray(rows) ? rows : []).map((r) => r?.show).filter((s) => s?.id && s?.name && looseKey(String(s.name)) === wanted);
  return pickByYear(hits.map((s: any) => ({ item: s, year: yearNum(s.premiered) })), year, true);
}

/** Jikan / MyAnimeList : l'animé dont un des titres (anglais, romaji, japonais, autres) est identique ; « Movie » pour un film, tout le reste pour une série. */
export function pickJikan(res: any, type: 'movie' | 'tv', wanted: string, year?: number): any | null {
  const hits = (Array.isArray(res?.data) ? res.data : []).filter((a: any) => {
    if (!a?.mal_id) return false;
    const movie = a.type === 'Movie';
    if ((type === 'movie') !== movie || a.type === 'Music') return false;
    const titles = [a.title, a.title_english, a.title_japanese, ...(Array.isArray(a.titles) ? a.titles.map((t: any) => t?.title) : [])].filter(Boolean);
    return titles.some((t: string) => looseKey(String(t)) === wanted);
  });
  return pickByYear(hits.map((a: any) => ({ item: a, year: yearNum(a.aired?.from) ?? (typeof a.year === 'number' ? a.year : undefined) })), year, type === 'tv');
}

/** Genres TMDB (identifiants) déduits des genres TVmaze : seulement « Anime », pour que l'animation soit reconnue. */
export const tvmazeGenreIds = (genres: unknown): number[] => (Array.isArray(genres) && genres.some((g) => /^anime$/i.test(String(g))) ? [16] : []);

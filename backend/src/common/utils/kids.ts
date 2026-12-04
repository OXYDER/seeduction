/**
 * « Enfants » dans Seeduction TV : un titre y entre s'il est familial ou jeunesse, sans horreur ni thriller, ET si sa cote d'âge (TMDB) ne dit pas 13 ans ou plus.
 * Tant que la cote n'a pas été demandée, le titre n'y est pas : on ne devine pas pour un enfant. « Aucune cote connue » laisse décider le genre.
 */
import { canonicalGenres, genreKey } from './genres';

/** À partir de cet âge, un titre n'est plus offert aux enfants. */
export const KID_AGE_LIMIT = 13;
export const KID_GENRES = ['Familial', 'Jeunesse'] as const;
export const KID_BANNED_GENRES = ['Horreur', 'Thriller'] as const;

/** Les écritures brutes à chercher dans la base, même si le catalogue actuel n'en emploie pas certaines. */
export const KID_GENRE_WRITINGS = ['Familial', 'Family', 'Famille', 'Jeunesse', 'Kids', 'Children', 'Enfants'];
export const KID_BANNED_WRITINGS = ['Horreur', 'Horror', 'Épouvante', 'Epouvante', 'Épouvante-horreur', 'Thriller', 'Suspense'];

const keys = (list: readonly string[]) => new Set(list.map(genreKey));
const ALLOW = keys(KID_GENRES), BAN = keys(KID_BANNED_GENRES);

/** Cote d'un pays → âge minimum ; null : cote inconnue. */
const RATINGS: Record<string, Record<string, number>> = {
  CA: { G: 0, C: 0, C8: 8, PG: 8, '13+': 13, '14': 14, '14+': 14, '14A': 14, '16+': 16, '18': 18, '18+': 18, '18A': 18, R: 18, A: 18 },
  US: { G: 0, 'TV-Y': 0, 'TV-G': 0, 'TV-Y7': 7, 'TV-Y7-FV': 7, PG: 8, 'TV-PG': 8, 'PG-13': 13, 'TV-14': 14, R: 17, 'TV-MA': 17, 'NC-17': 18 },
  FR: { U: 0, TP: 0, '10': 10, '12': 12, '16': 16, '18': 18 },
};
const COUNTRIES = ['CA', 'US', 'FR']; // le Canada d'abord, puis les États-Unis, puis la France

/** Ce qu'on affiche sur une fiche : « G » (tous), « 8+ », « 13+ »… ; null quand aucune cote n'est connue. */
export function ageLabel(metadata: unknown): string | null {
  const age = (metadata as { minAge?: unknown } | null | undefined)?.minAge;
  if (typeof age !== 'number' || age < 0) return null;
  return age === 0 ? 'G' : `${age}+`;
}

export const ratingAge = (country: string, certification: string): number | null => RATINGS[country]?.[certification.trim().toUpperCase()] ?? null;

/** La cote d'âge dans une réponse TMDB (`release_dates` d'un film, `content_ratings` d'une série) ; -1 : aucune cote connue. */
export function minAgeFromTmdb(type: 'movie' | 'tv', payload: any): number {
  const results: any[] = (type === 'movie' ? payload?.release_dates?.results ?? payload?.results : payload?.content_ratings?.results ?? payload?.results) ?? [];
  for (const country of COUNTRIES) {
    const entry = results.find((r) => r?.iso_3166_1 === country);
    if (!entry) continue;
    const certs: string[] = type === 'movie' ? (entry.release_dates ?? []).map((d: any) => d?.certification) : [entry.rating];
    // Plusieurs sorties d'un même film (cinéma, vidéo) : la cote la plus prudente.
    const ages = certs.filter((c) => typeof c === 'string' && c.trim()).map((c) => ratingAge(country, c)).filter((a): a is number => a !== null);
    if (ages.length) return Math.max(...ages);
  }
  return -1;
}

/** Les genres et la fiche d'une release disent-ils qu'elle est pour les enfants ? */
export function isKidRelease(genres: string[] | null | undefined, metadata: unknown): boolean {
  const names = (genres ?? []).flatMap((g) => canonicalGenres(g)).map(genreKey);
  if (!names.some((n) => ALLOW.has(n)) || names.some((n) => BAN.has(n))) return false;
  const age = (metadata as { minAge?: unknown } | null | undefined)?.minAge;
  return typeof age === 'number' && age < KID_AGE_LIMIT;
}

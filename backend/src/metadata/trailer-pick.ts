/**
 * Choix de la bande-annonce parmi les vidéos d'une fiche TMDB (logique pure, testée). Ordre : le type d'abord (bande-annonce, puis teaser, puis extrait, puis
 * making-of : mieux vaut un extrait que rien), puis la langue (français, anglais, sans langue, autres), puis « officielle », puis la plus grande définition.
 */
export interface TmdbVideo { site?: string; type?: string; official?: boolean; iso_639_1?: string | null; key?: string; name?: string; size?: number; published_at?: string }
export interface Trailer { site: 'YouTube'; key: string; name: string }

const TYPE_RANK: Record<string, number> = { Trailer: 0, Teaser: 1, Clip: 2, Featurette: 3, 'Behind the Scenes': 4 };
const LANG_RANK = (l: string | null | undefined) => (l === 'fr' ? 0 : l === 'en' ? 1 : !l ? 2 : 3);
const YT_KEY = /^[\w-]{11}$/;

export function pickTrailer(videos: TmdbVideo[] | null | undefined): Trailer | null {
  const ok = (videos ?? []).filter((v) => v && v.site === 'YouTube' && typeof v.key === 'string' && YT_KEY.test(v.key) && v.type !== undefined && v.type in TYPE_RANK);
  if (!ok.length) return null;
  ok.sort((a, b) =>
    TYPE_RANK[a.type!] - TYPE_RANK[b.type!]
    || LANG_RANK(a.iso_639_1) - LANG_RANK(b.iso_639_1)
    || Number(!!b.official) - Number(!!a.official)
    || (b.size ?? 0) - (a.size ?? 0)
    || String(b.published_at ?? '').localeCompare(String(a.published_at ?? '')));
  const v = ok[0];
  return { site: 'YouTube', key: v.key!, name: String(v.name || 'Bande-annonce').slice(0, 120) };
}

/** Dans combien de temps revérifier une fiche sans bande-annonce, d'après le nombre de vérifications déjà faites (null = on arrête). */
export function trailerRetryAfterDays(checks: number): number | null {
  if (checks <= 0) return 0;
  if (checks === 1) return 1;
  if (checks === 2) return 3;
  if (checks === 3) return 7;
  return checks < 8 ? 30 : null;
}

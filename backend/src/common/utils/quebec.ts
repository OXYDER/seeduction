import { storedValuesFor } from './language';

/**
 * Section « Québec Only » : les productions d'ici seulement, repérées automatiquement (rien à cocher à l'envoi).
 *  - le champ Origine réglé sur « Québec » suffit ; réglé sur autre chose (France, International...), il exclut : le choix humain passe avant la fiche ;
 *  - sinon, d'après la fiche : production canadienne tournée à l'origine en français. « Parlé en français » ne suffit pas (un film américain ou
 *    canadien-anglais avec quelques répliques en français n'est pas d'ici), ni « coproduit par le Canada » (beaucoup de films français le sont).
 * Le doublage québécois (VFQ) d'une œuvre d'ailleurs est un filtre à part : voir `dubbedWhere`.
 */
export function normalizeQuebec(value?: string | null): boolean | undefined {
  return ['all', 'prod', '1', 'true'].includes(String(value ?? '').trim().toLowerCase()) ? true : undefined;
}

/** Noms du français dans la fiche (TMDB donne le nom natif, « Français », parfois le nom anglais). */
const FRENCH_NAMES = ['Français', 'French', 'Français québécois'];

/** Ce qui peut être d'ici (origine réglée, ou production canadienne dans la fiche) : `quebecVerdict` tranche ensuite. */
export function quebecCandidateWhere(): Record<string, unknown> {
  return { OR: [{ origin: 'Québec' }, { AND: [{ origin: null }, { metadata: { path: ['countries'], array_contains: ['Canada'] } }] }] };
}

/** 'unknown' : la fiche est ancienne et ne dit pas la langue originale ; il faut la demander à TMDB. */
export function quebecVerdict(t: { origin?: string | null; metadata?: unknown }): 'yes' | 'no' | 'unknown' {
  if (t.origin) return t.origin === 'Québec' ? 'yes' : 'no';
  const m = (t.metadata ?? {}) as { countries?: string[]; languages?: string[]; originalLanguage?: string; originCountries?: string[] };
  if (!(m.countries ?? []).includes('Canada')) return 'no';
  if (typeof m.originalLanguage !== 'string') return (m.languages ?? []).some((l) => FRENCH_NAMES.includes(l)) ? 'unknown' : 'no';
  if (m.originalLanguage !== 'fr') return 'no';
  if (m.originCountries?.length) return m.originCountries.includes('CA') ? 'yes' : 'no';
  return (m.countries ?? []).includes('France') ? 'no' : 'yes';
}

/** Étiquette de langue avec une version québécoise (VFQ, MULTi.VFQ, MULTi.VF2...). Les productions d'ici sont retirées à part. */
export function dubbedWhere(): Record<string, unknown> {
  const values = storedValuesFor('VFQ');
  return { language: values ? { in: values } : { equals: 'VFQ', mode: 'insensitive' } };
}

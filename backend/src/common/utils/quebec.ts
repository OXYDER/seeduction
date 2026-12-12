import { storedValuesFor } from './language';

/**
 * Section « Québec Only » : ce qui vient du Québec ou qui existe en version québécoise, repéré automatiquement (rien à cocher à l'envoi).
 *  - prod : production québécoise, d'après le champ Origine (réglé par le membre ou le staff) OU d'après la fiche : produite au Canada ET parlée en français.
 *           Un torrent dont l'origine est réglée sur autre chose (France, International...) n'est jamais déduit de la fiche : le choix humain passe avant.
 *  - vfq  : version québécoise (doublage VFQ, MULTi.VFQ...) d'après l'étiquette de langue, quelle que soit la production.
 *  - all  : l'un ou l'autre.
 */
export type QuebecMode = 'all' | 'prod' | 'vfq';

export function normalizeQuebec(value?: string | null): QuebecMode | undefined {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'prod' || v === 'vfq') return v;
  return v === 'all' || v === '1' || v === 'true' ? 'all' : undefined;
}

/** Noms du français dans la fiche (TMDB donne le nom natif, « Français », parfois le nom anglais). */
const FRENCH_NAMES = ['Français', 'French', 'Français québécois'];

export function quebecWhere(mode: QuebecMode): Record<string, unknown> {
  const prod = {
    OR: [
      { origin: 'Québec' },
      {
        AND: [
          { OR: [{ origin: null }, { origin: 'Québec' }] },
          { metadata: { path: ['countries'], array_contains: ['Canada'] } },
          { OR: FRENCH_NAMES.map((n) => ({ metadata: { path: ['languages'], array_contains: [n] } })) },
        ],
      },
    ],
  };
  const values = storedValuesFor('VFQ');
  const vfq = { language: values ? { in: values } : { equals: 'VFQ', mode: 'insensitive' } };
  return mode === 'prod' ? prod : mode === 'vfq' ? vfq : { OR: [prod, vfq] };
}

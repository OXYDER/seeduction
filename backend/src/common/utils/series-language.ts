/** Suivre la langue d'une série d'un épisode à l'autre. Fonctions pures. */
import { languageAtoms } from './language';

/** La langue qu'on entendra avec une release ; `null` : impossible à dire (sans étiquette, ou « MULTI » seul). */
export type Heard = 'VFF' | 'VFQ' | 'VFI' | 'VFB' | 'VF' | 'VO' | null;

export const HEARD_NAMES: Record<Exclude<Heard, null>, string> = {
  VFF: 'Français (France)', VFQ: 'Français (Québec)', VFI: 'Français (International)', VFB: 'Français (Belgique)', VF: 'Français', VO: 'Version originale',
};

/** `tag` : l'étiquette de la release (« MULTI.VF2 ») ; `pref` : la préférence du membre, qui l'emporte quand la release la contient. */
export function heardLanguage(tag: string | null | undefined, pref: string | null | undefined): Heard {
  const atoms = languageAtoms(String(tag ?? ''));
  const has = (a: string) => atoms.includes(a);
  const original = has('VO') || has('VOSTFR');
  const french: Exclude<Heard, null | 'VO'>[] = [];
  if (has('VFF') || has('TRUEFRENCH')) french.push('VFF');
  for (const a of ['VFQ', 'VFI', 'VFB', 'VF'] as const) if (has(a)) french.push(a);
  const wanted = String(pref ?? '').toUpperCase();
  if (wanted === 'VO' && (original || has('MULTI'))) return 'VO';
  return french.find((f) => f === wanted) ?? french[0] ?? (original ? 'VO' : null);
}

/** Deux langues vont-elles ensemble ? « Français » sans précision ne contredit aucun français. */
export function sameLanguage(a: Heard, b: Heard): boolean {
  if (!a || !b) return true;
  return a === b || (a === 'VF' && b !== 'VO') || (b === 'VF' && a !== 'VO');
}

/** La langue des épisodes précédents (le plus récent d'abord) quand celle-ci n'en rejoint aucun ; sinon `null`. */
export function languageBreak(current: Heard, previous: Heard[]): Exclude<Heard, null> | null {
  const known = previous.filter((p): p is Exclude<Heard, null> => !!p);
  if (!current || !known.length || known.some((p) => sameLanguage(current, p))) return null;
  return known[0];
}

/** Parmi les versions d'un épisode, celles qui gardent la langue qu'on écoutait ; toutes quand aucune ne la garde. */
export function keepLanguage<T extends { language?: string | null }>(options: T[], listening: string | null | undefined, pref: string | null | undefined): T[] {
  const wanted = heardLanguage(listening, pref);
  if (!wanted) return options;
  const same = options.filter((o) => heardLanguage(o.language, pref) === wanted);
  return same.length ? same : options;
}

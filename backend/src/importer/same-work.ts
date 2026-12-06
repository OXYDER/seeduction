import { titleKey } from '../metadata/metadata.service';

/**
 * Deux releases « À vérifier » sont de la même œuvre quand leur titre nettoyé est identique et qu'elles sont du même type de fiche. Pour un film, l'année doit
 * aussi coïncider (deux films du même titre existent) ; pour une série, tous les épisodes et saisons vont ensemble.
 */
export interface ReviewDetail { title?: string | null; kind?: string | null; year?: number | string | null }

export function sameWork(a: ReviewDetail, b: ReviewDetail): boolean {
  const ka = titleKey(String(a.title ?? '')), kb = titleKey(String(b.title ?? ''));
  if (!ka || ka !== kb) return false;
  if ((a.kind ?? 'FILM') !== (b.kind ?? 'FILM')) return false;
  if (a.kind === 'SERIE') return true;
  const ya = Number(a.year) || 0, yb = Number(b.year) || 0;
  return !ya || !yb || ya === yb;
}

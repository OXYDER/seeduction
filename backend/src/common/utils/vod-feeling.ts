/**
 * Les pouces d'épisode (« as-tu aimé cet épisode ? ») donnent une note de série tant que le membre n'a pas lui-même noté la série en étoiles :
 * que des pouces bas → 2, moitié-moitié → 3, que des pouces hauts → 4 (le 5 est réservé à la question finale « Comment as-tu apprécié cette série ? »).
 */
export function derivedScore(ups: number, downs: number): number | null {
  const total = ups + downs;
  if (total <= 0) return null;
  return Math.round(2 + (2 * ups) / total);
}

/** Clé d'un pouce d'épisode : une par fichier regardé, jamais confondue avec la clé du titre. */
export function episodeKey(titleKey: string, torrentId: string, fileIndex: number): string {
  return `ep:${titleKey.slice(0, 120)}:${torrentId.slice(0, 40)}:${Math.max(0, Math.floor(fileIndex) || 0)}`.slice(0, 200);
}

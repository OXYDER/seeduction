/** « 1:05:09 » ou « 12:07 » à partir d'un nombre de secondes. */
export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** Ce qui est écrit sous la barre : « Vu au complet », « 45 % · 32 min restantes » ou « Commencé ». */
export function progressLabel(w: { seen: boolean; percent: number | null; positionSeconds: number; durationSeconds: number | null }): string {
  if (w.seen) return 'Vu au complet';
  if (w.percent === null || !w.durationSeconds) return 'Commencé';
  const left = Math.max(1, Math.round((w.durationSeconds - w.positionSeconds) / 60));
  const time = left >= 60 ? `${Math.floor(left / 60)} h ${String(left % 60).padStart(2, '0')}` : `${left} min`;
  return `${w.percent} % · ${time} restantes`;
}

/**
 * La barre du haut du site pendant une récompense du pot commun (freeleech global, double upload). Elle remplace l'ancienne annonce « Événement » :
 * elle reste tant que ça dure et dit ce que ça comprend.
 */
export interface BoostWindow { startsAt: Date | string; endsAt: Date | string }
export interface BoostGifts extends BoostWindow { lines: string[] }

export interface PotBoost {
  freeleechUntil: string | null;
  doubleUploadUntil: string | null;
  /** Ce qui a été distribué au lancement (points, jetons) pendant la période en cours. */
  gifts: string[];
}

/** Fin de la période en cours, en suivant les fenêtres qui s'enchaînent (un palier puis la récompense finale) ; null si rien n'est en cours. */
export function runningUntil(windows: BoostWindow[], now: Date): string | null {
  const list = windows.map((w) => ({ from: new Date(w.startsAt).getTime(), to: new Date(w.endsAt).getTime() })).sort((a, b) => a.from - b.from);
  const t = now.getTime();
  let end = 0;
  for (const w of list) if (w.from <= t && w.to > t) end = Math.max(end, w.to);
  if (!end) return null;
  for (const w of list) if (w.from <= end + 60_000 && w.to > end) end = w.to;
  return new Date(end).toISOString();
}

export function potBoost(freeleech: BoostWindow[], doubleUpload: BoostWindow[], gifts: BoostGifts[], now: Date): PotBoost | null {
  const freeleechUntil = runningUntil(freeleech, now);
  const doubleUploadUntil = runningUntil(doubleUpload, now);
  if (!freeleechUntil && !doubleUploadUntil) return null;
  const t = now.getTime();
  const lines = gifts.filter((g) => new Date(g.startsAt).getTime() <= t && new Date(g.endsAt).getTime() > t).flatMap((g) => g.lines);
  return { freeleechUntil, doubleUploadUntil, gifts: [...new Set(lines)] };
}

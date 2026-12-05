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

export interface FreeleechRow extends BoostWindow { title: string; message: string | null; createdById: string | null }

export interface SiteBoost extends PotBoost { name: string; icon: string; fromPot: boolean; message: string | null }

/**
 * La barre vaut pour tout freeleech du site (lancé par le pot, programmé ou lancé à la main par l'équipe) et pour le double upload du pot.
 * `manualUntil` : le freeleech lancé à la main, sans événement au calendrier.
 */
export function siteBoost(
  events: FreeleechRow[], manualUntil: string | null, doubleUpload: BoostWindow[], gifts: BoostGifts[], pot: { name: string; icon: string }, now: Date,
): SiteBoost | null {
  const t = now.getTime();
  const manual = manualUntil && new Date(manualUntil).getTime() > t ? [{ startsAt: new Date(0), endsAt: manualUntil }] : [];
  const found = potBoost([...events, ...manual], doubleUpload, gifts, now);
  if (!found) return null;
  const running = events.filter((e) => new Date(e.startsAt).getTime() <= t && new Date(e.endsAt).getTime() > t)
    .sort((a, b) => new Date(b.endsAt).getTime() - new Date(a.endsAt).getTime());
  // Le pot crée ses événements sans auteur, avec son nom en titre ; un double upload seul ne peut venir que de lui.
  const fromPot = !found.freeleechUntil || running.some((e) => !e.createdById && e.title.startsWith(`${pot.icon} ${pot.name}`));
  if (fromPot) return { ...found, name: pot.name, icon: pot.icon, fromPot, message: null };
  const event = running[0];
  return { ...found, name: event?.title ?? 'Freeleech sur tout le site', icon: '🎁', fromPot, message: event?.message ?? null };
}

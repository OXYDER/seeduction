/**
 * Envois de l'import automatique en cours : le torrent est créé « en attente » puis approuvé quelques secondes plus tard (NFO, fiche, images...). Pendant ce court
 * intervalle il ne doit pas apparaître dans la file de modération (« À modérer » de l'accueil, pastilles, tableau du staff) : personne n'a rien à examiner.
 * Si l'approbation échoue, l'envoi se termine quand même (`finally`) et le torrent reste visible dans la file, comme il se doit.
 * État en mémoire, avec une échéance de sécurité : un envoi oublié ne cache jamais rien plus de 10 minutes.
 */
const SAFETY_MS = 10 * 60_000;
const inflight = new Map<string, number[]>(); // identifiant du compte qui envoie -> débuts d'envoi en cours

export function importStart(uploaderId: string, now = Date.now()): void {
  inflight.set(uploaderId, [...(inflight.get(uploaderId) ?? []).filter((t) => now - t < SAFETY_MS), now]);
}

export function importEnd(uploaderId: string, now = Date.now()): void {
  const left = (inflight.get(uploaderId) ?? []).filter((t) => now - t < SAFETY_MS).slice(1);
  if (left.length) inflight.set(uploaderId, left); else inflight.delete(uploaderId);
}

/** Comptes qui ont un envoi automatique en cours. */
export function importingUploaders(now = Date.now()): string[] {
  return [...inflight.entries()].filter(([, l]) => l.some((t) => now - t < SAFETY_MS)).map(([id]) => id);
}

/** À ajouter (`...importingExclusion()`) au filtre d'une requête de la file de modération. */
export function importingExclusion(now = Date.now()): { uploaderId?: { notIn: string[] } } {
  const ids = importingUploaders(now);
  return ids.length ? { uploaderId: { notIn: ids } } : {};
}

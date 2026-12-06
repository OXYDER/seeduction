/**
 * Lectures lancées par Seeduction TV (route /vod/play) : seul un téléchargement demandé par l'application, pour un titre qu'elle vient de lancer, est « non compté » (marqueur `vod=1`
 * de l'annonce). Sans cette trace, n'importe quel donateur ou fondateur pouvait ajouter `&vod=1` à l'adresse d'annonce d'un torrent ordinaire dans son logiciel et tout télécharger sans ratio.
 * La trace est gardée en mémoire (sept jours, renouvelée à chaque lecture) ; après un redémarrage du serveur, on laisse passer les annonces pendant 45 minutes, le temps que les appareils
 * en cours de lecture se manifestent à nouveau.
 */
const TTL_MS = 7 * 86_400_000;
const RESTART_GRACE_MS = 45 * 60_000;
const MAX_ENTRIES = 50_000;

const plays = new Map<string, number>();
let bootAt = Date.now();

const key = (accountId: string, torrentId: string) => `${accountId}|${torrentId}`;

export const vodPlays = {
  mark(accountId: string, torrentId: string, now = Date.now()) {
    if (plays.size >= MAX_ENTRIES) for (const [k, at] of plays) if (now - at > TTL_MS) plays.delete(k);
    if (plays.size >= MAX_ENTRIES) plays.clear();
    plays.set(key(accountId, torrentId), now);
  },
  /** L'application a-t-elle lancé ce titre pour ce compte récemment (ou le serveur vient-il de démarrer) ? */
  recent(accountId: string, torrentId: string, now = Date.now()): boolean {
    if (now - bootAt < RESTART_GRACE_MS) return true;
    const at = plays.get(key(accountId, torrentId));
    return at !== undefined && now - at < TTL_MS;
  },
  /** Pour les tests. */
  reset(boot = Date.now()) { plays.clear(); bootAt = boot; },
};

/** Section « XXX » de Seeduction TV : règles pures (testées dans adult-vod.spec.ts). */

export const DEFAULT_ADULT_PIN = '0000';
export const ADULT_PIN_MAX_FAILURES = 5;
export const ADULT_PIN_LOCK_MINUTES = 10;
/** Après la saisie du NIP, la section reste ouverte tant qu'on s'en sert (au plus ce délai sans y toucher). L'application la referme elle-même quand on la quitte. */
export const ADULT_UNLOCK_MS = 4 * 60 * 60_000;
export const ADULT_LOCKED_CODE = 'ADULT_LOCKED';

export const isAdultPin = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4}$/.test(pin);

/** Sous-catégories adultes sans rien à regarder (images, jeux, livres) : jamais dans la section. */
export const NOT_WATCHABLE_SLUG = '(jeu|game|ebook|livre|image|photo|magazine|revue|logiciel|manga|comic|bd-)';

/** Titre d'une vidéo adulte sans fiche : le nom de la release, sans points ni détails techniques (la date du tournage reste : elle distingue les scènes). */
export function adultTitle(name: string): string {
  const spaced = String(name ?? '').replace(/\.(mkv|mp4|avi|wmv|mov|m4v|ts)$/i, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  const cut = spaced.replace(/\s*[[(]?\b(XXX|480p|720p|1080p|2160p|4k|uhd|web[- ]?dl|web[- ]?rip|hdrip|bluray|dvdrip|x264|x265|h264|h265|hevc|mp4)\b.*$/i, '').trim();
  return (cut.length >= 3 ? cut : spaced).slice(0, 90);
}

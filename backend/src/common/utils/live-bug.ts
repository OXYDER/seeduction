// Logo incrusté dans la vidéo du direct (mode « tout convertir ») : ce que le site envoie au relais pour qu'il écrive le pointage et le temps restant dans l'image. Logique pure.
import type { Game } from './nhl';

export interface BugPayload {
  /** Un match du Canadien est en cours (sinon le relais affiche seulement « SEEDUCTION · En direct »). */
  game: boolean;
  /** « MTL 2 – 1 BOS » */
  score: string;
  /** « 2e » (vide si inconnue). */
  period: string;
  /** Temps restant dans la période, en secondes (null : inconnu). */
  remaining: number | null;
  /** Le chrono tourne : le relais le fait avancer seconde par seconde. */
  running: boolean;
  intermission: boolean;
  /** Le Canadien est à égalité ou devant : « Go HABS Go! ». */
  cheer: boolean;
  /** Âge de la lecture en secondes (le temps restant donné est celui d'il y a `age` secondes). */
  age: number;
}

export const NO_GAME: BugPayload = { game: false, score: '', period: '', remaining: null, running: false, intermission: false, cheer: false, age: 0 };

export function bugPayload(g: Game | null | undefined, ageSeconds = 0): BugPayload {
  if (!g || g.state !== 'LIVE') return NO_GAME;
  const mine = g.side === 'home' ? g.home : g.away;
  const theirs = g.side === 'home' ? g.away : g.home;
  const ms = mine.score ?? 0, ts = theirs.score ?? 0;
  const m = /^(\d+):(\d{2})$/.exec(g.clock?.remaining ?? '');
  return {
    game: true,
    score: `${mine.abbrev} ${ms} – ${ts} ${theirs.abbrev}`,
    period: (g.period ?? '').replace(' période', '').slice(0, 12),
    remaining: m ? Number(m[1]) * 60 + Number(m[2]) : null,
    running: !!g.clock?.running,
    intermission: !!g.clock?.intermission,
    cheer: ms >= ts,
    age: Math.max(0, Math.round(ageSeconds)),
  };
}

/**
 * Lecture à envoyer pour que l'image et le pointage correspondent : la plus récente d'avant « maintenant moins le retard » (le score de la LNH et l'image de la télé
 * n'ont pas le même retard, réglable dans Admin > Direct). Null tant que l'historique est plus court que le retard.
 */
export function pickDelayed<T extends { at: number }>(history: T[], now: number, delayMs: number): T | null {
  let found: T | null = null;
  for (const h of history) if (h.at <= now - delayMs && (!found || h.at > found.at)) found = h;
  return found;
}

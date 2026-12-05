// Panneau incrusté dans la vidéo du direct (mode « tout convertir ») : ce que le site envoie au relais pour qu'il écrive le pointage, le temps restant et les logos dans l'image. Logique pure.
import type { Game } from './nhl';

export interface BugPayload {
  /** none : pas de match du Canadien aujourd'hui (le relais n'affiche que « EN DIRECT ») ; pre : avant la mise au jeu ; live : en cours ; final : terminé il y a peu. */
  state: 'none' | 'pre' | 'live' | 'final';
  /** « 2 – 1 » (le Canadien en premier) ; vide avant le match. */
  score: string;
  /** Abréviations des équipes (« MTL », « BOS »), pour les logos. */
  mine: string;
  opp: string;
  /** « 2e » (vide si inconnue). */
  period: string;
  /** Temps restant dans la période, en secondes (null : inconnu). */
  remaining: number | null;
  /** Le chrono tourne : le relais le fait avancer. */
  running: boolean;
  intermission: boolean;
  /** Le Canadien est à égalité ou devant pendant le match : « Go HABS Go! ». */
  cheer: boolean;
  /** Match terminé : « Final », « Final (prolongation) »… */
  outcome: string;
  /** Âge de la lecture en secondes (le temps restant donné est celui d'il y a `age` secondes). */
  age: number;
}

export const NO_GAME: BugPayload = { state: 'none', score: '', mine: '', opp: '', period: '', remaining: null, running: false, intermission: false, cheer: false, outcome: '', age: 0 };

export function bugPayload(g: Game | null | undefined, ageSeconds = 0): BugPayload {
  if (!g || g.state === 'PPD') return NO_GAME;
  const mine = g.side === 'home' ? g.home : g.away;
  const theirs = g.side === 'home' ? g.away : g.home;
  const ms = mine.score ?? 0, ts = theirs.score ?? 0;
  const state: BugPayload['state'] = g.state === 'LIVE' ? 'live' : g.state === 'FINAL' ? 'final' : 'pre';
  const m = state === 'live' ? /^(\d+):(\d{2})$/.exec(g.clock?.remaining ?? '') : null;
  return {
    state,
    score: state === 'pre' ? '' : `${ms} – ${ts}`,
    mine: mine.abbrev,
    opp: theirs.abbrev,
    period: state === 'live' ? (g.period ?? '').replace(' période', '').slice(0, 12) : '',
    remaining: m ? Number(m[1]) * 60 + Number(m[2]) : null,
    running: state === 'live' && !!g.clock?.running,
    intermission: state === 'live' && !!g.clock?.intermission,
    cheer: state === 'live' && ms >= ts,
    outcome: state === 'final' ? (g.outcome ?? '').slice(0, 40) : '',
    age: Math.max(0, Math.round(ageSeconds)),
  };
}

/** Le nginx du relais refuse (erreur 413) tout envoi de plus de 8 ko : au-delà, le pointage et le chrono seraient perdus avec les logos. */
export const RELAY_BODY_MAX = 8000;
/** Taille visée pour un logo encodé en base64 : les deux et le pointage tiennent alors sous la limite. */
export const LOGO_B64_MAX = 3600;

/** Joint les logos au pointage seulement si l'envoi reste accepté par le relais : le pointage passe toujours, les logos quand il y a la place. */
export function bugBody<T extends object>(payload: T, logos: { mineLogo?: string | null; oppLogo?: string | null }): T & { mineLogo?: string; oppLogo?: string } {
  const fits = (b: object) => Buffer.byteLength(JSON.stringify(b)) <= RELAY_BODY_MAX;
  let body: T & { mineLogo?: string; oppLogo?: string } = { ...payload };
  for (const key of ['mineLogo', 'oppLogo'] as const) {
    const logo = logos[key];
    if (logo && fits({ ...body, [key]: logo })) body = { ...body, [key]: logo };
  }
  return body;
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

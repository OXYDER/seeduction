// « Hockey » dans Seeduction TV : relie les matchs de la LNH au calendrier des diffusions du site et calcule l'heure du rappel. Logique pure, testée.

export interface Broadcast { start: number; end: number }

const MIN = 60_000;

/** La diffusion du site qui correspond à un match : celle qui commence à moins de 45 minutes de la mise au jeu, sinon celle qui la couvre (avant-match plus long). */
export function broadcastFor(gameStart: number, slots: Broadcast[], windowMin = 45): Broadcast | null {
  if (!Number.isFinite(gameStart)) return null;
  const near = slots
    .filter((s) => Math.abs(s.start - gameStart) <= windowMin * MIN)
    .sort((a, b) => Math.abs(a.start - gameStart) - Math.abs(b.start - gameStart))[0];
  return near ?? slots.find((s) => s.start <= gameStart && gameStart < s.end && gameStart - s.start <= 3 * 60 * MIN) ?? null;
}

export interface ReminderRules {
  /** Le membre veut l'avant-match (sa préférence de notification sur le site). */
  allowed: boolean;
  /** Admin > Direct : minutes avant une diffusion (0 = pas d'avis). */
  broadcastMinutes: number;
  /** Admin > Événements : minutes avant la mise au jeu, pour un match sans diffusion prévue (0 = pas d'avis). */
  preGameMinutes: number;
}

/** Quand l'application doit prévenir pour ce match : les mêmes délais que le site. Null : pas de rappel. */
export function remindAt(gameStart: number, broadcast: Broadcast | null, rules: ReminderRules): number | null {
  if (!rules.allowed || !Number.isFinite(gameStart)) return null;
  const minutes = broadcast ? rules.broadcastMinutes : rules.preGameMinutes;
  if (!(minutes > 0)) return null;
  return (broadcast ? broadcast.start : gameStart) - minutes * MIN;
}

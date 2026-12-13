/**
 * La règle d'inactivité : avertissements à 30, 60 et 83 jours sans visite, désactivation à 90 jours.
 * Personne n'est désactivé sans avoir reçu les trois avertissements, et la date annoncée est toujours respectée.
 */
const DAY = 86_400_000;
/** La tâche passe chaque heure : une heure de jeu pour que les échéances tombent bien le jour prévu. */
const SLACK = 3_600_000;

export const INACTIVITY = { first: 30, second: 60, last: 83, off: 90 };

export interface Cycle {
  idleSince: Date | null;
  deadline: Date | null;
  warn1At: Date | null;
  warn2At: Date | null;
  warn3At: Date | null;
}
export type Step = 'warn1' | 'warn2' | 'warn3' | 'disable';

export const EMPTY_CYCLE: Cycle = { idleSince: null, deadline: null, warn1At: null, warn2At: null, warn3At: null };

/**
 * `since` : la dernière visite (ou le début de la règle, si c'est plus récent). Renvoie l'étape due maintenant et la date de désactivation à annoncer.
 * Si le membre est revenu depuis le cycle noté, on repart de zéro (`cycle` renvoyé).
 */
export function inactivityStep(now: Date, since: Date, known: Cycle): { step: Step | null; deadline: Date; cycle: Cycle } {
  const same = !!known.idleSince && known.idleSince.getTime() === since.getTime();
  const c: Cycle = same ? known : { ...EMPTY_CYCLE, idleSince: since };
  const t = now.getTime() + SLACK;
  const planned = c.deadline?.getTime() ?? since.getTime() + INACTIVITY.off * DAY;
  const at = (ms: number) => new Date(ms);
  const older = (d: Date, days: number) => t - d.getTime() >= days * DAY;

  if (!c.warn1At) {
    const due = t - since.getTime() >= INACTIVITY.first * DAY;
    const deadline = at(Math.max(planned, now.getTime() + (INACTIVITY.off - INACTIVITY.first) * DAY));
    return { step: due ? 'warn1' : null, deadline, cycle: c };
  }
  if (!c.warn2At) {
    const before = (INACTIVITY.off - INACTIVITY.second) * DAY;
    const due = t >= planned - before && older(c.warn1At, 14);
    return { step: due ? 'warn2' : null, deadline: at(due ? Math.max(planned, now.getTime() + before) : planned), cycle: c };
  }
  if (!c.warn3At) {
    const before = (INACTIVITY.off - INACTIVITY.last) * DAY;
    const due = t >= planned - before && older(c.warn2At, 14);
    return { step: due ? 'warn3' : null, deadline: at(due ? Math.max(planned, now.getTime() + before) : planned), cycle: c };
  }
  const due = t >= planned && older(c.warn3At, INACTIVITY.off - INACTIVITY.last);
  return { step: due ? 'disable' : null, deadline: at(planned), cycle: c };
}

/** Points retirés à la réactivation : une part de ce qui a été gagné, jamais les points venus d'un don. */
export const pointsLost = (bonus: number, donated: number, percent: number) => Math.max(0, Math.floor(((bonus - Math.min(donated, bonus)) * percent) / 100));

/** Part retirée selon la combientième désactivation. */
export const lossPercent = (disableCount: number) => (disableCount <= 1 ? 25 : 50);
export const REACTIVATION_DELAY_MS = 48 * 3_600_000;

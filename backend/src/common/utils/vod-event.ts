/**
 * « Seeduction TV ouvert à tous » : pendant un freeleech de tout le site, ou pendant un événement spécial dont l'ouverture est cochée (Admin > Événements).
 * Petit état en mémoire tenu à jour par le service des événements (toutes les minutes et à chaque réglage) : les contrôles d'accès du catalogue et du tracker
 * n'ont pas à interroger la base à chaque requête. Les membres dont les téléchargements sont bloqués en sont exclus (voir download-block.ts).
 */

/** Après la fin de l'ouverture : le temps laissé pour finir ce qui était commencé. */
export const VOD_GRACE_MS = 4 * 3600_000;

export interface VodOpening {
  /** « Noël », ou le titre du freeleech. */
  name: string;
  icon: string;
  kind: 'event' | 'freeleech';
  /** Fin prévue (ISO), null si elle n'est pas connue (activation manuelle sans durée). */
  until: string | null;
  /** Début de cette ouverture (ISO). */
  since: string;
  /** Quand elle s'est terminée (ISO), null tant qu'elle dure. */
  closedAt: string | null;
}

/** Ce qui ouvre en ce moment, avant d'être comparé à ce qu'on savait déjà. */
export type VodOpeningNow = Pick<VodOpening, 'name' | 'icon' | 'kind' | 'until'>;

export const vodEvent: { opening: VodOpening | null } = { opening: null };

export type VodPhase = 'open' | 'grace' | 'closed';

/** Où on en est à cet instant. Une fin prévue dépassée ferme à l'heure dite, sans attendre la prochaine mise à jour de l'état. */
export function openingPhase(o: VodOpening | null, now: Date = new Date()): VodPhase {
  if (!o) return 'closed';
  const t = now.getTime();
  const end = o.closedAt ?? (o.until && Date.parse(o.until) <= t ? o.until : null);
  if (!end) return 'open';
  return t < Date.parse(end) + VOD_GRACE_MS ? 'grace' : 'closed';
}

/** Nouvel état d'après l'ancien et ce qui ouvre maintenant : le début est gardé tant que l'ouverture dure, la fin est notée quand elle s'arrête. */
export function nextOpening(prev: VodOpening | null, current: VodOpeningNow | null, now: Date = new Date()): VodOpening | null {
  const running = !!prev && !prev.closedAt && openingPhase(prev, now) === 'open';
  if (current) return { ...current, since: running ? prev!.since : now.toISOString(), closedAt: null };
  if (!prev || prev.closedAt) return prev;
  const planned = prev.until && Date.parse(prev.until) < now.getTime() ? prev.until : now.toISOString();
  return { ...prev, closedAt: planned };
}

import { hourText, isTemporaryAccess } from './vod';
import type { VodDecision } from './vod-gate';

/**
 * Ce que l'application Seeduction TV affiche dans sa notification quand le catalogue s'ouvre à tous. Les textes viennent du serveur : ils suivent
 * l'événement en cours et peuvent changer sans nouvelle version de l'application.
 */
export interface OpeningNotice {
  /** open : ouvert pour ce compte ; permanent : il avait déjà accès ; blocked : ouvert, mais pas à lui ; closed : rien d'ouvert pour lui. */
  access: 'open' | 'permanent' | 'blocked' | 'closed';
  /** Identifie cette ouverture : une seule notification par ouverture. */
  key: string | null;
  name: string | null;
  icon: string | null;
  until: string | null;
  untilText: string | null;
  title: string | null;
  message: string | null;
  /** Rappel envoyé quand il reste peu de temps. */
  lastTitle: string | null;
  lastMessage: string | null;
  /** Début du prochain freeleech programmé : l'application regarde à ce moment-là. */
  nextAt: string | null;
}

const dayText = (d: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto', weekday: 'long', day: 'numeric', month: 'long' }).format(d);

export function openingNotice(d: VodDecision, nextAt: Date | string | null): OpeningNotice {
  const next = nextAt ? new Date(nextAt).toISOString() : null;
  const none: OpeningNotice = { access: 'closed', key: null, name: null, icon: null, until: null, untilText: null, title: null, message: null, lastTitle: null, lastMessage: null, nextAt: next };
  if (d.reason && !isTemporaryAccess(d.reason)) return { ...none, access: 'permanent' };
  if (d.blocked) return { ...none, access: 'blocked' };
  if (d.phase !== 'open' || !d.opening || !d.reason) return none;
  const o = d.opening;
  const end = o.until ? new Date(o.until) : null;
  const untilText = end ? `${dayText(end)} à ${hourText(end)}` : null;
  const what = o.kind === 'event' ? o.name : o.name === 'Freeleech' ? 'Freeleech' : `Freeleech « ${o.name} »`;
  return {
    access: 'open', key: `${o.since}`, name: o.name, icon: o.icon, until: o.until, untilText,
    title: `${o.icon} ${what} : Seeduction TV est à toi !`,
    message: `Films et séries en lecture directe, sans rien compter dans ton ratio${untilText ? `, jusqu'au ${untilText}` : ' pour un temps limité'}. Profites-en !`,
    lastTitle: '⏳ Dernières heures sur Seeduction TV',
    lastMessage: end ? `L'accès libre se termine à ${hourText(end)}. Lance ton film maintenant !` : null,
    nextAt: next,
  };
}

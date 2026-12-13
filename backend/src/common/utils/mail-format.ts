import { RECAP_TZ } from './recap';

/** Dates des courriels, à l'heure de Montréal : « 14 mars 2027 », « 14 mars 2027 à 21 h 05 ». */
export const fmtDate = (d: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: RECAP_TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(d);
export const fmtDateTime = (d: Date) => `${fmtDate(d)} à ${new Intl.DateTimeFormat('fr-CA', { timeZone: RECAP_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)}`;

/** Une adresse à laquelle un courriel peut vraiment arriver. */
export const reachable = (email: string | null | undefined) => !!email && !/@(localhost|seeduction\.local)$/i.test(email);

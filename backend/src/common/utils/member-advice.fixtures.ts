import type { MemberFacts } from './member-advice';

/** Des membres d'exemple, pour les tests et l'aperçu des courriels. */
export const star: MemberFacts = { period: 'ce mois-ci', ratio: 2.4, upload: 300, download: 90, seedDays: 27, days: 28, seedingNow: 42, toComplete: 0, hnr: 0, warnings: 0, points: 8200, completed: 6, uploadsApproved: 3, messages: 7, watched: 9, badges: 1, twoFactor: true, avatar: true, tvAccess: true, tvUsed: true };
export const middle: MemberFacts = { ...star, ratio: 0.92, upload: 40, download: 55, seedDays: 12, seedingNow: 3, toComplete: 1, points: 900, uploadsApproved: 0, messages: 0, badges: 0, twoFactor: false, tvUsed: false };
export const struggling: MemberFacts = { ...middle, ratio: 0.55, seedDays: 3, seedingNow: 0, toComplete: 2, hnr: 2, warnings: 2, avatar: false };

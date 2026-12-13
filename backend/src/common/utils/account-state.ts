/**
 * Un compte « désactivé » (inactivité, ou désactivé par l'équipe) ne partage plus. Exception : le robot « Seeduction » est volontairement marqué désactivé
 * pour que personne ne puisse s'y connecter, mais c'est lui qui seede les torrents importés.
 */
export const isShutOut = (u: { status: string; profileType?: string | null }): boolean => u.status === 'DISABLED' && u.profileType !== 'BOT';

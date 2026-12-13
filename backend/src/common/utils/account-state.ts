/**
 * Le robot d'import « Seeduction » (et le compte « supprimé », dont certains torrents portent encore la passkey dans son client) : il n'est JAMAIS bloqué,
 * ni par un statut, ni par le ratio, ni par les « hit & run ».
 */
export const isRobot = (u: { profileType?: string | null }): boolean => u.profileType === 'BOT';

/**
 * Un compte « désactivé » (inactivité, ou désactivé par l'équipe) ne partage plus. Exception : le robot « Seeduction » est volontairement marqué désactivé
 * pour que personne ne puisse s'y connecter, mais c'est lui qui seede les torrents importés.
 */
export const isShutOut = (u: { status: string; profileType?: string | null }): boolean => u.status === 'DISABLED' && !isRobot(u);

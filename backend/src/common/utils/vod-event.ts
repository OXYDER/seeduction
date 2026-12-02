/**
 * Événement qui ouvre Seeduction TV à tous les membres (Admin > Événements > « Ouvrir Seeduction TV à tous pendant cet événement »).
 * Petit état en mémoire tenu à jour par le service des événements (toutes les minutes et à chaque réglage) : les contrôles d'accès du catalogue et du tracker
 * sont synchrones et n'ont pas à interroger la base à chaque requête.
 */
export const vodEvent: { name: string | null } = { name: null };

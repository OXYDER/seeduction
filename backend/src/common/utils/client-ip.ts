import { isPrivateIp } from '../../importer/net-guard';

/**
 * Adresse IP du visiteur. L'en-tête X-Forwarded-For commence par ce que le visiteur a bien voulu y écrire : seules les dernières valeurs, ajoutées par nos
 * propres proxys, sont fiables. TRUSTED_PROXY_HOPS = nombre de proxys devant le backend qui ajoutent l'adresse de leur client (2 par défaut).
 */
const forwarded = (req: any): string[] => String(req?.headers?.['x-forwarded-for'] ?? '').split(',').map((p) => p.trim()).filter(Boolean);

export function clientIp(req: any): string | null {
  const parts = forwarded(req);
  if (parts.length === 0) return req?.ip ?? null;
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS ?? 2) || 2);
  return parts[Math.max(0, parts.length - hops)] ?? null;
}

/**
 * Adresse annoncée aux autres membres par le tracker. Un membre ne doit pas pouvoir y faire inscrire l'adresse de son choix. Si l'adresse « fiable » est une
 * adresse interne (membre sur le réseau local, ou nombre de proxys mal réglé), on garde la première valeur comme avant : donner à tous les pairs
 * l'adresse d'un proxy couperait les téléchargements.
 */
export function peerIp(req: any): string {
  const trusted = clientIp(req);
  if (trusted && !isPrivateIp(trusted)) return trusted;
  return forwarded(req)[0] ?? req?.ip;
}

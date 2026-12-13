import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { jwtSecret } from './secret';

/**
 * Les liens secrets des courriels. Chaque courriel reçoit le sien : 256 bits tirés au hasard, dont seule l'empreinte est gardée, qui sert une fois et expire.
 * Le secret voyage après le « # » de l'adresse : il n'apparaît ni dans les journaux du serveur, ni chez un moteur de recherche.
 */
export type LinkPurpose = 'CONTACT' | 'REACTIVATE';

export const LINK_HOURS: Record<LinkPurpose, number> = { CONTACT: 30 * 24, REACTIVATE: 24 };

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
const PAGE: Record<LinkPurpose, string> = { CONTACT: '/contact', REACTIVATE: '/reactivate' };

export async function createMailLink(prisma: any, o: { userId: string; purpose: LinkPurpose; email: string; ticketId?: string | null; hours?: number }, site: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await prisma.mailLink.create({
    data: { hash: hashOf(token), userId: o.userId, purpose: o.purpose, email: o.email, ticketId: o.ticketId ?? null, expiresAt: new Date(Date.now() + (o.hours ?? LINK_HOURS[o.purpose]) * 3_600_000) },
  });
  return `${site}${PAGE[o.purpose]}#${token}`;
}

/** Le lien s'il est encore bon (jamais servi, pas expiré). Le regarder ne le consomme pas : les logiciels de courriel visitent les liens. */
export async function findMailLink(prisma: any, token: unknown, purpose?: LinkPurpose) {
  const t = String(token ?? '');
  if (!/^[\w-]{40,64}$/.test(t)) return null;
  const row = await prisma.mailLink.findUnique({ where: { hash: hashOf(t) } });
  if (!row || row.usedAt || row.expiresAt.getTime() < Date.now() || (purpose && row.purpose !== purpose)) return null;
  return row as { hash: string; userId: string; purpose: LinkPurpose; email: string; ticketId: string | null };
}

/** Consomme le lien ; faux si une autre requête l'a pris en premier. */
export async function claimMailLink(prisma: any, hash: string, ticketId?: string): Promise<boolean> {
  const r = await prisma.mailLink.updateMany({ where: { hash, usedAt: null }, data: { usedAt: new Date(), ...(ticketId ? { ticketId } : {}) } });
  return r.count === 1;
}

/** La clé du lien « me désabonner » : liée au compte, sans rien à garder en base. */
export const unsubscribeKey = (userId: string) => createHmac('sha256', jwtSecret()).update(`unsubscribe:${userId}`).digest('base64url');
export const unsubscribeUrl = (site: string, userId: string) => `${site}/unsubscribe#${userId}.${unsubscribeKey(userId)}`;
export function validUnsubscribeKey(userId: string, key: string): boolean {
  const good = Buffer.from(unsubscribeKey(userId)), got = Buffer.from(String(key));
  return good.length === got.length && timingSafeEqual(good, got);
}

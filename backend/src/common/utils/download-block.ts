import { ECONOMY } from './economy';
import { isStaffRole } from './forum-access';

/**
 * Les téléchargements de ce compte sont-ils bloqués en temps normal ? (ratio sous le minimum, ou trop de « hit & run » non régularisés : les mêmes règles
 * que le tracker). Sert à Seeduction TV : un freeleech ou un événement ne l'ouvre pas à un membre bloqué, même si le freeleech lève le blocage par ratio ailleurs.
 */
export interface BlockUser { id: string; role?: string | null; uploaded: bigint; downloaded: bigint; minRatio: number }

/** Un pair vu depuis moins longtemps compte comme « en seed » (même délai que le tracker). */
const SEED_FRESH_MS = 45 * 60_000;

export function ratioBlock(u: Pick<BlockUser, 'uploaded' | 'downloaded' | 'minRatio'>, graceGb: number = ECONOMY.ratioGraceGb): string | null {
  const grace = BigInt(Math.round(graceGb * 1e9));
  const ratio = u.downloaded > 0n ? Number(u.uploaded) / Number(u.downloaded) : Infinity;
  if (u.downloaded > grace && ratio < u.minRatio) return `ton ratio (${ratio.toFixed(2)}) est sous le minimum (${u.minRatio}) : envoie davantage pour le remonter.`;
  return null;
}

export function hnrBlock(unresolved: number, limit: number = ECONOMY.hnrLimit): string | null {
  return unresolved >= limit ? `${unresolved} torrents ont été abandonnés trop tôt : reprends leur seed (page Hit & run) pour te débloquer.` : null;
}

/** La raison du blocage, ou null. Un hit & run « en réparation » (de nouveau en seed) ne compte pas. */
export async function downloadBlock(prisma: any, u: BlockUser, now: Date = new Date()): Promise<string | null> {
  if (isStaffRole(u.role)) return null;
  const ratio = ratioBlock(u);
  if (ratio) return ratio;
  const repairing = (await prisma.peer.findMany({ where: { userId: u.id, isSeeder: true, lastAnnounceAt: { gt: new Date(now.getTime() - SEED_FRESH_MS) } }, select: { torrentId: true }, distinct: ['torrentId'] })).map((p: { torrentId: string }) => p.torrentId);
  const unresolved = await prisma.snatch.count({ where: { userId: u.id, hnr: true, satisfied: false, ...(repairing.length ? { torrentId: { notIn: repairing } } : {}) } });
  return hnrBlock(unresolved);
}

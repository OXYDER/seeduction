import { downloadBlock, type BlockUser } from './download-block';
import { openingPhase, vodEvent, type VodOpening, type VodPhase } from './vod-event';
import { isTemporaryAccess, vodAccess, type VodReason } from './vod';

/** L'accès à Seeduction TV, avec ce qui demande la base : le blocage des téléchargements et, en fin d'ouverture, ce qui était déjà commencé. */
export interface VodUser extends BlockUser { founderAt?: Date | null; donorUntil?: Date | null }

export interface VodDecision {
  reason: VodReason | null;
  /** L'ouverture à tous est en cours (ou finit) mais ce compte est bloqué : pourquoi. */
  blocked: string | null;
  phase: VodPhase;
  opening: VodOpening | null;
}

/** Le blocage est gardé une minute : ces contrôles reviennent à chaque appel de l'application (disques du serveur). */
const blocks = new Map<string, { at: number; value: string | null }>();
async function cachedBlock(prisma: any, u: VodUser, since: string, now: Date): Promise<string | null> {
  const key = `${u.id}:${since}:${u.uploaded}:${u.downloaded}`;
  const hit = blocks.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = await downloadBlock(prisma, u, now);
  if (blocks.size > 2000) blocks.clear();
  blocks.set(key, { at: Date.now(), value });
  return value;
}

export async function vodDecision(prisma: any, u: VodUser, now: Date = new Date()): Promise<VodDecision> {
  const opening = vodEvent.opening;
  const phase = openingPhase(opening, now);
  const via = phase === 'grace' ? 'grace' : opening?.kind;
  const reason = vodAccess(u, now, phase !== 'closed' && opening ? opening.name : null, via);
  if (!reason || !isTemporaryAccess(reason)) return { reason, blocked: null, phase, opening };
  const blocked = await cachedBlock(prisma, u, opening!.since, now);
  return { reason: blocked ? null : reason, blocked, phase, opening };
}

/** En fin d'ouverture : ce titre (ou cet épisode) avait-il été commencé pendant l'ouverture, par le compte ou un de ses profils ? */
export async function startedDuringOpening(prisma: any, accountId: string, torrentId: string, since: string, fileIndex?: number): Promise<boolean> {
  const profiles: { id: string }[] = await prisma.user.findMany({ where: { parentId: accountId }, select: { id: true } });
  const found = await prisma.playbackPosition.findFirst({
    where: { torrentId, userId: { in: [accountId, ...profiles.map((p) => p.id)] }, updatedAt: { gte: new Date(since) }, ...(fileIndex === undefined ? {} : { fileIndex }) },
    select: { id: true },
  });
  return !!found;
}

/** Pour le tracker : le téléchargement fait par Seeduction TV de ce torrent est-il non compté pour ce membre ? */
export async function vodDownloadIsFree(prisma: any, u: VodUser, torrentId: string, now: Date = new Date()): Promise<boolean> {
  const d = await vodDecision(prisma, u, now);
  if (!d.reason) return false;
  if (d.reason !== 'grace') return true;
  return startedDuringOpening(prisma, u.id, torrentId, d.opening!.since);
}

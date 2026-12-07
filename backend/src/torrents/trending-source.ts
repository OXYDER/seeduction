import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';
import { createMemo } from '../common/utils/memo';
import { groupKeyOf } from './group-key';
import { MIN_WATCHED_SECONDS, rankTrends, TREND_WINDOW_DAYS, TrendEntry } from '../common/utils/trending';

const memo = createMemo(300_000, 2);

/**
 * Le classement « Tendances du moment » (voir `rankTrends`), le même pour l'application et le site : les lectures des derniers jours, regroupées par contenu.
 * Calculé pour tout le monde (cinq minutes en mémoire) ; c'est à l'appelant de retirer ce que le membre ne doit pas voir (contenu adulte, enfants).
 */
export function trendingRanking(prisma: PrismaService): Promise<TrendEntry[]> {
  return memo.get('all', async () => {
    const rows = await prisma.$queryRaw<{ tid: string; uid: string; at: Date }[]>(Prisma.sql`
      SELECT p."torrentId" AS tid, p."userId" AS uid, MAX(p."updatedAt") AS at
      FROM "PlaybackPosition" p
      WHERE p."updatedAt" > now() - make_interval(days => ${TREND_WINDOW_DAYS}) AND p."positionSeconds" >= ${MIN_WATCHED_SECONDS}
      GROUP BY p."torrentId", p."userId" LIMIT 20000`);
    if (!rows.length) return [] as TrendEntry[];
    const ts = await prisma.torrent.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.tid))] }, status: 'APPROVED', seeders: { gt: 0 } },
      select: { id: true, name: true, metaSource: true, metaExternalId: true, category: { select: { slug: true } } },
    });
    const keyOf = new Map(ts.map((t) => [t.id, groupKeyOf({ name: t.name, metaSource: t.metaSource, metaExternalId: t.metaExternalId, category: { slug: t.category?.slug } })]));
    return rankTrends(rows.filter((r) => keyOf.has(r.tid)).map((r) => ({ userId: r.uid, torrentId: r.tid, groupKey: keyOf.get(r.tid)!, at: r.at })), Date.now(), 60);
  });
}

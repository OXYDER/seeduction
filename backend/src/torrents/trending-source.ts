import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';
import { createMemo } from '../common/utils/memo';
import { groupKeyOf } from './group-key';
import { ExternalHit, MIN_WATCHED_SECONDS, mergeTrends, rankTrends, rankWeight, TREND_WINDOW_DAYS, TrendEntry } from '../common/utils/trending';

const memo = createMemo(300_000, 2);
const listsMemo = createMemo(6 * 3600_000, 2);
const TMDB_API = (process.env.TMDB_BASE_URL || 'https://api.themoviedb.org/3').replace(/\/$/, '');

type Kind = 'movie' | 'tv';
interface ExternalEntry { kind: Kind; tmdbId: string; weight: number }

const getJson = async (url: string, headers: Record<string, string> = {}): Promise<any> => {
  const r = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

/**
 * Les palmarès du moment, lus chez les sites de référence (six heures en mémoire, et une panne chez eux ne casse rien : on a alors seulement ce que regardent les membres) :
 * TMDB « tendances » (du jour, 100 %, et de la semaine, 70 %) pour les films et les séries, avec la clé TMDB déjà configurée ; Trakt « en tendance » si TRAKT_CLIENT_ID est défini.
 * Ces palmarès suivent naturellement les fêtes (films de Noël en décembre, d'Halloween en octobre, de la Saint-Valentin en février…).
 */
export function externalLists(): Promise<ExternalEntry[]> {
  return listsMemo.get('lists', async () => {
    const out: ExternalEntry[] = [];
    const add = (kind: Kind, ids: unknown[], weight: number) => ids.forEach((id, rank) => { if (id) out.push({ kind, tmdbId: String(id), weight: weight * rankWeight(rank) }); });
    const key = process.env.TMDB_API_KEY;
    const jobs: Promise<void>[] = [];
    if (key) {
      for (const kind of ['movie', 'tv'] as Kind[]) {
        for (const [span, w] of [['day', 1], ['week', 0.7]] as [string, number][]) {
          jobs.push((async () => {
            const pages = await Promise.all([1, 2].map((p) => getJson(`${TMDB_API}/trending/${kind}/${span}?language=fr-FR&page=${p}&api_key=${key}`).catch(() => ({ results: [] }))));
            add(kind, pages.flatMap((p: any) => (Array.isArray(p.results) ? p.results : []).map((x: any) => x?.id)), w);
          })());
        }
      }
    }
    const trakt = process.env.TRAKT_CLIENT_ID;
    if (trakt) {
      for (const [kind, path, field] of [['movie', 'movies', 'movie'], ['tv', 'shows', 'show']] as [Kind, string, string][]) {
        jobs.push(getJson(`https://api.trakt.tv/${path}/trending?limit=40`, { 'trakt-api-key': trakt, 'trakt-api-version': '2' })
          .then((rows: any[]) => add(kind, (Array.isArray(rows) ? rows : []).map((x) => x?.[field]?.ids?.tmdb), 0.8)).catch(() => undefined));
      }
    }
    await Promise.all(jobs.map((j) => j.catch(() => undefined)));
    return out;
  });
}

/** Ceux de ces titres que le catalogue a vraiment (au moins un seeder), regroupés par contenu ; la version proposée est la mieux seedée. */
async function inCatalog(prisma: PrismaService, entries: ExternalEntry[]): Promise<ExternalHit[]> {
  if (!entries.length) return [];
  const ts = await prisma.torrent.findMany({
    where: { status: 'APPROVED', seeders: { gt: 0 }, metaSource: 'tmdb', metaExternalId: { in: [...new Set(entries.map((e) => e.tmdbId))] } },
    orderBy: { seeders: 'desc' }, take: 800,
    select: { id: true, name: true, metaSource: true, metaExternalId: true, category: { select: { slug: true, contentKind: true, parent: { select: { contentKind: true } } } } },
  });
  const hits = new Map<string, ExternalHit>();
  for (const t of ts) {
    const ck = t.category?.contentKind ?? t.category?.parent?.contentKind;
    const kind: Kind | null = ck === 'FILM' ? 'movie' : ck === 'SERIE' ? 'tv' : null;
    if (!kind) continue;
    const weight = entries.filter((e) => e.kind === kind && e.tmdbId === t.metaExternalId).reduce((a, e) => a + e.weight, 0);
    if (weight <= 0) continue;
    const groupKey = groupKeyOf({ name: t.name, metaSource: t.metaSource, metaExternalId: t.metaExternalId, category: { slug: t.category?.slug } });
    if (!hits.has(groupKey)) hits.set(groupKey, { groupKey, torrentId: t.id, weight });
  }
  return [...hits.values()];
}

/**
 * Le classement « Tendances du moment », le même pour l'application et le site : les lectures des derniers jours (`rankTrends`) réunies aux palmarès externes (`mergeTrends`).
 * Calculé pour tout le monde (cinq minutes en mémoire) ; c'est à l'appelant de retirer ce que le membre ne doit pas voir (contenu adulte, enfants).
 */
export function trendingRanking(prisma: PrismaService): Promise<TrendEntry[]> {
  return memo.get('all', async () => {
    const rows = await prisma.$queryRaw<{ tid: string; uid: string; at: Date }[]>(Prisma.sql`
      SELECT p."torrentId" AS tid, p."userId" AS uid, MAX(p."updatedAt") AS at
      FROM "PlaybackPosition" p
      WHERE p."updatedAt" > now() - make_interval(days => ${TREND_WINDOW_DAYS}) AND p."positionSeconds" >= ${MIN_WATCHED_SECONDS}
      GROUP BY p."torrentId", p."userId" LIMIT 20000`);
    const external = await externalLists().then((l) => inCatalog(prisma, l)).catch(() => [] as ExternalHit[]);
    if (!rows.length) return mergeTrends([], external);
    const ts = await prisma.torrent.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.tid))] }, status: 'APPROVED', seeders: { gt: 0 } },
      select: { id: true, name: true, metaSource: true, metaExternalId: true, category: { select: { slug: true } } },
    });
    const keyOf = new Map(ts.map((t) => [t.id, groupKeyOf({ name: t.name, metaSource: t.metaSource, metaExternalId: t.metaExternalId, category: { slug: t.category?.slug } })]));
    return mergeTrends(rankTrends(rows.filter((r) => keyOf.has(r.tid)).map((r) => ({ userId: r.uid, torrentId: r.tid, groupKey: keyOf.get(r.tid)!, at: r.at })), Date.now(), 200), external);
  });
}

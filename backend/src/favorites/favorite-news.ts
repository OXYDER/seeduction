/**
 * « Du nouveau dans mes favoris » : un nouvel épisode d'un balado ou d'une série gardés (ou d'un de leurs épisodes), un autre film de la saga
 * d'un film de « Ma liste ». Seulement ce qui est arrivé après la mise en favori. La cloche du site prévient le compte (catégorie « favorites »,
 * réglable) ; Seeduction TV montre en plus une rangée au profil.
 */
import { groupKeyOf } from '../torrents/group-key';
import { compareEp, epLabel, seriesKeyOf, torrentEp } from '../common/utils/series-follow';
import { numOf } from '../common/utils/watch-progress';

const DAY = 86_400_000;
/** Au-delà, ce n'est plus une nouveauté. */
const PODCAST_WINDOW = 14 * DAY;
export const NEWS_WINDOW = 21 * DAY;

const TORRENT = { id: true, name: true, season: true, episode: true, metaSource: true, metaExternalId: true, metadata: true, uploaderId: true, createdAt: true, approvedAt: true } as const;

type Numbered = { season?: string | null; episode?: string | null };

/**
 * Est-ce un épisode (ou une saison) que le site n'avait pas encore ? `others` : les autres releases de la série déjà là. Une autre qualité d'un
 * épisode présent, ou un vieil épisode qu'on ajoute au catalogue, n'est pas une nouveauté.
 */
export function isNewEpisode(t: Numbered, others: Numbered[]): boolean {
  const season = numOf(t.season);
  if (season === null) return false;
  const ep = torrentEp(t);
  return others.every((o) => {
    const s = numOf(o.season);
    if (s === null || s < season) return true;
    const theirs = torrentEp(o);
    return !!ep && !!theirs && compareEp(theirs, ep) < 0;
  });
}

const collectionOf = (metadata: unknown): { id: number | string; name: string } | null => {
  const c = (metadata as any)?.collection;
  return c?.id != null ? { id: c.id, name: String(c.name ?? '').replace(/\s*[-–:]?\s*(saga|collection)\s*$/i, '') || String(c.name ?? '') } : null;
};

const titleIn = (t: { name: string; metadata?: unknown }): string => {
  const main = (t.metadata as any)?.titles?.[0]?.title;
  return typeof main === 'string' && main.trim() ? main.trim() : t.name;
};

/** Les favoris sont rangés par profil ; la cloche, elle, est celle du compte. */
async function accountsOf(prisma: any, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, parentId: true } });
  return [...new Set<string>(users.map((u: any) => u.parentId ?? u.id))];
}

async function send(notifications: any, accounts: string[], note: { groupKey: string; title: string; titleMany: string; body: string; link?: string }): Promise<number> {
  let sent = 0;
  for (const userId of accounts) {
    await notifications.notify({ userId, type: 'ANNOUNCEMENT', category: 'favorites', ...note }).then((n: unknown) => { if (n) sent++; }).catch(() => undefined);
  }
  return sent;
}

/** Des épisodes viennent d'arriver dans un balado qu'on connaissait déjà. */
export async function notifyPodcastNews(prisma: any, notifications: any, podcastId: string, episodes: { title: string; publishedAt: Date }[]): Promise<number> {
  const recent = episodes.filter((e) => e.publishedAt.getTime() > Date.now() - PODCAST_WINDOW).sort((a, b) => +b.publishedAt - +a.publishedAt);
  if (!recent.length) return 0;
  const where = { podcastId, createdAt: { lt: recent[0].publishedAt } };
  const [shows, kept] = await Promise.all([
    prisma.podcastFavorite.findMany({ where, select: { userId: true } }),
    prisma.podcastEpisodeFavorite.findMany({ where, select: { userId: true } }),
  ]);
  const accounts = await accountsOf(prisma, [...shows, ...kept].map((f: any) => f.userId));
  if (!accounts.length) return 0;
  const show = await prisma.podcast.findUnique({ where: { id: podcastId }, select: { title: true, hidden: true } });
  if (!show || show.hidden) return 0;
  return send(notifications, accounts, {
    groupKey: `podcast:${podcastId}`, title: `🎙 Nouvel épisode : ${show.title}`, titleMany: `🎙 De nouveaux épisodes : ${show.title}`, body: recent[0].title,
  });
}

/** Un torrent vient d'être approuvé pour la première fois : nouvel épisode d'une série gardée, ou nouveau film d'une saga de « Ma liste ». */
export async function notifyTorrentNews(prisma: any, notifications: any, torrentId: string): Promise<number> {
  const t = await prisma.torrent.findUnique({ where: { id: torrentId }, select: TORRENT });
  if (!t || t.metaSource !== 'tmdb' || !t.metaExternalId) return 0;
  const same = { metaSource: t.metaSource, metaExternalId: t.metaExternalId };
  const others = await prisma.torrent.findMany({ where: { ...same, status: 'APPROVED', id: { not: t.id } }, select: { season: true, episode: true }, take: 2000 });
  const link = `/torrents/${t.id}`;

  if (seriesKeyOf(t)) {
    if (!isNewEpisode(t, others)) return 0;
    const [mine, episodes, followers] = await Promise.all([
      prisma.favorite.findMany({ where: { torrent: same }, select: { userId: true } }),
      prisma.vodEpisodeFavorite.findMany({ where: { series: groupKeyOf({ name: t.name, ...same }) }, select: { userId: true } }),
      // Qui suit déjà la série reçoit l'avis du suivi : pas deux fois.
      prisma.seriesFollow.findMany({ where: same, select: { userId: true } }),
    ]);
    const skip = new Set<string>([t.uploaderId, ...followers.map((f: any) => f.userId)]);
    const accounts = (await accountsOf(prisma, [...mine, ...episodes].map((f: any) => f.userId))).filter((id) => !skip.has(id));
    const ep = torrentEp(t);
    const what = ep ? epLabel(ep) : `saison ${numOf(t.season)}`;
    const title = titleIn(t);
    return send(notifications, accounts, { groupKey: `favseries:${t.metaExternalId}`, title: `📺 ${title} : ${what} est disponible`, titleMany: `📺 ${title} : de nouveaux épisodes`, body: t.name, link });
  }

  const saga = collectionOf(t.metadata);
  if (!saga || others.length) return 0; // une autre version d'un film déjà là
  const mine = await prisma.favorite.findMany({ where: { torrent: { metadata: { path: ['collection', 'id'], equals: saga.id }, metaExternalId: { not: t.metaExternalId } } }, select: { userId: true } });
  const accounts = (await accountsOf(prisma, mine.map((f: any) => f.userId))).filter((id) => id !== t.uploaderId);
  return send(notifications, accounts, { groupKey: `saga:${saga.id}`, title: `🎬 Saga ${saga.name} : « ${titleIn(t)} » est là`, titleMany: `🎬 Saga ${saga.name} : de nouveaux films`, body: t.name, link });
}

/** La rangée « Nouveau dans tes favoris » de Seeduction TV : un titre par série ou par film, le plus récent d'abord. */
export async function newTitlesFor(prisma: any, userId: string, now = Date.now()): Promise<string[]> {
  const [favorites, episodes] = await Promise.all([
    prisma.favorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200, select: { createdAt: true, torrent: { select: { metaSource: true, metaExternalId: true, metadata: true } } } }),
    prisma.vodEpisodeFavorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200, select: { createdAt: true, series: true } }),
  ]);
  const series = new Map<string, Date>(), sagas = new Map<string, { id: number | string; since: Date; films: Set<string> }>();
  const watch = (id: string, at: Date) => { const old = series.get(id); if (!old || at < old) series.set(id, at); };
  for (const f of favorites) {
    const t = f.torrent;
    if (!t || t.metaSource !== 'tmdb' || !t.metaExternalId) continue;
    if (seriesKeyOf(t)) { watch(t.metaExternalId, f.createdAt); continue; }
    const saga = collectionOf(t.metadata);
    if (!saga) continue;
    const known = sagas.get(String(saga.id)) ?? { id: saga.id, since: f.createdAt, films: new Set<string>() };
    if (f.createdAt < known.since) known.since = f.createdAt;
    known.films.add(t.metaExternalId);
    sagas.set(String(saga.id), known);
  }
  for (const e of episodes) { const id = /^m:tmdb:(.+)$/.exec(e.series)?.[1]; if (id) watch(id, e.createdAt); }
  if (!series.size && !sagas.size) return [];

  const candidates = await prisma.torrent.findMany({
    where: {
      status: 'APPROVED', metaSource: 'tmdb', approvedAt: { gt: new Date(now - NEWS_WINDOW) },
      OR: [...(series.size ? [{ metaExternalId: { in: [...series.keys()] } }] : []), ...[...sagas.values()].map((s) => ({ metadata: { path: ['collection', 'id'], equals: s.id } }))],
    },
    orderBy: { approvedAt: 'desc' }, take: 60, select: TORRENT,
  });
  const out: string[] = [], done = new Set<string>();
  for (const c of candidates) {
    if (done.has(c.metaExternalId)) continue;
    const isSeries = !!seriesKeyOf(c);
    const saga = isSeries ? null : collectionOf(c.metadata);
    const film = saga ? sagas.get(String(saga.id)) : undefined;
    const since = isSeries ? series.get(c.metaExternalId) : film && !film.films.has(c.metaExternalId) ? film.since : undefined;
    if (!since || c.approvedAt <= since) continue;
    const before = await prisma.torrent.findMany({ where: { metaSource: 'tmdb', metaExternalId: c.metaExternalId, status: 'APPROVED', createdAt: { lt: c.createdAt } }, select: { season: true, episode: true }, take: 2000 });
    if (isSeries ? !isNewEpisode(c, before) : before.length > 0) continue;
    done.add(c.metaExternalId);
    out.push(c.id);
  }
  return out;
}

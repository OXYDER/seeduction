import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { loadPerms } from '../common/utils/family-perms';
import { NEWS_WINDOW } from '../favorites/favorite-news';
import { STATION_CARD } from '../radio/radio.service';
import { VodService, type VodViewer } from '../vod/vod.service';
import { CHART_GENRES, appleList, trendingList } from './podcast-charts';
import { CARD, PodcastsService, SHOWN } from './podcasts.service';
import { popularPodcasts, popularStations } from './popularity';

const QC = { hidden: false, offline: false, countryCode: 'CA', province: 'QC' };
const BY_POPULARITY = [{ popularity: 'desc' as const }, { name: 'asc' as const }];

/** Alterne les deux listes pour qu'une rangée ne soit pas que des balados ou que des radios. */
export function mix<T>(shows: T[], radios: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(shows.length, radios.length); i++) {
    if (i * 2 < shows.length) out.push(...shows.slice(i * 2, i * 2 + 2));
    if (i < radios.length) out.push(radios[i]);
  }
  return out;
}

/**
 * Les trois rangées de l'accueil de Seeduction TV : « Continuer à écouter » (ce que ce profil a commencé ou mis récemment), « Pour toi »
 * (mêmes créateurs, mêmes catégories ou genres, avec la raison) et « Populaires au Québec ». Des règles simples, rien de secret.
 */
@Injectable()
export class ListeningService {
  constructor(private prisma: PrismaService, private vod: VodService, private podcasts: PodcastsService) {}

  private async gate(viewer: VodViewer): Promise<void> {
    await this.vod.assertAccess(viewer.accountId);
    if (viewer.userId !== viewer.accountId && (await loadPerms(this.prisma, viewer.userId)).kids) throw new NotFoundException('L’écoute n’est pas offerte sur ce profil.');
  }

  private async shows(ids: string[]) {
    if (!ids.length) return new Map<string, any>();
    return new Map((await this.prisma.podcast.findMany({ where: { id: { in: ids }, hidden: false }, select: CARD })).map((s) => [s.id, s as any]));
  }

  private async stations(ids: string[]) {
    if (!ids.length) return new Map<string, any>();
    return new Map((await this.prisma.radioStation.findMany({ where: { id: { in: ids }, hidden: false, offline: false }, select: STATION_CARD })).map((s) => [s.id, s as any]));
  }

  async home(viewer: VodViewer) {
    await this.gate(viewer);
    const userId = viewer.userId;
    const [progress, favorites, listens, radioFavorites] = await Promise.all([
      this.prisma.podcastProgress.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take: 200 }),
      this.prisma.podcastFavorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.radioListen.findMany({ where: { userId }, orderBy: { lastAt: 'desc' }, take: 40 }),
      this.prisma.radioFavorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const myShowIds = [...new Set([...progress.map((p) => p.podcastId), ...favorites.map((f) => f.podcastId)])];
    const myStationIds = [...new Set([...listens.map((l) => l.stationId), ...radioFavorites.map((f) => f.stationId)])];
    const [myShows, myStations] = await Promise.all([this.shows(myShowIds), this.stations(myStationIds)]);
    const [resume, forYou, popular] = await Promise.all([
      this.resume(progress, listens, myShows, myStations),
      this.forYou(myShowIds.map((id) => myShows.get(id)).filter(Boolean), myStationIds.map((id) => myStations.get(id)).filter(Boolean), myShowIds, myStationIds),
      this.popular(),
    ]);
    return { resume, forYou, popular, news: await this.news(userId, favorites, progress) };
  }

  /** Le dernier épisode pas encore commencé de chaque balado gardé (ou dont on garde un épisode), sorti depuis la mise en favori. */
  private async news(userId: string, favorites: any[], progress: any[]) {
    const kept = await this.prisma.podcastEpisodeFavorite.findMany({ where: { userId } });
    const since = new Map<string, Date>();
    for (const f of [...favorites, ...kept]) { const old = since.get(f.podcastId); if (!old || f.createdAt < old) since.set(f.podcastId, f.createdAt); }
    if (!since.size) return [];
    const rows = await this.prisma.podcastEpisode.findMany({ where: { podcastId: { in: [...since.keys()] }, publishedAt: { gt: new Date(Date.now() - NEWS_WINDOW) } }, orderBy: { publishedAt: 'desc' }, take: 300 });
    const begun = new Set(progress.filter((p) => p.done || p.position > 10).map((p) => p.episodeId));
    const latest = new Map<string, any>();
    for (const e of rows) if (!latest.has(e.podcastId) && e.publishedAt > since.get(e.podcastId)! && !begun.has(e.id)) latest.set(e.podcastId, e);
    const shows = await this.shows([...latest.keys()]);
    return [...latest.values()].slice(0, 12).flatMap((e) => {
      const s = shows.get(e.podcastId);
      return s ? [{ kind: 'episode', reason: '🔔 Nouveau', episode: { ...e, position: 0, done: false, show: { id: s.id, title: s.title, image: s.image } } }] : [];
    });
  }

  private async resume(progress: any[], listens: any[], shows: Map<string, any>, stations: Map<string, any>) {
    const open = progress.filter((p) => !p.done && p.position > 10).slice(0, 12);
    const episodes = open.length ? new Map((await this.prisma.podcastEpisode.findMany({ where: { id: { in: open.map((o) => o.episodeId) } } })).map((e) => [e.id, e])) : new Map();
    const items: { at: Date; item: any }[] = [];
    for (const p of open) {
      const e: any = episodes.get(p.episodeId), s = shows.get(p.podcastId);
      if (e && s) items.push({ at: p.updatedAt, item: { kind: 'episode', episode: { ...e, position: p.position, done: false, show: { id: s.id, title: s.title, image: s.image } } } });
    }
    for (const l of listens.slice(0, 10)) {
      const station = stations.get(l.stationId);
      if (station) items.push({ at: l.lastAt, item: { kind: 'radio', station } });
    }
    return items.sort((a, b) => +b.at - +a.at).slice(0, 16).map((x) => x.item);
  }

  private async forYou(mine: any[], stations: any[], heardShows: string[], heardStations: string[]) {
    const [shows, radios] = await Promise.all([this.suggestedShows(mine, new Set(heardShows)), this.suggestedStations(stations, new Set(heardStations))]);
    return mix<any>(shows, radios);
  }

  private async suggestedShows(mine: any[], heard: Set<string>) {
    if (!mine.length) return [];
    const categories = [...new Set<string>(mine.flatMap((s) => s.categories ?? []))];
    const authors = [...new Set<string>(mine.map((s) => s.author).filter(Boolean))];
    const genres = CHART_GENRES.filter((g) => g.category && categories.includes(g.category));
    // Quelqu'un qui n'écoute que du français ne se fait pas proposer le palmarès anglophone.
    const french = mine.every((s) => s.quebec || /^fr/i.test(s.language ?? ''));
    const lists = genres.flatMap((g) => [appleList('fr', g.id), trendingList(g.id), ...(french ? [] : [appleList('ca', g.id)])]);
    const ranks = new Map<string, number>();
    if (lists.length) {
      for (const r of await this.prisma.podcastChart.findMany({ where: { list: { in: lists }, rank: { lt: 41 } } })) ranks.set(r.podcastId, Math.min(r.rank, ranks.get(r.podcastId) ?? 99));
    }
    const either: any[] = [
      ...(ranks.size ? [{ id: { in: [...ranks.keys()] } }] : []),
      ...(categories.length ? [{ quebec: true, categories: { hasSome: categories } }] : []),
      ...(authors.length ? [{ author: { in: authors } }] : []),
    ];
    if (!either.length) return [];
    const pool = await this.prisma.podcast.findMany({ where: { AND: [SHOWN, { OR: either }] }, orderBy: { lastEpisodeAt: { sort: 'desc', nulls: 'last' } }, take: 600, select: CARD });
    const homes = new Map((await popularPodcasts(this.prisma)).map((p) => [p.id, p.homes]));
    return pool.filter((s) => !heard.has(s.id)).map((s) => {
      const twin = s.author ? mine.find((m) => m.author === s.author) : undefined;
      const shared = (s.categories ?? []).filter((c) => categories.includes(c));
      const like = twin ?? mine.find((m) => (m.categories ?? []).includes(shared[0]));
      const rank = ranks.get(s.id);
      const score = (twin ? 5 : 0) + shared.length * 2 + (s.quebec ? 2 : 0) + (rank ? (41 - rank) / 10 : 0) + (homes.get(s.id) ?? 0);
      return { score, like, item: { kind: 'show', show: s, reason: like ? (twin ? `Du même créateur que « ${like.title} »` : `Parce que tu écoutes « ${like.title} »`) : null } };
    }).filter((x) => x.like).sort((a, b) => b.score - a.score || a.item.show.title.localeCompare(b.item.show.title)).slice(0, 14).map((x) => x.item);
  }

  private async suggestedStations(mine: any[], heard: Set<string>) {
    const genres = new Set<string>(mine.flatMap((s) => s.genres ?? []));
    if (!genres.size) return [];
    const pool = await this.prisma.radioStation.findMany({ where: QC, orderBy: BY_POPULARITY, take: 300, select: STATION_CARD });
    return pool.filter((s) => !heard.has(s.id)).flatMap((s) => {
      const like = mine.find((m) => (m.genres ?? []).some((g: string) => (s.genres ?? []).includes(g)));
      return like ? [{ kind: 'radio', station: s, reason: `Dans le même genre que « ${like.name} »` }] : [];
    }).slice(0, 6);
  }

  /** D'abord ce que les membres écoutent (trois foyers au moins), complété par le palmarès « Québec » et les radios d'ici les plus suivies. */
  private async popular() {
    const [podcasts, radios] = await Promise.all([popularPodcasts(this.prisma), popularStations(this.prisma)]);
    const showIds = [...new Set([...podcasts.slice(0, 8).map((p) => p.id), ...(await this.podcasts.quebecChart(CHART_GENRES[0], 20))])];
    const shows = showIds.length ? new Map((await this.prisma.podcast.findMany({ where: { id: { in: showIds }, ...SHOWN }, select: CARD })).map((s) => [s.id, s])) : new Map();
    const liked = await this.stations(radios.slice(0, 6).map((r) => r.id));
    const local = await this.prisma.radioStation.findMany({ where: QC, orderBy: BY_POPULARITY, take: 8, select: STATION_CARD });
    const stations = new Map<string, any>();
    for (const r of radios.slice(0, 6)) { const s = liked.get(r.id); if (s) stations.set(s.id, s); }
    for (const s of local) if (stations.size < 8) stations.set(s.id, s);
    return mix<any>(
      showIds.map((id) => shows.get(id)).filter(Boolean).slice(0, 14).map((show) => ({ kind: 'show', show })),
      [...stations.values()].map((station) => ({ kind: 'radio', station })),
    );
  }
}

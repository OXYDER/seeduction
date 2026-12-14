import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { AdultService } from '../adult/adult.service';
import { LIST_SELECT, attachListExtras, toListRow } from '../torrents/torrents.service';

@Injectable()
export class FavoritesService {
  constructor(private prisma: PrismaService, private adult: AdultService) {}

  async list(userId: string) {
    const hidden = await this.adult.hiddenFor(userId);
    const rows = await this.prisma.favorite.findMany({
      where: { userId, torrent: { status: 'APPROVED', ...(hidden.length ? { categoryId: { notIn: hidden } } : {}) } },
      orderBy: { createdAt: 'desc' },
      include: { torrent: { select: LIST_SELECT } },
    });
    const torrents = await attachListExtras(this.prisma, rows.map((r) => r.torrent as any));
    return rows.map(({ createdAt }, i) => ({ ...toListRow(torrents[i]), favoritedAt: createdAt }));
  }

  async ids(userId: string) {
    const rows = await this.prisma.favorite.findMany({ where: { userId }, select: { torrentId: true } });
    return rows.map((r) => r.torrentId);
  }

  /** Lire et retirer ses propres favoris ne demande aucun droit particulier ; en ajouter passe par les routes de Seeduction TV. */
  async media(userId: string) {
    const hidden = await this.adult.hiddenFor(userId);
    const newest = { where: { userId }, orderBy: { createdAt: 'desc' as const }, take: 500 };
    const [episodes, radios, podcasts, kept] = await Promise.all([
      this.prisma.vodEpisodeFavorite.findMany(newest), this.prisma.radioFavorite.findMany(newest),
      this.prisma.podcastFavorite.findMany(newest), this.prisma.podcastEpisodeFavorite.findMany(newest),
    ]);
    const torrents = new Map((await this.prisma.torrent.findMany({
      where: { id: { in: episodes.map((e) => e.torrentId) }, ...(hidden.length ? { categoryId: { notIn: hidden } } : {}) }, select: { id: true, status: true },
    })).map((t) => [t.id, t]));
    const stations = new Map((await this.prisma.radioStation.findMany({
      where: { id: { in: radios.map((r) => r.stationId) } }, select: { id: true, name: true, logo: true, city: true, province: true, countryCode: true, band: true, frequency: true },
    })).map((s) => [s.id, s]));
    const audio = await this.prisma.podcastEpisode.findMany({ where: { id: { in: kept.map((k) => k.episodeId) } }, select: { id: true, title: true, publishedAt: true, podcastId: true } });
    const shows = new Map((await this.prisma.podcast.findMany({
      where: { id: { in: [...podcasts.map((p) => p.podcastId), ...audio.map((a) => a.podcastId)] } }, select: { id: true, title: true, author: true, image: true },
    })).map((p) => [p.id, p]));
    const byId = new Map(audio.map((a) => [a.id, a]));
    return {
      episodes: episodes.filter((e) => torrents.has(e.torrentId)).map((e) => ({
        ref: `${e.series}|${e.slot}`, title: e.title, season: e.season, episode: e.episode, cover: e.cover, addedAt: e.createdAt,
        torrentId: torrents.get(e.torrentId)!.status === 'APPROVED' ? e.torrentId : null,
      })),
      radios: radios.flatMap((r) => { const s = stations.get(r.stationId); return s ? [{ ...s, ref: s.id, addedAt: r.createdAt }] : []; }),
      podcasts: podcasts.flatMap((p) => { const s = shows.get(p.podcastId); return s ? [{ ...s, ref: s.id, addedAt: p.createdAt }] : []; }),
      podcastEpisodes: kept.flatMap((k) => {
        const e = byId.get(k.episodeId), s = e ? shows.get(e.podcastId) : undefined;
        return e && s ? [{ ref: e.id, title: e.title, show: s.title, image: s.image, publishedAt: e.publishedAt, addedAt: k.createdAt }] : [];
      }),
    };
  }

  async removeMedia(userId: string, type: string, ref: string) {
    const value = String(ref ?? '');
    if (!value) throw new BadRequestException('Favori inconnu.');
    if (type === 'radio') await this.prisma.radioFavorite.deleteMany({ where: { userId, stationId: value } });
    else if (type === 'podcast') await this.prisma.podcastFavorite.deleteMany({ where: { userId, podcastId: value } });
    else if (type === 'podcast-episode') await this.prisma.podcastEpisodeFavorite.deleteMany({ where: { userId, episodeId: value } });
    else if (type === 'episode') {
      const bar = value.lastIndexOf('|');
      await this.prisma.vodEpisodeFavorite.deleteMany({ where: { userId, series: value.slice(0, bar), slot: value.slice(bar + 1) } });
    } else throw new BadRequestException('Favori inconnu.');
    return { favorite: false };
  }

  async add(userId: string, torrentId: string) {
    const torrent = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { id: true } });
    if (!torrent) throw new NotFoundException('Torrent introuvable');
    await this.prisma.favorite.upsert({
      where: { userId_torrentId: { userId, torrentId } },
      update: {},
      create: { userId, torrentId },
    });
    return { favorite: true };
  }

  async remove(userId: string, torrentId: string) {
    await this.prisma.favorite.deleteMany({ where: { userId, torrentId } });
    return { favorite: false };
  }
}

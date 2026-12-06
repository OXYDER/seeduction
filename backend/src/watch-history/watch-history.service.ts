import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { AdultService } from '../adult/adult.service';
import { releaseTitle } from '../torrents/group-key';
import { episodeLabel, parseEpisode, videoFiles } from '../common/utils/vod';
import { numOf, seriesTitleOf } from '../common/utils/watch-progress';

export interface HistoryQuery { profileId?: string; q?: string; before?: string; limit?: number }

/** À partir de là, un film ou un épisode compte comme vu (même seuil que Seeduction TV). */
const SEEN_PERCENT = 92;

/**
 * Historique de visionnement, tiré des positions de lecture déjà gardées pour « Reprendre » (une ligne par fichier, datée de la dernière fois qu'il a été regardé) :
 * rien de plus n'est écrit. Le contenu adulte n'y figure jamais, ni pour la famille ni pour l'équipe.
 */
@Injectable()
export class WatchHistoryService {
  constructor(private prisma: PrismaService, private adult: AdultService) {}

  /** La famille : le profil principal et ses profils (ou l'un d'eux). Un identifiant hors de la famille ne donne rien. */
  async family(accountId: string, query: HistoryQuery) {
    const profiles = await this.prisma.user.findMany({ where: { parentId: accountId }, select: { id: true } });
    const ids = [accountId, ...profiles.map((p) => p.id)];
    return this.list(query.profileId ? ids.filter((id) => id === query.profileId) : ids, query);
  }

  /** Mon historique : un membre sans profil ne voit que ses propres visionnements ; le profil principal d'un compte famille voit aussi ceux de ses profils ; un profil voit les siens. */
  async mine(user: { userId: string; accountId?: string }, query: HistoryQuery) {
    if (!user.accountId || user.accountId === user.userId) return this.family(user.userId, query);
    return this.list([user.userId], { ...query, profileId: undefined });
  }

  /** L'équipe : tous les membres, ou ceux dont le pseudo (ou le nom de profil) contient la recherche, avec les profils de leur famille. */
  async everyone(query: HistoryQuery) {
    const q = String(query.q ?? '').trim().slice(0, 40);
    if (!q) return this.list(null, query);
    const found = await this.prisma.user.findMany({
      where: { OR: [{ username: { contains: q, mode: 'insensitive' } }, { profileName: { contains: q, mode: 'insensitive' } }] },
      select: { id: true }, take: 100,
    });
    const ids = found.map((u) => u.id);
    const profiles = ids.length ? await this.prisma.user.findMany({ where: { parentId: { in: ids } }, select: { id: true } }) : [];
    return this.list([...new Set([...ids, ...profiles.map((p) => p.id)])], query);
  }

  private async list(userIds: string[] | null, query: HistoryQuery) {
    const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit)) || 40));
    if (userIds && userIds.length === 0) return { items: [], next: null };
    const before = query.before ? new Date(query.before) : null;
    const adult = await this.adult.adultCategoryIds();
    const rows = await this.prisma.playbackPosition.findMany({
      where: {
        ...(userIds ? { userId: { in: userIds } } : {}),
        ...(before && !Number.isNaN(before.getTime()) ? { updatedAt: { lt: before } } : {}),
        ...(adult.length ? { torrent: { categoryId: { notIn: adult } } } : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: limit,
      select: {
        id: true, userId: true, torrentId: true, fileIndex: true, positionSeconds: true, durationSeconds: true, updatedAt: true,
        torrent: { select: { name: true, coverImage: true, season: true, episode: true, metadata: true, fileList: true } },
      },
    });

    const watcherIds = [...new Set(rows.map((r) => r.userId))];
    const select = { id: true, username: true, profileName: true, avatarUrl: true, parentId: true } as const;
    const watchers = watcherIds.length ? await this.prisma.user.findMany({ where: { id: { in: watcherIds } }, select }) : [];
    const accountIds = [...new Set(watchers.map((w) => w.parentId).filter((id): id is string => !!id))];
    const accounts = accountIds.length ? await this.prisma.user.findMany({ where: { id: { in: accountIds } }, select: { id: true, username: true } }) : [];
    const accountName = new Map(accounts.map((a) => [a.id, a.username] as [string, string]));
    const who = new Map(watchers.map((w) => [w.id, w] as const));

    return {
      items: rows.map((r) => {
        const w = who.get(r.userId);
        const t = r.torrent;
        const episode = episodeOf(t, r.fileIndex);
        const percent = r.durationSeconds ? Math.min(100, Math.round((r.positionSeconds / r.durationSeconds) * 100)) : null;
        const known = (t.metadata as any)?.title;
        return {
          id: r.id, at: r.updatedAt,
          member: {
            id: r.userId,
            accountId: w?.parentId ?? r.userId,
            account: (w?.parentId ? accountName.get(w.parentId) : w?.username) ?? '(membre supprimé)',
            profile: w?.parentId ? w.profileName ?? w.username : null,
            avatarUrl: w?.avatarUrl ?? null,
          },
          torrentId: r.torrentId,
          title: typeof known === 'string' && known.trim() ? known.trim() : episode ? seriesTitleOf(t.name) : releaseTitle(t.name),
          episode: episode ? episodeLabel(episode.season, episode.episode) : null,
          cover: t.coverImage ?? null,
          percent, seen: percent !== null && percent >= SEEN_PERCENT,
          positionSeconds: r.positionSeconds, durationSeconds: r.durationSeconds,
        };
      }),
      next: rows.length === limit ? rows[rows.length - 1].updatedAt : null,
    };
  }
}

/** L'épisode regardé : celui du torrent s'il n'en contient qu'un, sinon celui du nom du fichier (saison complète). */
function episodeOf(t: { season: string | null; episode: string | null; fileList: unknown }, fileIndex: number) {
  const season = numOf(t.season), episode = numOf(t.episode);
  if (season !== null && episode !== null) return { season, episode };
  const file = videoFiles(t.fileList).find((f) => f.index === fileIndex);
  return file ? parseEpisode(file.path) : null;
}

import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SEED_FRESH_MS } from '../common/utils/economy';
import { localDay } from '../common/utils/series-follow';
import type { VodViewer } from './vod.service';

/** Un téléchargement terminé depuis moins longtemps prouve que le partageur fonctionne : la panne est ailleurs. */
export const STALL_WORKED_MS = 6 * 3600_000;
/** Nombre d'avis qu'un même compte peut envoyer par jour (pour qu'un script ne puisse pas écrire à tout le monde). */
export const STALL_PER_ACCOUNT = 5;
const RESEED_MAX = 200;

/** 'sent' : avis parti ; 'already' : déjà fait aujourd'hui ; 'no' : rien ne montre que la panne vient du partageur. */
export type StallState = 'sent' | 'already' | 'no';

/**
 * Seeduction TV : une vidéo ne démarre pas à cause du partage. L'application le signale toute seule. L'uploader reçoit un avis et ceux qui ont déjà téléchargé le torrent
 * une demande de reseed, une seule fois par torrent et par jour (heure du Québec). Le nom de la personne qui regarde n'est jamais transmis.
 *
 * La télé ne le signale que si elle n'arrive pas à joindre le partageur, même par une connexion directe. Le site ne se connecte jamais lui-même à un membre
 * (cela lui montrerait l'adresse du serveur) : il vérifie seulement qu'il y a au plus un partageur, et que personne n'a réussi à télécharger récemment.
 */
@Injectable()
export class VodStallService {
  private readonly logger = new Logger(VodStallService.name);
  private sentToday = new Map<string, { day: string; count: number }>();

  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  private async look(viewer: VodViewer, torrentId: string) {
    const t = await this.prisma.torrent.findUnique({
      where: { id: torrentId },
      select: { id: true, name: true, status: true, uploaderId: true, stallAlertAt: true, reseedRequestedAt: true, updatedAt: true },
    });
    const no = { state: 'no' as const, t: null };
    if (!t || t.status !== 'APPROVED') return no;
    const now = Date.now();
    const seeders = await this.prisma.peer.findMany({
      where: { torrentId, isSeeder: true, lastAnnounceAt: { gt: new Date(now - SEED_FRESH_MS) } }, select: { userId: true }, distinct: ['userId'],
    });
    if (seeders.length > 1 || seeders.some((p) => p.userId === viewer.accountId || p.userId === viewer.userId)) return no;
    if (seeders.length === 1 && (await this.prisma.snatch.findFirst({ where: { torrentId, completedAt: { gt: new Date(now - STALL_WORKED_MS) } }, select: { id: true } }))) return no;
    const already = !!t.stallAlertAt && localDay(t.stallAlertAt) === localDay(now);
    return { state: already ? ('already' as const) : ('can' as const), t };
  }

  async warn(viewer: VodViewer, torrentIdRaw: unknown): Promise<{ state: StallState; reseed: number }> {
    const { state, t } = await this.look(viewer, String(torrentIdRaw ?? ''));
    if (state !== 'can' || !t) return { state: state === 'already' ? 'already' : 'no', reseed: 0 };
    const day = localDay();
    const mine = this.sentToday.get(viewer.accountId);
    const count = mine?.day === day ? mine.count : 0;
    if (count >= STALL_PER_ACCOUNT) return { state: 'no', reseed: 0 };

    // Une demande de reseed déjà partie aujourd'hui (bouton du site) n'est pas répétée.
    const askReseed = !t.reseedRequestedAt || localDay(t.reseedRequestedAt) !== day;
    const now = new Date();
    // La condition sur l'ancienne valeur fait qu'un seul de deux appuis simultanés envoie ; `updatedAt` inchangé : le torrent ne remonte pas dans les listes.
    const claim = await this.prisma.torrent.updateMany({
      where: { id: t.id, stallAlertAt: t.stallAlertAt },
      data: { stallAlertAt: now, updatedAt: t.updatedAt, ...(askReseed ? { reseedRequestedAt: now } : {}) },
    });
    if (!claim.count) return { state: 'already', reseed: 0 };
    this.sentToday.set(viewer.accountId, { day, count: count + 1 });

    const link = `/torrents/${t.id}`;
    if (t.uploaderId !== viewer.accountId) {
      await this.notifications.notify({
        userId: t.uploaderId, type: 'RESEED_REQUEST', category: 'torrents', link, groupKey: `stall:${t.id}`, title: `📺 « ${t.name.slice(0, 80)} » ne démarre pas`,
        body: "Un membre essaie de le regarder sans réussir à joindre le partage. Vérifie que ton logiciel est ouvert, que le torrent est en seed et que ton port est ouvert.",
      });
    }
    const snatchers = askReseed
      ? await this.prisma.snatch.findMany({
        where: { torrentId: t.id, userId: { notIn: [viewer.accountId, viewer.userId, t.uploaderId] } },
        select: { userId: true }, distinct: ['userId'], orderBy: { completedAt: 'desc' }, take: RESEED_MAX,
      })
      : [];
    // Sans faire attendre la télé : il peut y avoir beaucoup de monde à prévenir.
    void this.askReseed(snatchers.map((s) => s.userId), t.id, t.name);
    return { state: 'sent', reseed: snatchers.length };
  }

  private async askReseed(userIds: string[], torrentId: string, name: string) {
    for (const userId of userIds) {
      try {
        await this.notifications.notify({
          userId, type: 'RESEED_REQUEST', category: 'torrents', link: `/torrents/${torrentId}`, groupKey: `reseed:${torrentId}`, title: 'Demande de reseed',
          body: `« ${name} » ne démarre pas pour un autre membre : si tu l'as encore, remets-le en seed (et vérifie que ton port est ouvert).`,
        });
      } catch (e: any) { this.logger.warn(`Demande de reseed : ${e?.message}`); }
    }
  }
}

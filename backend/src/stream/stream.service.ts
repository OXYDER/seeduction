import { playerFromUserAgent } from '../common/utils/player-agent';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { TorrentsService } from '../torrents/torrents.service';
import { AdultService } from '../adult/adult.service';
import { PrismaService } from '../common/prisma.service';
import { readStored } from '../common/utils/skip-segments';
import { MIN_EPISODE_SECONDS, classifyPlayed, nextEpisodes, numOf, numVariants, pickRelease, seriesTitleOf } from '../common/utils/watch-progress';
import { episodeRefOf, sameEpisode } from '../common/utils/vod-switch';
import { parseEpisode, videoFiles } from '../common/utils/vod';
import { releaseTitle } from '../torrents/group-key';

// webtorrent 3.x est en ESM pur (Node 22 et plus) : on le charge à la demande avec un import() dynamique, que TypeScript ne transforme pas en require().
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const importEsm = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<any>;

const STREAM_STORAGE_DIR = process.env.STREAM_STORAGE_DIR ?? './storage/stream-cache';
// Extensions lisibles nativement par un <video> de navigateur, sans transcodage côté serveur (voir STREAMING.md).
export const PLAYABLE_EXTENSIONS = new Set(['mp4', 'm4v', 'webm', 'ogv']);
const IDLE_TIMEOUT_MS = 20 * 60_000; // 20 min sans requête -> le swarm de lecture est arrêté et le cache effacé

export function isPlayableFile(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return PLAYABLE_EXTENSIONS.has(ext);
}

interface Session {
  torrent: any;
  lastAccess: number;
}

interface PlaySession {
  userId: string;
  /** Profil famille qui a lancé la lecture (pour le contrôle du contenu adulte) ; userId est alors le compte. */
  viewerId?: string;
  torrentId: string;
  fileIndex: number;
  expiresAt: number;
  /** Lecture du catalogue « Seeduction TV » : l'annonce du .torrent porte `vod=1` (téléchargement non compté pour le spectateur). */
  vod?: boolean;
}

const PLAY_SESSION_TTL_MS = 2 * 60_000; // le lecteur desktop doit récupérer le lien dans les 2 minutes

/**
 * « Visualiser en ligne » (navigateur, dormant) et jetons de lecture pour le lecteur desktop : le serveur (ou, pour
 * le desktop, le PC du membre) rejoint le swarm comme un membre normal — même .torrent personnalisé, même passkey,
 * le ratio compte normalement — mais l'announce porte le marqueur `viaStream` : aucune obligation « hit & run » n'en
 * naît (le membre ne pourra jamais continuer à seeder une fois la vidéo fermée), et une lecture menée à terme compte
 * dans `streamCompletedCount`, pas dans `completedCount` (voir tracker.service.ts). Un même torrent en cours de
 * lecture navigateur est partagé entre tous les spectateurs (un seul swarm côté serveur). Pas de transcodage : seuls
 * les fichiers déjà dans un format lisible par un navigateur (.mp4, .webm...) peuvent être visionnés dans le navigateur.
 */
@Injectable()
export class StreamService {
  private readonly logger = new Logger(StreamService.name);
  private client: any;
  private sessions = new Map<string, Session>(); // clé = id du torrent en base
  private playSessions = new Map<string, PlaySession>(); // clé = jeton à usage unique remis au lecteur desktop

  constructor(private torrents: TorrentsService, private prisma: PrismaService, private adult: AdultService) {
    setInterval(() => this.cleanupIdle(), 5 * 60_000).unref();
  }

  /**
   * Jeton à usage unique pour le lecteur desktop (voir desktop-player/) : le lien `seeduction://stream/<jeton>`
   * ouvert par le membre laisse le logiciel récupérer le .torrent personnalisé sans jamais exposer sa passkey dans
   * la ligne de commande du processus (visible par d'autres logiciels sur le même PC).
   */
  createPlaySession(userId: string, torrentId: string, fileIndex: number, viewerId?: string, vod = false): string {
    const token = randomUUID();
    this.playSessions.set(token, { userId, viewerId, torrentId, fileIndex, expiresAt: Date.now() + PLAY_SESSION_TTL_MS, ...(vod ? { vod: true } : {}) });
    return token;
  }

  /** Consommé une seule fois par le lecteur desktop : renvoie le .torrent personnalisé (base64) + le fichier choisi. */
  /** Ce que chaque lecteur joue en ce moment (en mémoire) : sert à compter les lectures et à n'écrire que de temps en temps. */
  private playing = new Map<string, { video: string; at: number; savedAt: number; version: string | null }>();

  /**
   * Note qu'un membre se sert d'un lecteur (système et version lus dans le User-Agent) : une ligne par membre et par système. Ne fait jamais échouer une lecture.
   * Une « lecture » = un film ou un épisode lancé. Le lecteur envoie un signal toutes les quelques secondes pendant qu'il joue : ces signaux ne comptent
   * pas, et la base n'est écrite qu'au changement de vidéo, puis toutes les 5 minutes. La même vidéo reprise après 30 minutes sans signal compte de nouveau.
   */
  async recordPlayerUse(userId: string, userAgent: string | null | undefined, video: string) {
    const p = playerFromUserAgent(userAgent);
    if (!p) return;
    const key = `${userId}:${p.platform}`;
    const now = Date.now();
    const seen = this.playing.get(key);
    const newPlay = !seen || seen.video !== video || now - seen.at > 30 * 60_000;
    const save = newPlay || seen.version !== p.version || now - seen.savedAt > 5 * 60_000;
    this.playing.set(key, { video, at: now, savedAt: save ? now : seen!.savedAt, version: p.version });
    if (!save) return;
    try {
      await this.prisma.playerUse.upsert({
        where: { userId_platform: { userId, platform: p.platform } },
        create: { userId, platform: p.platform, version: p.version, plays: 1 },
        update: { ...(newPlay ? { plays: { increment: 1 } } : {}), lastAt: new Date(), version: p.version },
      });
    } catch { /* statistique facultative */ }
  }

  async resolvePlaySession(token: string, userAgent?: string) {
    const session = this.playSessions.get(token);
    if (!session || session.expiresAt < Date.now()) throw new NotFoundException('Lien de lecture invalide ou expiré : relance « Ouvrir dans le lecteur » depuis Seeduction.');
    this.playSessions.delete(token);
    void this.recordPlayerUse(session.userId, userAgent, `${session.torrentId}:${session.fileIndex}`);
    const [buffer, summary, kind] = await Promise.all([
      this.torrents.getDownloadFile(session.torrentId, session.userId, { viaStream: true, vod: session.vod, viewerId: session.viewerId }),
      this.torrents.getSummary(session.torrentId),
      // Contenu adulte : l'application masque alors le nom dans sa liste de téléchargements.
      this.prisma.torrent.findUnique({ where: { id: session.torrentId }, select: { category: { select: { adult: true, parent: { select: { adult: true } } } } } }),
    ]);
    // La pochette (torrent.coverImage) est un chemin relatif (ex: /api/covers/xxx.jpg) : le lecteur desktop n'a pas
    // d'origine de page pour le résoudre tout seul, contrairement au site, donc on renvoie l'URL absolue.
    const coverImage = summary?.coverImage
      ? (summary.coverImage.startsWith('http') ? summary.coverImage : `${(process.env.SITE_URL ?? 'https://seeduction.org').replace(/\/+$/, '')}${summary.coverImage}`)
      : null;
    const adult = !!(kind?.category?.adult || kind?.category?.parent?.adult);
    // Profil famille : l'application le renvoie avec la position de lecture, pour que chacun ait la sienne.
    const profileId = session.viewerId && session.viewerId !== session.userId ? session.viewerId : null;
    return { torrentBase64: buffer.toString('base64'), fileIndex: session.fileIndex, torrentId: session.torrentId, torrentName: summary?.name ?? null, coverImage, adult, profileId };
  }

  /**
   * « En train de regarder X » (voir desktop-player) : le lecteur ping cette route toutes les quelques secondes tant
   * qu'il joue un fichier, identifié par la passkey du membre (comme le tracker) plutôt qu'un token JWT — le lecteur
   * n'a jamais de session web. Jamais rempli pour du contenu adulte, et respecte showWatchingStatus. Auto-expire
   * (watchingUntil) si le lecteur ferme sans prévenir le serveur (crash...), donc pas besoin d'un correctif manuel.
   *
   * Transporte aussi, au passage, la position de lecture courante (voir PlaybackPosition) pour le bouton « Reprendre
   * la lecture à xx:xx » sur la fiche torrent — privé au membre, donc enregistré indépendamment de showWatchingStatus
   * et du filtre contenu adulte ci-dessous, qui ne concernent que le statut PUBLIC.
   */
  async pingWatching(passkey: string, torrentId: string, positionSeconds?: number, durationSeconds?: number, fileIndex?: number, userAgent?: string, profileId?: string, playing?: boolean) {
    const user = await this.prisma.user.findUnique({ where: { passkey } });
    if (!user) return { ok: true };
    void this.recordPlayerUse(user.id, userAgent, `${torrentId}:${Number.isInteger(fileIndex) && fileIndex! >= 0 ? fileIndex : 0}`);

    // Le statut ne reste que si le film avance : pause annoncée par l'application, ou position identique à l'envoi précédent
    // (les anciennes versions continuaient d'envoyer en pause ou application quittée).
    let still = playing === false;
    if (typeof positionSeconds === 'number' && Number.isFinite(positionSeconds) && positionSeconds > 0) {
      const idx = Number.isInteger(fileIndex) && fileIndex! >= 0 ? fileIndex! : 0;
      const data = { positionSeconds: Math.floor(positionSeconds), durationSeconds: durationSeconds ? Math.floor(durationSeconds) : null };
      const owner = await this.positionOwner(user.id, profileId);
      const where = { userId_torrentId_fileIndex: { userId: owner, torrentId, fileIndex: idx } };
      const before = await this.prisma.playbackPosition.findUnique({ where, select: { positionSeconds: true } });
      if (before?.positionSeconds === data.positionSeconds) still = true; // rien de neuf : pas d'écriture
      else await this.prisma.playbackPosition.upsert({ where, create: { userId: owner, torrentId, fileIndex: idx, ...data }, update: data });
    }

    if (still) {
      // updateMany filtré : aucune écriture quand le statut est déjà vide.
      await this.prisma.user.updateMany({ where: { id: user.id, watchingTitle: { not: null } }, data: { watchingTitle: null, watchingUntil: null } });
      return { ok: true };
    }
    if (!user.showWatchingStatus) return { ok: true };
    const torrent = await this.prisma.torrent.findUnique({
      where: { id: torrentId },
      select: { name: true, category: { select: { adult: true, parent: { select: { adult: true } } } } },
    });
    if (!torrent || torrent.category?.adult || torrent.category?.parent?.adult) return { ok: true };
    await this.prisma.user.update({
      where: { id: user.id },
      data: { watchingTitle: torrent.name.slice(0, 140), watchingUntil: new Date(Date.now() + 30_000) },
    });
    return { ok: true };
  }

  /** À qui appartient la position : le profil annoncé s'il est bien l'un de ceux de ce compte, sinon le compte (profil principal). */
  private async positionOwner(accountId: string, profileId?: string): Promise<string> {
    if (!profileId || typeof profileId !== 'string' || profileId === accountId) return accountId;
    const p = await this.prisma.user.findFirst({ where: { id: profileId, parentId: accountId }, select: { id: true } });
    return p?.id ?? accountId;
  }

  /** Position de lecture d'un fichier pour le membre de cette passkey (0 si inconnue ou si le fichier est presque terminé : on repart du début). */
  async resumeByPasskey(passkey: string, torrentId: string, fileIndex: number, profileId?: string) {
    const user = passkey ? await this.prisma.user.findUnique({ where: { passkey }, select: { id: true, parentId: true } }) : null;
    if (!user || !torrentId) return { positionSeconds: 0, durationSeconds: 0 };
    const owner = await this.positionOwner(user.id, profileId);
    const own = await this.prisma.playbackPosition.findUnique({ where: { userId_torrentId_fileIndex: { userId: owner, torrentId, fileIndex } } });
    const other = await this.positionElsewhere(owner, torrentId, fileIndex, own?.updatedAt ?? null);
    const row = other ?? own;
    if (!row) return { positionSeconds: 0, durationSeconds: 0 };
    const finished = row.durationSeconds != null && row.positionSeconds >= row.durationSeconds - 30;
    return { positionSeconds: finished ? 0 : row.positionSeconds, durationSeconds: row.durationSeconds ?? 0, ...(other ? { otherVersion: true } : {}) };
  }

  /** Le même film ou le même épisode regardé plus récemment sur une AUTRE version : sa position suit (changement de version). */
  private async positionElsewhere(owner: string, torrentId: string, fileIndex: number, since: Date | null) {
    const t = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { name: true, season: true, episode: true, fileList: true, metaSource: true, metaExternalId: true } });
    if (!t?.metaSource || !t.metaExternalId) return null;
    const rows = await this.prisma.playbackPosition.findMany({
      where: { userId: owner, torrentId: { not: torrentId }, torrent: { metaSource: t.metaSource, metaExternalId: t.metaExternalId }, ...(since ? { updatedAt: { gt: since } } : {}) },
      orderBy: { updatedAt: 'desc' }, take: 40,
      select: { fileIndex: true, positionSeconds: true, durationSeconds: true, torrent: { select: { name: true, season: true, episode: true, fileList: true } } },
    });
    const ref = episodeRefOf(t, fileIndex);
    return rows.find((r) => sameEpisode(episodeRefOf(r.torrent, r.fileIndex), ref)) ?? null;
  }

  /**
   * Position de lecture sauvegardée pour ce membre sur ce torrent (voir PlaybackPosition, alimentée par le ping du
   * lecteur desktop toutes les 3 s pendant la lecture) : `playingNow` indique une lecture active à l'instant même
   * (mise à jour vue il y a moins de 8 s — un peu plus que l'intervalle du ping, pour tolérer la latence réseau),
   * `resumable` indique qu'il vaut la peine de proposer « Reprendre à xx:xx » (plus de 2 minutes de lecture, et pas
   * déjà fini — dans les 30 dernières secondes, comme le lecteur desktop lui-même avant de repartir de zéro).
   */
  async getPosition(userId: string, torrentId: string) {
    // Un pack peut avoir plusieurs fichiers suivis séparément (voir PlaybackPosition) : celui qui a servi le plus
    // récemment est celui qui compte pour le bouton (le plus souvent le seul, pour un film standalone).
    const row = await this.prisma.playbackPosition.findFirst({ where: { userId, torrentId }, orderBy: { updatedAt: 'desc' } });
    if (!row) return null;
    const playingNow = Date.now() - row.updatedAt.getTime() < 8000;
    const finished = row.durationSeconds != null && row.positionSeconds >= row.durationSeconds - 30;
    const resumable = row.positionSeconds > 120 && !finished;
    if (!playingNow && !resumable) return null;
    return { fileIndex: row.fileIndex, positionSeconds: row.positionSeconds, durationSeconds: row.durationSeconds, playingNow, resumable };
  }

  /**
   * Début du générique (en secondes) des épisodes de série déjà lus, d'après les repères déjà enregistrés (TheIntroDB, voir VodSegmentsService) : aucune demande au réseau ici.
   * Clé : « torrentId:fichier ». Un épisode sans repère n'a pas d'entrée.
   */
  async creditsStarts(rows: { torrentId: string; fileIndex: number; durationSeconds: number | null; torrent: { metaSource: string | null; metaExternalId: string | null; season: string | null; episode: string | null } }[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const wanted: { id: string; identity: string; ep: string; dur: number | null }[] = [];
    for (const r of rows.slice(0, 80)) {
      const t = r.torrent, s = numOf(t.season), e = numOf(t.episode);
      if (t.metaSource !== 'tmdb' || !/^\d{1,9}$/.test(String(t.metaExternalId ?? '')) || s === null || e === null) continue;
      wanted.push({ id: `${r.torrentId}:${r.fileIndex}`, identity: `tmdb:${t.metaExternalId}`, ep: `${s}x${e}`, dur: r.durationSeconds ? r.durationSeconds * 1000 : null });
    }
    if (!wanted.length) return out;
    const found: { identity: string; episode: string; durationMs: number; data: unknown }[] = await this.prisma.skipSegments.findMany({
      where: { found: true, identity: { in: [...new Set(wanted.map((w) => w.identity))] }, episode: { in: [...new Set(wanted.map((w) => w.ep))] } },
      select: { identity: true, episode: true, durationMs: true, data: true },
    }).catch(() => [] as { identity: string; episode: string; durationMs: number; data: unknown }[]);
    for (const w of wanted) {
      const near = found
        .filter((f) => f.identity === w.identity && f.episode === w.ep && (!w.dur || f.durationMs === 0 || Math.abs(f.durationMs - w.dur) <= 30_000))
        .sort((a, b) => Math.abs(a.durationMs - (w.dur ?? 0)) - Math.abs(b.durationMs - (w.dur ?? 0)))[0];
      const start = near ? readStored(near.data).credits?.startMs : null;
      if (start && start > 0) out.set(w.id, Math.round(start / 1000));
    }
    return out;
  }

  /**
   * « Continuer à regarder » de l'accueil : ce que le membre a commencé sans finir (le plus récent d'abord, un seul épisode par série), et pour les séries dont le dernier épisode vu est terminé,
   * l'épisode suivant s'il est déjà sur Seeduction (même résolution et même langue de préférence). Le contenu adulte n'y figure que si le membre l'a activé dans son compte (`viewerId` : le profil qui regarde).
   */
  async continueWatching(accountId: string, viewerId?: string, nextLimit = 20) {
    const owner = viewerId ?? accountId;
    const hidden = await this.adult.hiddenFor(owner);
    const rows = await this.prisma.playbackPosition.findMany({
      where: { userId: owner, updatedAt: { gt: new Date(Date.now() - 90 * 86_400_000) } },
      orderBy: { updatedAt: 'desc' },
      take: 150,
      select: {
        torrentId: true, fileIndex: true, positionSeconds: true, durationSeconds: true, updatedAt: true,
        torrent: { select: { id: true, categoryId: true, name: true, coverImage: true, status: true, season: true, episode: true, metaSource: true, metaExternalId: true, resolution: true, language: true, category: { select: { name: true, adult: true, parent: { select: { adult: true } } } } } },
      },
    });
    const usable = rows.filter((r) => r.torrent.status === 'APPROVED' && !hidden.includes(r.torrent.categoryId));
    const credits = await this.creditsStarts(usable);
    const seenTorrent = new Set<string>();
    const seenSeries = new Set<string>();
    const resume: any[] = [];
    const finishedSeries: typeof usable = [];
    const resumeSeries = new Set<string>(); // séries dont l'épisode en cours est déjà dans « reprendre »
    for (const r of usable) {
      const t = r.torrent;
      const seriesKey = t.metaSource && t.metaExternalId && numOf(t.season) !== null && numOf(t.episode) !== null ? `${t.metaSource}:${t.metaExternalId}` : null;
      if (seenTorrent.has(t.id)) continue;
      // Lecture active à l'instant même (le lecteur ping toutes les 3 s) : toujours montrée, même avant 2 minutes de lecture, avec la mention « en cours de lecture ».
      const playingNow = Date.now() - r.updatedAt.getTime() < 10_000;
      const kind = classifyPlayed(r, { series: !!seriesKey, playingNow, creditsStartSeconds: credits.get(`${r.torrentId}:${r.fileIndex}`) ?? null });
      if (kind === 'ignore') continue; // à peine ouvert : ne cache ni ne remplace l'épisode d'avant
      seenTorrent.add(t.id);
      if (seriesKey) { if (seenSeries.has(seriesKey)) continue; seenSeries.add(seriesKey); } // seul le dernier épisode vu de chaque série compte
      if (kind === 'resume') {
        if (seriesKey) resumeSeries.add(seriesKey);
        resume.push({ playingNow,
          torrentId: t.id, name: t.name, title: seriesKey ? seriesTitleOf(t.name) : releaseTitle(t.name), cover: t.coverImage, category: t.category?.name ?? null, fileIndex: r.fileIndex,
          season: numOf(t.season), episode: numOf(t.episode), positionSeconds: r.positionSeconds, durationSeconds: r.durationSeconds,
          percent: r.durationSeconds ? Math.min(99, Math.round((r.positionSeconds / r.durationSeconds) * 100)) : null, updatedAt: r.updatedAt,
        });
      } else finishedSeries.push(r);
    }

    // La pochette porte le numéro de l'épisode : pour ceux dont la fiche ne le dit pas (saison complète...), on le lit dans le nom du fichier.
    const unnumbered = resume.filter((x) => x.season === null || x.episode === null);
    if (unnumbered.length) {
      const lists = await this.prisma.torrent.findMany({ where: { id: { in: unnumbered.map((x) => x.torrentId) } }, select: { id: true, fileList: true } });
      for (const x of unnumbered) {
        const file = videoFiles(lists.find((l) => l.id === x.torrentId)?.fileList).find((f) => f.index === x.fileIndex);
        const found = parseEpisode(file?.path ?? '') ?? parseEpisode(x.name);
        if (found) Object.assign(x, { season: found.season, episode: found.episode, title: seriesTitleOf(x.name) });
      }
    }

    // Point de départ de chaque série : le dernier épisode terminé à l'écran OU le plus avancé des épisodes téléchargés (le suivant est ce qu'il ne faut pas manquer).
    type Base = { torrent: (typeof usable)[number]['torrent']; updatedAt: Date; how: 'regardé' | 'téléchargé' };
    const bases = new Map<string, Base>();
    const rank = (t: Base['torrent']) => numOf(t.season)! * 10_000 + numOf(t.episode)!;
    const offer = (b: Base) => {
      const t = b.torrent;
      const key = t.metaSource && t.metaExternalId && numOf(t.season) !== null && numOf(t.episode) !== null ? `${t.metaSource}:${t.metaExternalId}` : null;
      if (!key || resumeSeries.has(key)) return;
      const cur = bases.get(key);
      if (!cur || rank(t) > rank(cur.torrent) || (rank(t) === rank(cur.torrent) && b.how === 'regardé')) bases.set(key, b);
    };
    for (const r of finishedSeries) offer({ torrent: r.torrent, updatedAt: r.updatedAt, how: 'regardé' });
    const snatched = await this.prisma.snatch.findMany({
      where: { userId: accountId, completedAt: { gt: new Date(Date.now() - 90 * 86_400_000) } },
      orderBy: { completedAt: 'desc' }, take: 200,
      select: { torrentId: true, completedAt: true, torrent: { select: { id: true, categoryId: true, name: true, coverImage: true, status: true, season: true, episode: true, metaSource: true, metaExternalId: true, resolution: true, language: true } } },
    });
    const downloaded = new Set(snatched.map((x) => x.torrentId));
    for (const x of snatched) {
      if (x.torrent.status !== 'APPROVED' || hidden.includes(x.torrent.categoryId)) continue;
      offer({ torrent: x.torrent as Base['torrent'], updatedAt: x.completedAt, how: 'téléchargé' });
    }

    const next: any[] = [];
    for (const r of [...bases.values()].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, nextLimit + 10)) {
      const t = r.torrent;
      const s = numOf(t.season)!, e = numOf(t.episode)!;
      for (const cand of nextEpisodes(s, e)) {
        const options = await this.prisma.torrent.findMany({
          where: {
            status: 'APPROVED', metaSource: t.metaSource, metaExternalId: t.metaExternalId, season: { in: numVariants(cand.season) }, episode: { in: numVariants(cand.episode) },
            ...(hidden.length ? { categoryId: { notIn: hidden } } : {}),
          },
          take: 12, select: { id: true, name: true, coverImage: true, resolution: true, language: true, seeders: true },
        });
        const best = pickRelease(options, t);
        if (!best) continue;
        // déjà commencé ? alors il apparaît (ou apparaîtra) dans « reprendre »
        if (seenTorrent.has(best.id) || downloaded.has(best.id) || (await this.prisma.playbackPosition.count({ where: { userId: owner, torrentId: best.id, positionSeconds: { gte: MIN_EPISODE_SECONDS } } })) > 0) break;
        next.push({ torrentId: best.id, name: best.name, title: seriesTitleOf(best.name), cover: best.coverImage ?? t.coverImage, season: cand.season, episode: cand.episode, afterEpisode: e, afterSeason: s, how: r.how, updatedAt: r.updatedAt });
        break;
      }
      if (next.length >= nextLimit) break;
    }
    resume.sort((a, b) => Number(b.playingNow) - Number(a.playingNow)); // ce qui joue en ce moment passe en premier (l'ordre reste par récence sinon)
    return { resume: resume.slice(0, 12), next };
  }

  /** « Retirer » une ligne de « Continuer à regarder » : efface la position mémorisée de ce torrent. */
  async forgetPosition(accountId: string, torrentId: string) {
    await this.prisma.playbackPosition.deleteMany({ where: { userId: accountId, torrentId } });
    return { ok: true };
  }

  /** Appelé une fois à la fermeture du lecteur pour revenir au statut immédiatement (sinon, jusqu'à 30s d'attente). */
  async stopWatching(passkey: string) {
    const user = await this.prisma.user.findUnique({ where: { passkey } });
    if (!user) return { ok: true };
    await this.prisma.user.update({ where: { id: user.id }, data: { watchingTitle: null, watchingUntil: null } });
    return { ok: true };
  }

  private async getClient() {
    if (!this.client) {
      const { default: WebTorrent } = await importEsm('webtorrent');
      this.client ??= new WebTorrent({ path: STREAM_STORAGE_DIR });
    }
    return this.client;
  }

  private cleanupIdle() {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      if (now - session.lastAccess > IDLE_TIMEOUT_MS) {
        session.torrent.destroy({ destroyStore: true }, () => {});
        this.sessions.delete(id);
        this.logger.log(`Lecture arrêtée par inactivité : torrent ${id}`);
      }
    }
    for (const [token, session] of this.playSessions) {
      if (session.expiresAt < now) this.playSessions.delete(token);
    }
  }

  private async ensureTorrent(torrentId: string, userId: string): Promise<any> {
    const existing = this.sessions.get(torrentId);
    if (existing) { existing.lastAccess = Date.now(); return existing.torrent; }

    // Le même .torrent personnalisé (announce Seeduction + passkey du spectateur) qu'un téléchargement classique,
    // avec le marqueur `viaStream` : le ratio compte normalement, mais aucune obligation « hit & run » n'en naît.
    const buffer = await this.torrents.getDownloadFile(torrentId, userId, { viaStream: true });
    const client = await this.getClient();
    const torrent: any = await new Promise((resolve, reject) => {
      let settled = false;
      const t = client.add(buffer, { path: STREAM_STORAGE_DIR, deselect: true });
      t.on('ready', () => { settled = true; resolve(t); });
      t.on('error', (err: any) => { if (!settled) reject(err); });
    });
    this.sessions.set(torrentId, { torrent, lastAccess: Date.now() });
    return torrent;
  }

  /** Prépare le fichier demandé pour la lecture (priorité au téléchargement séquentiel de ce fichier seulement). */
  async getFile(torrentId: string, userId: string, fileIndex: number) {
    const torrent = await this.ensureTorrent(torrentId, userId);
    const file = torrent.files[fileIndex];
    if (!file) throw new NotFoundException('Fichier introuvable dans ce torrent');
    if (!isPlayableFile(file.name)) throw new NotFoundException("Ce fichier n'est pas dans un format lisible dans le navigateur");
    for (const f of torrent.files) if (f !== file) f.deselect();
    file.select();
    const session = this.sessions.get(torrentId);
    if (session) session.lastAccess = Date.now();
    return file as { name: string; length: number; createReadStream: (opts?: { start: number; end: number }) => import('stream').Readable };
  }
}

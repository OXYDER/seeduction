import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { AdultService } from '../adult/adult.service';
import { derivedScore, episodeKey } from '../common/utils/vod-feeling';
import { ONLINE_MS, cleanCommand, cleanDevice, cleanPlaying, dayKey, daysAgo, summarizeWatch, type LivePlaying, type RemoteCommand } from '../common/utils/vod-live';

interface Live {
  deviceId: string;
  accountId: string;
  playing: LivePlaying | null;
  /** L'application n'est pas à l'écran de l'appareil. */
  background?: boolean;
  /** Peut-elle s'ouvrir toute seule depuis l'arrière-plan ? null : version qui ne le dit pas. */
  alone?: boolean | null;
  /** Dernier message de l'appareil (ms). */
  at: number;
  commands: RemoteCommand[];
  /** Secondes regardées pas encore écrites en base. */
  pending: number;
  dbAt: number;
  sig: string;
}

const DB_EVERY_MS = 5 * 60_000;
const FLUSH_SECONDS = 30;
const MAX_STEP_S = 15; // jamais plus de 15 s créditées entre deux messages (l'application coupée au milieu ne crédite pas des heures)
/** Veille : la demande d'un appareil au repos reste ouverte ce temps-là (sous ONLINE_MS : il reste « en ligne » d'une demande à l'autre). */
export const STANDBY_WAIT_MS = 25_000;
const MAX_WAITING = 8; // demandes gardées ouvertes en même temps pour un compte
/** Une lecture qui s'est signalée il y a moins longtemps que ça n'est pas effacée par la veille du même appareil. */
const PLAYING_FRESH_MS = 8_000;

/**
 * Appareils de Seeduction TV et état en direct (ce qui joue, sur quel appareil). L'application écrit toutes les 3 s en lecture et toutes les 12 s sinon ;
 * la réponse porte les commandes envoyées depuis le site (pause, avance, arrêt, lancer un titre). Rien de cela n'est gardé en base, hormis la liste des appareils
 * et le temps regardé par jour (statistiques). Serveur unique : l'état est en mémoire.
 * Application fermée mais « toujours joignable » : elle envoie un message de veille (`standby`) dont la réponse attend jusqu'à 25 s ; une commande venue du site
 * part alors à l'instant. La veille n'écrit rien en base et ne compte pas comme une visite du membre.
 */
@Injectable()
export class VodLiveService {
  private live = new Map<string, Live>(); // clé = `${compte}:${deviceKey}`
  /** Demandes de veille en attente, par appareil ; l'appel répond (avec ou sans les commandes). */
  private waiting = new Map<string, (deliver: boolean) => void>();
  private waitingByAccount = new Map<string, number>();

  constructor(private prisma: PrismaService, private adult: AdultService) {
    setInterval(() => this.sweep(), 10 * 60_000).unref();
  }

  /** « Ce torrent est-il adulte ? », gardé quelques minutes (l'appareil écrit toutes les 3 s : pas de requête à chaque fois). */
  private adultSeen = new Map<string, { at: number; adult: boolean }>();

  private async isAdult(torrentId: string): Promise<boolean> {
    const hit = this.adultSeen.get(torrentId);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.adult;
    const adult = (await this.adultAmong([torrentId])).has(torrentId);
    if (this.adultSeen.size > 5000) this.adultSeen.clear();
    this.adultSeen.set(torrentId, { at: Date.now(), adult });
    return adult;
  }

  /** Parmi ces torrents, ceux d'une catégorie adulte : leurs titres ne sortent jamais dans les statistiques ni les listes. */
  private async adultAmong(ids: string[]): Promise<Set<string>> {
    const categories = ids.length ? await this.adult.adultCategoryIds() : [];
    if (!categories.length) return new Set();
    const rows = await this.prisma.torrent.findMany({ where: { id: { in: [...new Set(ids)] }, categoryId: { in: categories } }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  }

  private sweep() {
    const cut = Date.now() - 6 * 3_600_000;
    for (const [k, v] of this.live) if (v.at < cut && v.pending < 1) this.live.delete(k);
  }

  /** L'application se signale (et dit ce qu'elle joue) : met à jour l'appareil et rend les commandes en attente. `onClose` : prévient si l'appareil raccroche. */
  async ping(accountId: string, raw: any, onClose?: (gone: () => void) => void): Promise<{ commands: RemoteCommand[]; standby?: boolean }> {
    const dev = cleanDevice(raw);
    if (!dev) return { commands: [] };
    const standby = raw?.standby === true;
    const key = `${accountId}:${dev.deviceKey}`;
    const now = Date.now();
    let st = this.live.get(key);
    const sig = `${dev.name}|${dev.kind}|${dev.appVersion}`;
    if (!st || st.sig !== sig || (!standby && now - st.dbAt > DB_EVERY_MS)) {
      const row = await this.prisma.vodDevice.upsert({
        where: { userId_deviceKey: { userId: accountId, deviceKey: dev.deviceKey } },
        create: { userId: accountId, deviceKey: dev.deviceKey, name: dev.name, kind: dev.kind, appVersion: dev.appVersion },
        // Le nom choisi sur le site n'est pas écrasé à chaque lancement : seul le premier nom vient de l'appareil.
        update: { kind: dev.kind, appVersion: dev.appVersion, ...(standby ? {} : { lastSeenAt: new Date() }) },
        select: { id: true },
      });
      st = st ?? { deviceId: row.id, accountId, playing: null, at: 0, commands: [], pending: 0, dbAt: 0, sig };
      st.deviceId = row.id; st.dbAt = standby ? 0 : now; st.sig = sig;
      this.live.set(key, st);
    }

    if (standby && st.playing && now - st.at < PLAYING_FRESH_MS) return { commands: [], standby: true };
    const next = standby ? null : cleanPlaying(raw?.playing);
    // Section XXX : le site voit qu'une lecture est en cours (et peut la commander), jamais laquelle ; rien n'en est gardé.
    if (next && (await this.isAdult(next.torrentId))) { next.title = 'Contenu protégé'; next.subtitle = null; next.cover = null; }
    const prev = st.playing;
    const same = !!prev && !!next && prev.torrentId === next.torrentId && prev.fileIndex === next.fileIndex;
    if (same && !next!.paused && !prev!.paused && st.at > 0) st.pending += Math.min((now - st.at) / 1000, MAX_STEP_S);
    if (prev && (!next || !same)) await this.flush(st, prev); // la lecture a changé ou s'est arrêtée
    else if (prev && st.pending >= FLUSH_SECONDS) await this.flush(st, prev);
    st.playing = next; st.at = now;
    // Les versions qui ne disent rien : la veille n'est envoyée qu'application hors écran.
    st.background = typeof raw?.background === 'boolean' ? raw.background : standby;
    st.alone = typeof raw?.alone === 'boolean' ? raw.alone : null;

    this.waiting.get(key)?.(false); // ce message remplace la demande de veille encore ouverte du même appareil
    const commands = st.commands; st.commands = [];
    if (!standby) return { commands };
    return { commands: commands.length ? commands : await this.hold(key, st, onClose), standby: true };
  }

  /** Garde la demande de veille ouverte jusqu'à une commande, la fin du délai ou le départ de l'appareil. */
  private hold(key: string, st: Live, onClose?: (gone: () => void) => void): Promise<RemoteCommand[]> {
    const open = this.waitingByAccount.get(st.accountId) ?? 0;
    if (open >= MAX_WAITING) return Promise.resolve([]);
    this.waitingByAccount.set(st.accountId, open + 1);
    return new Promise((resolve) => {
      let done = false;
      const release = (deliver: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.waiting.delete(key);
        const left = (this.waitingByAccount.get(st.accountId) ?? 1) - 1;
        if (left > 0) this.waitingByAccount.set(st.accountId, left); else this.waitingByAccount.delete(st.accountId);
        if (!deliver) return resolve([]); // rien n'est retiré : la commande attendra le prochain message
        st.at = Date.now();
        const commands = st.commands; st.commands = [];
        resolve(commands);
      };
      const timer = setTimeout(() => release(true), STANDBY_WAIT_MS);
      this.waiting.set(key, release);
      onClose?.(() => release(false));
    });
  }

  private async flush(st: Live, p: LivePlaying) {
    const seconds = Math.floor(st.pending);
    st.pending -= seconds;
    if (seconds < 1) return;
    try {
      if (await this.isAdult(p.torrentId)) return;
      const meta = await this.prisma.torrent.findUnique({ where: { id: p.torrentId }, select: { genres: true, coverImage: true, category: { select: { contentKind: true, parent: { select: { contentKind: true } } } } } });
      const kind = (meta?.category?.contentKind ?? meta?.category?.parent?.contentKind) === 'SERIE' ? 'serie' : 'film';
      await this.prisma.vodWatch.upsert({
        where: { userId_torrentId_deviceId_day: { userId: st.accountId, torrentId: p.torrentId, deviceId: st.deviceId, day: dayKey(Date.now()) } },
        create: { userId: st.accountId, torrentId: p.torrentId, deviceId: st.deviceId, day: dayKey(Date.now()), seconds, title: p.title.slice(0, 160), cover: p.cover ?? meta?.coverImage ?? null, kind, genres: (meta?.genres ?? []).slice(0, 4) },
        update: { seconds: { increment: seconds } },
      });
    } catch { /* statistique facultative : jamais d'échec pour l'application */ }
  }

  /** Les appareils du compte, avec ce qui joue en ce moment. */
  async devices(accountId: string, selfKey?: string) {
    const rows = await this.prisma.vodDevice.findMany({ where: { userId: accountId }, orderBy: { lastSeenAt: 'desc' }, take: 30 });
    const now = Date.now();
    const byId = new Map<string, Live>();
    for (const v of this.live.values()) if (v.accountId === accountId) byId.set(v.deviceId, v);
    return rows.map((d) => {
      const l = byId.get(d.id);
      const online = !!l && now - l.at < ONLINE_MS;
      return {
        id: d.id, name: d.name, room: d.room, kind: d.kind, appVersion: d.appVersion, online,
        // « self » : l'appareil qui pose la question (l'application s'exclut de la liste « transférer vers »).
        self: !!selfKey && d.deviceKey === selfKey,
        lastSeenAt: l ? new Date(Math.max(l.at, d.lastSeenAt.getTime())) : d.lastSeenAt,
        playing: online && l!.playing ? { ...l!.playing, ageSeconds: Math.round((now - l!.at) / 1000) } : null,
        background: online && !!l!.background,
        canOpenAlone: online ? l!.alone ?? null : null,
      };
    });
  }

  private async owned(accountId: string, id: string) {
    const d = await this.prisma.vodDevice.findFirst({ where: { id: String(id ?? ''), userId: accountId } });
    if (!d) throw new NotFoundException('Appareil inconnu');
    return d;
  }

  /** Commande depuis le site vers un appareil en ligne : tout de suite s'il est en veille, sinon à son prochain message (3 à 12 s). */
  async command(accountId: string, id: string, body: any) {
    const d = await this.owned(accountId, id);
    const cmd = cleanCommand(body, randomUUID());
    if (!cmd) throw new ConflictException('Commande inconnue.');
    const key = `${accountId}:${d.deviceKey}`;
    const l = this.live.get(key);
    if (!l || Date.now() - l.at > ONLINE_MS) throw new ConflictException("Cet appareil est hors ligne : ouvre Seeduction TV dessus.");
    if (cmd.type !== 'start' && cmd.type !== 'live' && !l.playing) throw new ConflictException("Rien n'est en lecture sur cet appareil.");
    if (cmd.type === 'start') {
      const t = await this.prisma.torrent.findFirst({ where: { id: cmd.torrentId, status: 'APPROVED' }, select: { id: true } });
      if (!t) throw new NotFoundException('Titre introuvable');
    }
    l.commands = [...l.commands.filter((c) => c.type !== cmd.type || cmd.type === 'seekBy'), cmd].slice(-8);
    this.waiting.get(key)?.(true);
    return { ok: true };
  }

  /** Nom et/ou emplacement (Salon, Chambre...) d'un appareil ; ce qui n'est pas fourni ne change pas, un emplacement vide l'efface. */
  async rename(accountId: string, id: string, name?: string, room?: string | null) {
    const d = await this.owned(accountId, id);
    const data: { name?: string; room?: string | null } = {};
    if (name !== undefined) {
      const clean = String(name ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
      if (!clean) throw new ConflictException('Donne un nom à cet appareil.');
      data.name = clean;
    }
    if (room !== undefined) data.room = String(room ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 30) || null;
    if (Object.keys(data).length === 0) throw new ConflictException('Rien à modifier.');
    await this.prisma.vodDevice.update({ where: { id: d.id }, data });
    return { ok: true };
  }

  /** Oublier un appareil : il réapparaîtra à sa prochaine ouverture (l'application ne perd pas sa connexion). */
  async forget(accountId: string, id: string) {
    const d = await this.owned(accountId, id);
    this.waiting.get(`${accountId}:${d.deviceKey}`)?.(false);
    this.live.delete(`${accountId}:${d.deviceKey}`);
    await this.prisma.vodDevice.delete({ where: { id: d.id } });
    return { ok: true };
  }

  /** Statistiques personnelles : temps regardé, titres et genres préférés, appareils, partage depuis l'application et notes données. */
  async stats(accountId: string, viewerId: string) {
    const [rows, devices, seeding, ratings] = await Promise.all([
      this.prisma.vodWatch.findMany({ where: { userId: accountId, day: { gte: daysAgo(400) } }, take: 20000 }),
      this.prisma.vodDevice.findMany({ where: { userId: accountId }, select: { id: true, name: true, kind: true } }),
      this.prisma.peer.findMany({ where: { userId: accountId, vod: true, isSeeder: true, lastAnnounceAt: { gt: new Date(Date.now() - 45 * 60_000) } }, select: { uploaded: true, torrentId: true } }),
      this.prisma.vodRating.aggregate({ where: { userId: viewerId }, _count: { _all: true }, _avg: { score: true } }),
    ]);
    const secret = await this.adultAmong(rows.map((r) => r.torrentId));
    const s = summarizeWatch(rows.filter((r) => !secret.has(r.torrentId)));
    const nameOf = new Map(devices.map((d) => [d.id, d]));
    return {
      ...s,
      devices: s.devices.map((d) => ({ ...d, name: nameOf.get(d.deviceId)?.name ?? 'Appareil retiré', kind: nameOf.get(d.deviceId)?.kind ?? 'phone' })),
      sharing: { titles: new Set(seeding.map((p) => p.torrentId)).size, uploadedBytes: seeding.reduce((n, p) => n + Number(p.uploaded), 0) },
      ratings: { count: ratings._count._all, average: ratings._avg.score ? Math.round(ratings._avg.score * 10) / 10 : null },
    };
  }

  /** Combien d'appareils lisent quelque chose à l'instant (sans dire qui). */
  watchingNow(): number {
    const now = Date.now();
    let n = 0;
    for (const v of this.live.values()) if (v.playing && !v.playing.paused && now - v.at < ONLINE_MS) n++;
    return n;
  }

  /**
   * Statistiques d'ensemble de Seeduction TV, sans aucun nom : appareils en ligne, lectures en cours, membres qui l'utilisent, heures regardées, titres les plus regardés,
   * répartition des appareils et des versions. Sert à la page Statistiques du site et à l'administration.
   */
  async tvStats() {
    const now = Date.now();
    let devicesOnline = 0, playing = 0, paused = 0;
    const watchers = new Set<string>();
    for (const v of this.live.values()) {
      if (now - v.at >= ONLINE_MS) continue;
      devicesOnline++;
      if (v.playing) { if (v.playing.paused) paused++; else { playing++; watchers.add(v.accountId); } }
    }
    const since = (d: number) => new Date(now - d * 86_400_000);
    const hours = (sec: number | null | undefined) => Math.round(((sec ?? 0) / 3600) * 10) / 10;
    const [devices, byKind, versions, usersAll, u1, u7, u30, w1, w7, w30, titles7, top, seeding, leeching] = await Promise.all([
      this.prisma.vodDevice.count(),
      this.prisma.vodDevice.groupBy({ by: ['kind'], _count: { _all: true } }),
      this.prisma.vodDevice.groupBy({ by: ['appVersion'], _count: { _all: true }, orderBy: { _count: { appVersion: 'desc' } }, take: 6 }),
      this.prisma.vodDevice.groupBy({ by: ['userId'] }),
      this.prisma.vodDevice.groupBy({ by: ['userId'], where: { lastSeenAt: { gte: since(1) } } }),
      this.prisma.vodDevice.groupBy({ by: ['userId'], where: { lastSeenAt: { gte: since(7) } } }),
      this.prisma.vodDevice.groupBy({ by: ['userId'], where: { lastSeenAt: { gte: since(30) } } }),
      this.prisma.vodWatch.aggregate({ _sum: { seconds: true }, where: { day: { gte: daysAgo(1) } } }),
      this.prisma.vodWatch.aggregate({ _sum: { seconds: true }, where: { day: { gte: daysAgo(7) } } }),
      this.prisma.vodWatch.aggregate({ _sum: { seconds: true }, where: { day: { gte: daysAgo(30) } } }),
      this.prisma.vodWatch.groupBy({ by: ['torrentId'], where: { day: { gte: daysAgo(7) } } }),
      this.prisma.vodWatch.groupBy({ by: ['title', 'kind', 'torrentId'], where: { day: { gte: daysAgo(7) } }, _sum: { seconds: true }, orderBy: { _sum: { seconds: 'desc' } }, take: 60 }),
      this.prisma.peer.count({ where: { vod: true, isSeeder: true, lastAnnounceAt: { gt: new Date(now - 45 * 60_000) } } }),
      this.prisma.peer.count({ where: { vod: true, isSeeder: false, lastAnnounceAt: { gt: new Date(now - 45 * 60_000) } } }),
    ]);
    // Les titres les plus regardés : toutes versions d'un même titre additionnées, jamais de contenu adulte.
    const secretTop = await this.adultAmong(top.map((t) => t.torrentId));
    const byTitle = new Map<string, { title: string; kind: string; seconds: number }>();
    for (const t of top) {
      if (secretTop.has(t.torrentId)) continue;
      const k = `${t.kind}:${t.title}`;
      const e = byTitle.get(k) ?? { title: t.title, kind: t.kind, seconds: 0 };
      e.seconds += t._sum.seconds ?? 0;
      byTitle.set(k, e);
    }
    return {
      now: { devicesOnline, watching: watchers.size, playing, paused, seeding, leeching },
      users: { total: usersAll.length, last24h: u1.length, last7d: u7.length, last30d: u30.length },
      devices: { total: devices, byKind: Object.fromEntries(byKind.map((k) => [k.kind, k._count._all])), versions: versions.map((v) => ({ version: v.appVersion ?? 'inconnue', count: v._count._all })) },
      watch: { hours24h: hours(w1._sum.seconds), hours7d: hours(w7._sum.seconds), hours30d: hours(w30._sum.seconds), titles7d: titles7.length },
      top: [...byTitle.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 5).map((t) => ({ title: t.title, kind: t.kind, hours: hours(t.seconds) })),
    };
  }

  /** Heures regardées dans l'application ces 7 derniers jours, tous membres confondus (pour la promo). */
  async hoursThisWeek(): Promise<number> {
    const r = await this.prisma.vodWatch.aggregate({ where: { day: { gte: daysAgo(6) } }, _sum: { seconds: true } });
    return Math.round((r._sum.seconds ?? 0) / 3600);
  }

  // ------------------------------------------------------------------ notes (1 à 5 étoiles)

  async setRating(viewerId: string, v: { key: string; torrentId: string; title: string; cover: string | null; kind: 'film' | 'serie' }, score: number) {
    const key = v.key.slice(0, 200);
    if (!score) { await this.prisma.vodRating.deleteMany({ where: { userId: viewerId, key } }); return; }
    const data = { torrentId: v.torrentId, title: v.title.slice(0, 160), cover: v.cover, kind: v.kind, score };
    await this.prisma.vodRating.upsert({ where: { userId_key: { userId: viewerId, key } }, create: { userId: viewerId, key, ...data }, update: data });
  }

  /** La même note, aussi sur le site (sur la version regardée) : la fiche du torrent, les suggestions et les goûts du membre s'en servent. 0 la retire. */
  async setSiteRating(userId: string, torrentId: string, score: number) {
    if (!score) { await this.prisma.torrentRating.deleteMany({ where: { userId, torrentId } }); return; }
    await this.prisma.torrentRating.upsert({ where: { userId_torrentId: { userId, torrentId } }, create: { userId, torrentId, score }, update: { score } });
  }

  /**
   * « As-tu aimé cet épisode ? » (like : true/false, null retire le pouce). Tant que le membre n'a pas noté la série en étoiles, les pouces
   * donnent aussi une note de série sur le site (voir derivedScore) ; sa note en étoiles, elle, n'est jamais écrasée.
   */
  async voteEpisode(userId: string, v: { key: string; torrentId: string; fileIndex: number; title: string; cover: string | null }, like: boolean | null) {
    const ek = episodeKey(v.key, v.torrentId, v.fileIndex);
    if (like === null) await this.prisma.vodRating.deleteMany({ where: { userId, key: ek } });
    else {
      const data = { torrentId: v.torrentId, title: v.title.slice(0, 160), cover: v.cover, kind: 'ep', score: like ? 5 : 1 };
      await this.prisma.vodRating.upsert({ where: { userId_key: { userId, key: ek } }, create: { userId, key: ek, ...data }, update: data });
    }
    const explicit = await this.prisma.vodRating.findUnique({ where: { userId_key: { userId, key: v.key.slice(0, 200) } }, select: { score: true } });
    if (explicit) return;
    const prefix = `ep:${v.key.slice(0, 120)}:`;
    const votes = await this.prisma.vodRating.findMany({ where: { userId, kind: 'ep', key: { startsWith: prefix } }, select: { score: true } });
    const ups = votes.filter((x) => x.score >= 4).length;
    await this.setSiteRating(userId, v.torrentId, derivedScore(ups, votes.length - ups) ?? 0);
  }

  /** Faut-il poser la question ? Mon pouce pour cet épisode et ma note en étoiles pour le titre. */
  async feeling(userId: string, key: string, torrentId: string, fileIndex: number) {
    const [ep, title] = await Promise.all([
      this.prisma.vodRating.findUnique({ where: { userId_key: { userId, key: episodeKey(key, torrentId, fileIndex) } }, select: { score: true } }),
      this.prisma.vodRating.findUnique({ where: { userId_key: { userId, key: key.slice(0, 200) } }, select: { score: true } }),
    ]);
    return { episode: ep ? (ep.score >= 4 ? 'up' : 'down') : null, mine: title?.score ?? null };
  }

  /** Note moyenne des membres et ma note pour un contenu. */
  async ratingOf(viewerId: string, key: string) {
    const [agg, mine] = await Promise.all([
      this.prisma.vodRating.aggregate({ where: { key: key.slice(0, 200) }, _count: { _all: true }, _avg: { score: true } }),
      this.prisma.vodRating.findUnique({ where: { userId_key: { userId: viewerId, key: key.slice(0, 200) } }, select: { score: true } }),
    ]);
    return { average: agg._avg.score ? Math.round(agg._avg.score * 10) / 10 : null, count: agg._count._all, mine: mine?.score ?? null };
  }

  async myRatings(viewerId: string, limit = 100) {
    const rows = await this.prisma.vodRating.findMany({ where: { userId: viewerId, kind: { not: 'ep' } }, orderBy: { updatedAt: 'desc' }, take: limit, select: { torrentId: true, title: true, cover: true, kind: true, score: true, updatedAt: true } });
    const secret = await this.adultAmong(rows.map((r) => r.torrentId));
    return rows.filter((r) => !secret.has(r.torrentId));
  }

  /** Les contenus les mieux notés par les membres (4 étoiles et plus de moyenne). */
  async topRated(limit = 20): Promise<{ tid: string; avg: number; n: number }[]> {
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT (array_agg("torrentId" ORDER BY "updatedAt" DESC))[1] AS tid, AVG(score)::float AS avg, COUNT(*)::int AS n
      FROM "VodRating" WHERE kind <> 'ep' GROUP BY key HAVING AVG(score) >= 4 ORDER BY AVG(score) DESC, COUNT(*) DESC LIMIT ${limit}`);
  }
}

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PeerEvent, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { lockState } from '../lockdown/lockdown-state';
import { SEED_FRESH_MS } from '../common/utils/economy';
import { isTransientError } from '../common/utils/tracker-errors';

/**
 * Pairs en mémoire, écrits dans la base par lots (« write-behind »).
 *
 * Une annonce ne fait plus aucune écriture de son côté : l'état du pair, l'upload / download crédité au membre et les compteurs du torrent sont
 * gardés ici, puis écrits ensemble toutes les 30 secondes. Sur les disques durs d'un NAS, des milliers de validations par minute deviennent une seule.
 *
 * Sécurité des chiffres : les compteurs du pair et le crédit du membre partent dans LA MÊME transaction. Si le serveur s'arrête avant l'écriture, la base
 * garde les anciens compteurs ET l'ancien crédit : à l'annonce suivante, la différence (les compteurs du client sont cumulatifs) est créditée une seule
 * fois. Rien n'est perdu ni compté en double. La table « Peer » reste à jour (à 30 s près) pour toutes les pages qui la lisent.
 */
export interface LivePeer {
  torrentId: string;
  userId: string;
  peerId: string;
  userAgent: string | null;
  ip: string;
  port: number;
  uploaded: bigint;
  downloaded: bigint;
  left: bigint;
  isSeeder: boolean;
  lastEvent: PeerEvent;
  lastAnnounceAt: Date;
  createdAt: Date;
  vod: boolean;
}

export interface Credit { up: bigint; down: bigint; seenAt: Date; ip: string }
export interface SwarmCounts { seeders: number; leechers: number }

/** Écriture en attente d'un pair : son nouvel état, ou sa suppression (`peer` à null). */
interface PendingPeer { torrentId: string; userId: string; peerId: string; peer: LivePeer | null }

export const FLUSH_EVERY_MS = 30_000;
/** Ce qui doit se voir tout de suite (Seeduction TV) n'attend pas le lot suivant. */
export const FLUSH_SOON_MS = 2_000;
/** Nombre maximal de pairs d'un même membre sur un même torrent. */
export const MAX_PEERS_PER_USER = 6;

/** Une ligne de torrent inchangée n'est rafraîchie qu'au plus une fois par ce délai (elle sert à trier par « activité »). */
const TOUCH_AFTER = '10 minutes';

const swarmKey = (userId: string, peerId: string) => `${userId}|${peerId}`;
const fullKey = (torrentId: string, userId: string, peerId: string) => `${torrentId}|${userId}|${peerId}`;

@Injectable()
export class PeerStore implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PeerStore.name);
  private swarms = new Map<string, Map<string, LivePeer>>();
  private loading = new Map<string, Promise<Map<string, LivePeer>>>();
  private pendingPeers = new Map<string, PendingPeer>();
  private credits = new Map<string, Credit>();
  private counts = new Map<string, SwarmCounts>();
  private flushing: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private soon: NodeJS.Timeout | null = null;

  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.flush(), FLUSH_EVERY_MS);
    this.timer.unref?.();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.soon) clearTimeout(this.soon);
    await this.flush();
  }

  /** Les pairs d'un torrent : lus dans la base à la première annonce après un démarrage, puis tenus en mémoire. */
  swarm(torrentId: string): Promise<Map<string, LivePeer>> {
    const known = this.swarms.get(torrentId);
    if (known) return Promise.resolve(known);
    let load = this.loading.get(torrentId);
    if (!load) {
      load = this.prisma.peer
        .findMany({ where: { torrentId } })
        .then((rows) => {
          const map = new Map<string, LivePeer>();
          for (const r of rows) {
            map.set(swarmKey(r.userId, r.peerId), {
              torrentId, userId: r.userId, peerId: r.peerId, userAgent: r.userAgent, ip: r.ip, port: r.port, uploaded: r.uploaded, downloaded: r.downloaded,
              left: r.left, isSeeder: r.isSeeder, lastEvent: r.lastEvent, lastAnnounceAt: r.lastAnnounceAt, createdAt: r.createdAt, vod: r.vod,
            });
          }
          this.swarms.set(torrentId, map);
          return map;
        })
        .finally(() => this.loading.delete(torrentId));
      this.loading.set(torrentId, load);
    }
    return load;
  }

  /** Les pairs d'un torrent déjà en mémoire (sans jamais toucher à la base). */
  loaded(torrentId: string): Map<string, LivePeer> | undefined {
    return this.swarms.get(torrentId);
  }

  get(torrentId: string, userId: string, peerId: string): LivePeer | undefined {
    return this.swarms.get(torrentId)?.get(swarmKey(userId, peerId));
  }

  set(peer: LivePeer) {
    let map = this.swarms.get(peer.torrentId);
    if (!map) this.swarms.set(peer.torrentId, (map = new Map()));
    const k = swarmKey(peer.userId, peer.peerId);
    if (!map.has(k)) {
      // Un membre n'a pas des centaines de clients sur un même torrent : au-delà de MAX_PEERS_PER_USER, le plus ancien est retiré (sinon des milliers de peer_id inventés gonflent la mémoire,
      // les écritures et les compteurs de seeders, et cachent les vrais pairs).
      const mine = [...map.values()].filter((p) => p.userId === peer.userId);
      if (mine.length >= MAX_PEERS_PER_USER) {
        mine.sort((a, b) => a.lastAnnounceAt.getTime() - b.lastAnnounceAt.getTime());
        for (const old of mine.slice(0, mine.length - MAX_PEERS_PER_USER + 1)) this.remove(old.torrentId, old.userId, old.peerId);
      }
    }
    map.set(k, peer);
    this.pendingPeers.set(fullKey(peer.torrentId, peer.userId, peer.peerId), { torrentId: peer.torrentId, userId: peer.userId, peerId: peer.peerId, peer });
  }

  remove(torrentId: string, userId: string, peerId: string) {
    this.swarms.get(torrentId)?.delete(swarmKey(userId, peerId));
    this.pendingPeers.set(fullKey(torrentId, userId, peerId), { torrentId, userId, peerId, peer: null });
  }

  countsOf(torrentId: string): SwarmCounts {
    let seeders = 0;
    let leechers = 0;
    for (const p of this.swarms.get(torrentId)?.values() ?? []) p.isSeeder ? seeders++ : leechers++;
    return { seeders, leechers };
  }

  credit(userId: string, up: bigint, down: bigint, ip: string, at: Date) {
    const cur = this.credits.get(userId);
    this.credits.set(userId, { up: (cur?.up ?? 0n) + up, down: (cur?.down ?? 0n) + down, seenAt: at, ip });
  }

  /** Crédit pas encore écrit : à ajouter aux chiffres lus dans la base (contrôle du ratio minimum). */
  pendingCredit(userId: string): { up: bigint; down: bigint } {
    const c = this.credits.get(userId);
    return { up: c?.up ?? 0n, down: c?.down ?? 0n };
  }

  setCounts(torrentId: string, counts: SwarmCounts) {
    this.counts.set(torrentId, counts);
  }

  /** La ligne du torrent vient d'être écrite directement : les compteurs en attente ne doivent pas l'écraser. */
  dropCounts(torrentId: string) {
    this.counts.delete(torrentId);
  }

  /** Avance le prochain lot (plusieurs demandes rapprochées n'en font qu'un). */
  flushSoon() {
    if (this.soon) return;
    this.soon = setTimeout(() => {
      this.soon = null;
      void this.flush();
    }, FLUSH_SOON_MS);
    this.soon.unref?.();
  }

  /** Écrit tout ce qui est en attente. Un seul lot à la fois ; ne lève jamais d'erreur. */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing.then(() => (this.pendingPeers.size || this.credits.size || this.counts.size ? this.flush() : undefined));
    this.flushing = this.runFlush()
      .catch((e) => this.logger.error(`Écriture des pairs impossible : ${String(e?.message ?? e).slice(0, 600)}`))
      .finally(() => (this.flushing = null));
    return this.flushing;
  }

  private async runFlush() {
    // Alerte générale (site verrouillé ou en restauration) : on n'écrit rien dans une base qu'on est en train de chiffrer ou de recharger.
    if (lockState.blocking) {
      this.swarms.clear();
      this.pendingPeers.clear();
      this.credits.clear();
      this.counts.clear();
      return;
    }
    this.prune();
    if (!this.pendingPeers.size && !this.credits.size && !this.counts.size) return;
    const peers = [...this.pendingPeers.values()];
    const credits = [...this.credits.entries()];
    const counts = [...this.counts.entries()];
    this.pendingPeers = new Map();
    this.credits = new Map();
    this.counts = new Map();
    try {
      await this.writeBatch(peers, credits, counts);
    } catch (err: any) {
      if (isTransientError(err)) {
        this.requeue(peers, credits);
        for (const [id, c] of counts) if (!this.counts.has(id)) this.counts.set(id, c);
        this.logger.warn(`Base momentanément indisponible : ${peers.length} pair(s) seront écrits au prochain lot`);
        return;
      }
      this.logger.error(`Écriture groupée des pairs en échec, reprise ligne par ligne : ${String(err?.message ?? err).slice(0, 600)}`);
      await this.writeOneByOne(peers, credits, counts);
    }
  }

  /** Remet en attente ce qui n'a pas pu être écrit, sans écraser ce qui est arrivé de plus récent entre-temps. */
  private requeue(peers: PendingPeer[], credits: [string, Credit][]) {
    for (const p of peers) {
      const key = fullKey(p.torrentId, p.userId, p.peerId);
      if (!this.pendingPeers.has(key)) this.pendingPeers.set(key, p);
    }
    for (const [userId, c] of credits) {
      const cur = this.credits.get(userId);
      this.credits.set(userId, cur ? { up: cur.up + c.up, down: cur.down + c.down, seenAt: cur.seenAt, ip: cur.ip } : c);
    }
  }

  private async writeBatch(peers: PendingPeer[], credits: [string, Credit][], counts: [string, SwarmCounts][]) {
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    const gone = peers.filter((p) => !p.peer).map((p) => ({ torrentId: p.torrentId, userId: p.userId, peerId: p.peerId }));
    // Toujours le même ordre de lignes : évite les interblocages avec les autres écritures du site.
    const kept = peers.filter((p) => p.peer).sort((a, b) => (fullKey(a.torrentId, a.userId, a.peerId) < fullKey(b.torrentId, b.userId, b.peerId) ? -1 : 1))
      .map(({ peer }) => {
        const p = peer!;
        return {
          id: randomUUID(), torrentId: p.torrentId, userId: p.userId, peerId: p.peerId, userAgent: p.userAgent, ip: p.ip, port: p.port, uploaded: String(p.uploaded), downloaded: String(p.downloaded),
          left: String(p.left), isSeeder: p.isSeeder, lastEvent: p.lastEvent, lastAnnounceAt: p.lastAnnounceAt.toISOString(), createdAt: p.createdAt.toISOString(), vod: p.vod,
        };
      });
    if (gone.length) {
      ops.push(this.prisma.$executeRaw`
        DELETE FROM "Peer" p USING jsonb_to_recordset(${JSON.stringify(gone)}::jsonb) AS r("torrentId" text, "userId" text, "peerId" text)
        WHERE p."torrentId" = r."torrentId" AND p."userId" = r."userId" AND p."peerId" = r."peerId"`);
    }
    if (kept.length) {
      // Les jointures écartent les pairs d'un torrent ou d'un compte supprimé entre-temps (sinon tout le lot échouerait).
      ops.push(this.prisma.$executeRaw`
        INSERT INTO "Peer" ("id", "torrentId", "userId", "peerId", "userAgent", "ip", "port", "uploaded", "downloaded", "left", "isSeeder", "lastEvent", "lastAnnounceAt", "createdAt", "vod")
        SELECT r.id, r."torrentId", r."userId", r."peerId", r."userAgent", r.ip, r.port, r.uploaded, r.downloaded, r."left", r."isSeeder", r."lastEvent"::"PeerEvent", r."lastAnnounceAt", r."createdAt", r.vod
        FROM jsonb_to_recordset(${JSON.stringify(kept)}::jsonb) AS r(id text, "torrentId" text, "userId" text, "peerId" text, "userAgent" text, ip text, port int, uploaded bigint, downloaded bigint,
          "left" bigint, "isSeeder" boolean, "lastEvent" text, "lastAnnounceAt" timestamp, "createdAt" timestamp, vod boolean)
        JOIN "Torrent" t ON t.id = r."torrentId"
        JOIN "User" u ON u.id = r."userId"
        ON CONFLICT ("torrentId", "userId", "peerId") DO UPDATE SET
          "userAgent" = EXCLUDED."userAgent", "ip" = EXCLUDED."ip", "port" = EXCLUDED."port", "uploaded" = EXCLUDED."uploaded", "downloaded" = EXCLUDED."downloaded",
          "left" = EXCLUDED."left", "isSeeder" = EXCLUDED."isSeeder", "lastEvent" = EXCLUDED."lastEvent", "lastAnnounceAt" = EXCLUDED."lastAnnounceAt", "vod" = EXCLUDED."vod"`);
    }
    if (credits.length) {
      const rows = [...credits].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([id, c]) => ({ id, up: String(c.up), down: String(c.down), seenAt: c.seenAt.toISOString(), ip: c.ip }));
      ops.push(this.prisma.$executeRaw`
        UPDATE "User" u SET "uploaded" = u."uploaded" + r.up, "downloaded" = u."downloaded" + r.down, "lastSeenAt" = r."seenAt", "lastIp" = r.ip
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(id text, up bigint, down bigint, "seenAt" timestamp, ip text)
        WHERE u.id = r.id`);
    }
    if (counts.length) {
      const rows = [...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([id, c]) => ({ id, seeders: c.seeders, leechers: c.leechers }));
      ops.push(this.prisma.$executeRaw`
        UPDATE "Torrent" t SET "seeders" = r.seeders, "leechers" = r.leechers, "zeroSeedersSince" = CASE WHEN r.seeders > 0 THEN NULL ELSE t."zeroSeedersSince" END,
          "updatedAt" = (now() AT TIME ZONE 'UTC')
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(id text, seeders int, leechers int)
        WHERE t.id = r.id AND (t."seeders" <> r.seeders OR t."leechers" <> r.leechers OR (r.seeders > 0 AND t."zeroSeedersSince" IS NOT NULL)
          OR t."updatedAt" < (now() AT TIME ZONE 'UTC') - ${TOUCH_AFTER}::interval)`);
    }
    await this.prisma.$transaction(ops);
  }

  /** Filet de sécurité : les mêmes écritures par Prisma, un membre à la fois (ses pairs et son crédit restent dans la même transaction). */
  private async writeOneByOne(peers: PendingPeer[], credits: [string, Credit][], counts: [string, SwarmCounts][]) {
    const creditOf = new Map(credits);
    const userIds = new Set([...peers.map((p) => p.userId), ...creditOf.keys()]);
    for (const userId of userIds) {
      const mine = peers.filter((p) => p.userId === userId);
      const credit = creditOf.get(userId);
      try {
        const ops: any[] = [];
        for (const p of mine) {
          const where = { torrentId: p.torrentId, userId: p.userId, peerId: p.peerId };
          if (!p.peer) { ops.push(this.prisma.peer.deleteMany({ where })); continue; }
          const { torrentId, userId: owner, peerId, createdAt, ...data } = p.peer;
          ops.push(this.prisma.peer.upsert({ where: { torrentId_userId_peerId: where }, create: { torrentId, userId: owner, peerId, createdAt, ...data }, update: data }));
        }
        if (credit) ops.push(this.prisma.user.updateMany({ where: { id: userId }, data: { uploaded: { increment: credit.up }, downloaded: { increment: credit.down }, lastSeenAt: credit.seenAt, lastIp: credit.ip } }));
        await this.prisma.$transaction(ops);
      } catch (err: any) {
        if (isTransientError(err)) this.requeue(mine, credit ? [[userId, credit]] : []);
        else this.logger.error(`Pairs du membre ${userId} non écrits : ${String(err?.message ?? err).slice(0, 400)}`);
      }
    }
    for (const [id, c] of counts) {
      await this.prisma.torrent.updateMany({ where: { id }, data: { seeders: c.seeders, leechers: c.leechers, ...(c.seeders > 0 ? { zeroSeedersSince: null } : {}) } }).catch(() => undefined);
    }
  }

  /** Oublie les pairs muets depuis trop longtemps (la base les purge de son côté, voir StatsService.purgeStalePeers). */
  private prune() {
    const cutoff = Date.now() - SEED_FRESH_MS;
    for (const map of this.swarms.values()) {
      for (const [key, p] of map) if (p.lastAnnounceAt.getTime() < cutoff && !this.pendingPeers.has(fullKey(p.torrentId, p.userId, p.peerId))) map.delete(key);
    }
  }
}

import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AdultService } from '../adult/adult.service';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomBytes } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { moveDonated, spendDonatedFirst } from '../common/utils/points';
import { freeleechUsedThisWeek } from '../common/utils/freeleech-cost';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { TrackerService } from '../tracker/tracker.service';
import { downloadMarginBytes } from '../common/utils/download-margin';
import { SeededTorrent, memberHourly } from '../common/utils/bonus-rate';
import { dropHnrWarnings, ECONOMY, hnrAbandoned, SEED_FRESH_MS, SHOP_ITEMS } from '../common/utils/economy';
import { FOUNDER } from '../common/utils/founders';
import { STAFF_ROLES } from '../common/utils/staff-2fa';
import { setSource } from '../common/utils/ledger';

const TOKEN_DURATION_MS = 7 * 86400_000;

@Injectable()
export class EconomyService {
  private readonly logger = new Logger(EconomyService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private settings: SettingsService,
    private tracker: TrackerService,
    private adult: AdultService,
  ) {}

  // ------------------------------------------------------------------ tâches planifiées

  /** Les torrents approuvés que chaque membre seede en ce moment (une ligne par torrent), avec leur taille et leur nombre de seeders. */
  private async seededTorrents(userId?: string): Promise<Map<string, SeededTorrent[]>> {
    const rows = userId
      ? await this.prisma.$queryRaw<{ userId: string; size: bigint; seeders: number }[]>`
          SELECT DISTINCT ON (p."userId", p."torrentId") p."userId", t."size", t."seeders" FROM "Peer" p JOIN "Torrent" t ON t."id" = p."torrentId"
          WHERE p."userId" = ${userId} AND p."isSeeder" = true AND p."lastAnnounceAt" > now() - interval '45 minutes' AND t."status" = 'APPROVED'`
      : await this.prisma.$queryRaw<{ userId: string; size: bigint; seeders: number }[]>`
          SELECT DISTINCT ON (p."userId", p."torrentId") p."userId", t."size", t."seeders" FROM "Peer" p JOIN "Torrent" t ON t."id" = p."torrentId"
          WHERE p."isSeeder" = true AND p."lastAnnounceAt" > now() - interval '45 minutes' AND t."status" = 'APPROVED'`;
    const out = new Map<string, SeededTorrent[]>();
    for (const r of rows) out.set(r.userId, [...(out.get(r.userId) ?? []), { size: Number(r.size), seeders: r.seeders }]);
    return out;
  }

  /** Chaque heure : points bonus pour chaque torrent activement seedé. Un gros torrent et un torrent rare rapportent plus (voir common/utils/bonus-rate.ts). */
  @Cron(CronExpression.EVERY_HOUR)
  async accrueBonus() {
    const seeding = await this.seededTorrents();
    if (seeding.size === 0) return;
    // Les membres fondateurs gagnent un peu plus de points en seedant (+5 %).
    const founders = new Set((await this.prisma.user.findMany({ where: { founderAt: { not: null } }, select: { id: true } })).map((f) => f.id));
    const pays = [...seeding].map(([userId, list]) => ({ userId, points: Math.round(memberHourly(list, ECONOMY.bonusPerTorrentHour, ECONOMY.bonusMaxTorrents) * (founders.has(userId) ? FOUNDER.bonusMultiplier : 1) * 100) / 100 })).filter((p) => p.points > 0);
    if (pays.length === 0) return;
    await this.prisma.$transaction([setSource(this.prisma, 'seed'), ...pays.map((p) => this.prisma.user.update({ where: { id: p.userId }, data: { bonusPoints: { increment: p.points } } }))]);
    this.logger.log(`Bonus crédité à ${pays.length} membre(s)`);
  }

  /**
   * Toutes les 15 minutes : un torrent approuvé resté à 0 seeder pendant ECONOMY.deadAfterHours (délai de grâce,
   * pour ignorer les coupures courtes) passe automatiquement DEAD. `diedAt` sert ensuite à calculer la récompense
   * de reseed (voir TrackerService) — pas de récompense pour le passage à DEAD lui-même, juste pour celui qui le
   * relance ensuite, et seulement une fois confirmé que ça a vraiment servi.
   */
  @Cron('*/15 * * * *')
  async markDeadTorrents() {
    // Rattrapage : un torrent resté à 0 seeder sans que le début de la panne ait été noté (ancienne purge des peers inactifs)
    // reçoit sa date de dernière modification comme début, pour qu'il puisse enfin passer DEAD.
    await this.prisma.$executeRaw`UPDATE "Torrent" SET "zeroSeedersSince" = "updatedAt" WHERE status = 'APPROVED' AND seeders = 0 AND "zeroSeedersSince" IS NULL`;
    const cutoff = new Date(Date.now() - ECONOMY.deadAfterHours * 3600_000);
    const dying = await this.prisma.torrent.findMany({ where: { status: 'APPROVED', seeders: 0, zeroSeedersSince: { lte: cutoff } }, select: { id: true, name: true, uploaderId: true }, take: 500 });
    const { count } = await this.prisma.torrent.updateMany({
      where: { id: { in: dying.map((t) => t.id) }, status: 'APPROVED', seeders: 0 },
      data: { status: 'DEAD', diedAt: new Date() },
    });
    if (count > 0) this.logger.log(`${count} torrent(s) passé(s) DEAD (0 seeder depuis plus de ${ECONOMY.deadAfterHours}h)`);
    // L'envoyeur est prévenu (une notification regroupée s'il en a plusieurs) : à lui de remettre le torrent en seed ou de demander un reseed.
    for (const t of dying) {
      await this.notifications.notify({
        userId: t.uploaderId, type: 'RESEED_REQUEST', category: 'torrents', title: `☠️ « ${t.name.slice(0, 80)} » n'a plus de seeder`, titleMany: '☠️ {n} de tes torrents n’ont plus de seeder',
        groupKey: `dead:${t.uploaderId}`, body: 'Remets-le en seed ou demande un reseed pour que les autres puissent le télécharger.', link: `/torrents/${t.id}`,
      }).catch(() => undefined);
    }
  }

  /**
   * Toutes les 30 minutes : confirme les récompenses de reseed en attente là où personne d'autre n'a encore fini de
   * télécharger, mais où le releveur a tenu le seed assez longtemps tout seul (voir TrackerService pour le détail
   * complet de la règle et son garde-fou anti-abus).
   */
  @Cron('*/30 * * * *')
  async confirmLongSeedReseedRewards() {
    await this.tracker.confirmLongSeedPendingRewards();
  }

  /** Les hit & run déjà régularisés ne laissent plus d'avertissement au dossier (ceux d'avant cette règle sont nettoyés ici, quelques-uns à la fois). */
  private async tidyRegularizedWarnings() {
    const rows = await this.prisma.snatch.findMany({ where: { hnr: true, satisfied: true }, select: { userId: true, torrentId: true }, take: 200, orderBy: { completedAt: 'desc' } });
    for (const r of rows) await dropHnrWarnings(this.prisma, r.userId, r.torrentId).catch(() => undefined);
  }

  /** Chaque heure : détecte les « hit & run » (torrent complété, délai de grâce écoulé, seed insuffisant, plus de seed en cours). */
  @Cron('15 * * * *')
  async detectHitAndRun() {
    await this.tidyRegularizedWarnings();
    const cutoff = new Date(Date.now() - ECONOMY.hnrGraceHours * 3600_000);
    const candidates = await this.prisma.snatch.findMany({
      where: { satisfied: false, hnr: false, completedAt: { lt: cutoff } },
      take: 500,
      orderBy: { completedAt: 'asc' },
    });
    // Donateurs : hit & run désactivé tant que leur avantage est actif (leurs torrents complétés sont comptés comme réguliers).
    // Exemptés : donateurs (avantage actif) et équipe (ses transferts ne sont pas comptabilisés).
    const exempt = new Set((await this.prisma.user.findMany({ where: { id: { in: [...new Set(candidates.map((c) => c.userId))] }, OR: [{ hnrExemptUntil: { gt: new Date() } }, { role: { in: [...STAFF_ROLES] } }] }, select: { id: true } })).map((u) => u.id));
    for (const s of candidates) {
      if (exempt.has(s.userId)) { await this.prisma.snatch.update({ where: { id: s.id }, data: { satisfied: true } }); continue; }
      const seeding = await this.prisma.peer.count({ where: { userId: s.userId, torrentId: s.torrentId, isSeeder: true } });
      // Il seede encore, ou son dernier signe de partage est trop récent pour parler d'abandon (annonce en retard, déploiement du site) : on lui laisse le temps.
      if (!hnrAbandoned({ seedingNow: seeding > 0, lastSeedAt: s.lastSeedAt, completedAt: s.completedAt })) continue;
      const torrent = await this.prisma.torrent.findUnique({ where: { id: s.torrentId }, select: { name: true, uploaderId: true } });
      if (!torrent || torrent.uploaderId === s.userId) {
        await this.prisma.snatch.update({ where: { id: s.id }, data: { satisfied: true } }); // torrent supprimé ou à lui : rien à régulariser
        continue;
      }
      await this.prisma.$transaction([
        this.prisma.snatch.update({ where: { id: s.id }, data: { hnr: true } }),
        this.prisma.warning.create({
          data: {
            userId: s.userId,
            reason: `Hit & run : « ${torrent.name} » abandonné après ${Math.floor(s.seedSeconds / 3600)} h de seed (minimum ${ECONOMY.hnrSeedHours} h)`,
            issuedBy: 'Système',
          },
        }),
      ]);
      await this.notifications.notify({
        userId: s.userId,
        type: 'SYSTEM',
        title: 'Hit & run détecté',
        body: `Reprends le seed de « ${torrent.name} » jusqu'à ${ECONOMY.hnrSeedHours} h (ou un ratio de ${ECONOMY.hnrRatio} sur ce torrent) pour régulariser.`,
        link: '/hit-and-run',
      });
    }
  }

  /** Chaque nuit : supprime les jetons freeleech expirés. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async cleanExpired() {
    await this.prisma.personalFreeleech.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  }

  // ------------------------------------------------------------------ lecture

  async overview(userId: string) {
    const [user, seeding, hnrList, freeleechUntil] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { bonusPoints: true, freeleechTokens: true, uploaded: true, downloaded: true, minRatio: true } }),
      this.prisma.$queryRaw<{ n: bigint }[]>`
        SELECT COUNT(DISTINCT "torrentId") AS n FROM "Peer" WHERE "userId" = ${userId} AND "isSeeder" = true AND "lastAnnounceAt" > now() - interval '45 minutes'`,
      this.prisma.snatch.findMany({ where: { userId, hnr: true, satisfied: false }, orderBy: { completedAt: 'desc' }, take: 50 }),
      this.settings.freeleechUntil(),
    ]);
    if (!user) throw new NotFoundException('Utilisateur introuvable');

    const torrents = await this.prisma.torrent.findMany({ where: { id: { in: hnrList.map((h) => h.torrentId) } }, select: { id: true, name: true } });
    const names = new Map(torrents.map((t) => [t.id, t.name]));
    const seedingCount = Number(seeding[0]?.n ?? 0);
    // Un hit & run dont le torrent est seedé à nouveau est « en réparation » : il disparaît à 72 h / ratio 1 mais ne compte plus comme un cas à problème.
    const activePeers = hnrList.length ? await this.prisma.peer.findMany({ where: { userId, isSeeder: true, torrentId: { in: hnrList.map((h) => h.torrentId) }, lastAnnounceAt: { gt: new Date(Date.now() - SEED_FRESH_MS) } }, select: { torrentId: true } }) : [];
    const repairingNow = new Set(activePeers.map((p) => p.torrentId));

    return {
      points: user.bonusPoints,
      tokens: user.freeleechTokens,
      seedingCount,
      perHour: memberHourly((await this.seededTorrents(userId)).get(userId) ?? [], ECONOMY.bonusPerTorrentHour, ECONOMY.bonusMaxTorrents),
      freeleechUntil,
      rules: { hnrSeedHours: ECONOMY.hnrSeedHours, hnrRatio: ECONOMY.hnrRatio, hnrGraceHours: ECONOMY.hnrGraceHours, hnrLimit: ECONOMY.hnrLimit, ratioGraceGb: ECONOMY.ratioGraceGb, welcomeUploadGb: ECONOMY.welcomeUploadGb, bonusMaxTorrents: ECONOMY.bonusMaxTorrents, uploadFreeleechCost: ECONOMY.uploadFreeleechCost, uploadFreeleechWeeklyMax: ECONOMY.uploadFreeleechWeeklyMax },
      freeleechWeekUsed: await freeleechUsedThisWeek(this.prisma, userId),
      // Ratio minimum du membre (celui du site, 0,5 par défaut) et marge de téléchargement qui en découle : c'est lui, et non un ratio de 1, que le tracker applique.
      minRatio: user.minRatio,
      downloadMarginBytes: downloadMarginBytes(Number(user.uploaded), Number(user.downloaded), user.minRatio, ECONOMY.ratioGraceGb * 1e9),
      unresolved: hnrList.map((h) => ({
        id: h.id, torrentId: h.torrentId, name: names.get(h.torrentId) ?? '(torrent supprimé)',
        seedHours: Math.floor(h.seedSeconds / 3600), completedAt: h.completedAt, repairing: repairingNow.has(h.torrentId),
      })),
      shop: SHOP_ITEMS,
    };
  }

  /** Le freeleech personnel du compte (cadeau de bienvenue, récompense), s'il court encore : il couvre tous les torrents. */
  async accountFreeleechUntil(userId: string): Promise<Date | null> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { freeleechUntil: true } });
    return u?.freeleechUntil && u.freeleechUntil > new Date() ? u.freeleechUntil : null;
  }

  /**
   * « Mes seeds à terminer » : les torrents téléchargés dont l'obligation de seed (temps ou ratio) n'est pas encore remplie,
   * du plus urgent au moins urgent. `status` : hnr (déjà averti), idle (ne seede pas en ce moment), seeding (en cours).
   */
  async seedObligations(userId: string) {
    const snatches = await this.prisma.snatch.findMany({
      where: { userId, satisfied: false, torrent: { uploaderId: { not: userId } } },
      orderBy: { completedAt: 'desc' },
      take: 200,
      include: { torrent: { select: { id: true, name: true, size: true, coverImage: true, status: true } } },
    });
    const byTorrent = new Map<string, (typeof snatches)[number]>();
    for (const s of snatches) if (!byTorrent.has(s.torrentId)) byTorrent.set(s.torrentId, s); // le plus récent par torrent
    const list = [...byTorrent.values()];
    const peers = list.length
      ? await this.prisma.peer.findMany({ where: { userId, torrentId: { in: list.map((s) => s.torrentId) } }, select: { torrentId: true, isSeeder: true, uploaded: true, lastAnnounceAt: true } })
      : [];
    const required = ECONOMY.hnrSeedHours * 3600;
    const fresh = Date.now() - 45 * 60_000;
    const items = list.map((s) => {
      const mine = peers.filter((p) => p.torrentId === s.torrentId);
      const seedingNow = mine.some((p) => p.isSeeder && p.lastAnnounceAt.getTime() > fresh);
      const uploaded = mine.reduce((n, p) => n + Number(p.uploaded), 0);
      const size = Number(s.torrent.size);
      const status = s.hnr ? (seedingNow ? 'repairing' : 'hnr') : seedingNow ? 'seeding' : 'idle';
      return {
        torrentId: s.torrentId, name: s.torrent.name, coverImage: s.torrent.coverImage, size,
        completedAt: s.completedAt, seedSeconds: s.seedSeconds, requiredSeconds: required,
        remainingSeconds: Math.max(0, required - s.seedSeconds),
        ratio: size > 0 ? Math.round((uploaded / size) * 100) / 100 : 0,
        deadline: new Date(s.completedAt.getTime() + ECONOMY.hnrGraceHours * 3600_000),
        status,
      };
    });
    const rank = { hnr: 0, repairing: 1, idle: 2, seeding: 3 } as const;
    items.sort((a, b) => rank[a.status as keyof typeof rank] - rank[b.status as keyof typeof rank] || (a.status === 'seeding' ? a.remainingSeconds - b.remainingSeconds : a.deadline.getTime() - b.deadline.getTime()));
    return {
      rules: { hnrSeedHours: ECONOMY.hnrSeedHours, hnrRatio: ECONOMY.hnrRatio, hnrGraceHours: ECONOMY.hnrGraceHours },
      counts: { total: items.length, hnr: items.filter((i) => i.status === 'hnr').length, repairing: items.filter((i) => i.status === 'repairing').length, idle: items.filter((i) => i.status === 'idle').length, seeding: items.filter((i) => i.status === 'seeding').length },
      items,
    };
  }

  /**
   * Page « Mon activité » : tout ce que le membre télécharge et partage — seeds et téléchargements en cours (pairs actifs),
   * historique des téléchargements terminés, et ses propres envois — avec les volumes échangés.
   */
  async activity(userId: string) {
    const hiddenSet = new Set(await this.adult.hiddenFor(userId)); // catégories adultes masquées par ce membre : absentes de sa page, comme partout
    const fresh = new Date(Date.now() - 45 * 60_000);
    const [user, peers, snatches, uploads, adultCats] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { uploaded: true, downloaded: true } }),
      this.prisma.peer.findMany({ where: { userId, lastAnnounceAt: { gt: fresh }, NOT: { vod: true, isSeeder: false } }, include: { torrent: { select: { id: true, name: true, size: true, coverImage: true, categoryId: true } } } }), // le téléchargement de Seeduction TV n'est jamais montré
      this.prisma.snatch.findMany({
        where: { userId }, orderBy: { completedAt: 'desc' }, take: 300,
        include: { torrent: { select: { id: true, name: true, size: true, coverImage: true, uploaderId: true, categoryId: true } } },
      }),
      this.prisma.torrent.findMany({
        where: { uploaderId: userId }, orderBy: { createdAt: 'desc' }, take: 200,
        select: { id: true, name: true, size: true, coverImage: true, status: true, seeders: true, leechers: true, completedCount: true, createdAt: true, categoryId: true },
      }),
      this.prisma.category.findMany({ where: { OR: [{ adult: true }, { parent: { adult: true } }] }, select: { id: true } }),
    ]);
    const adultIds = new Set(adultCats.map((c) => c.id)); // indicateur `adult` ; les pochettes s'affichent si le membre a activé le contenu pour adultes

    // Un même torrent peut avoir plusieurs pairs (plusieurs clients) : on les réunit.
    const byTorrent = new Map<string, { t: (typeof peers)[number]['torrent']; seeding: boolean; leeching: boolean; left: number; up: number; down: number; last: Date }>();
    for (const p of peers) {
      const cur = byTorrent.get(p.torrentId) ?? { t: p.torrent, seeding: false, leeching: false, left: Number.MAX_SAFE_INTEGER, up: 0, down: 0, last: p.lastAnnounceAt };
      if (p.isSeeder) cur.seeding = true; else cur.leeching = true;
      cur.left = Math.min(cur.left, Number(p.left));
      cur.up += Number(p.uploaded);
      cur.down += Number(p.downloaded);
      if (p.lastAnnounceAt > cur.last) cur.last = p.lastAnnounceAt;
      byTorrent.set(p.torrentId, cur);
    }
    const snatchByTorrent = new Map<string, (typeof snatches)[number]>();
    for (const s of snatches) if (!snatchByTorrent.has(s.torrentId)) snatchByTorrent.set(s.torrentId, s);
    const required = ECONOMY.hnrSeedHours * 3600;
    const row = (id: string, c: { t: any; up: number; down: number; left: number; last: Date }) => {
      const size = Number(c.t.size);
      const sn = snatchByTorrent.get(id);
      return {
        torrentId: id, name: c.t.name, coverImage: c.t.coverImage, adult: adultIds.has(c.t.categoryId), size,
        uploaded: c.up, downloaded: c.down, ratio: c.down > 0 ? Math.round((c.up / c.down) * 100) / 100 : c.up > 0 ? null : 0,
        progress: size > 0 ? Math.max(0, Math.min(1, 1 - c.left / size)) : 1, lastAnnounceAt: c.last,
        seedSeconds: sn?.seedSeconds ?? 0, requiredSeconds: required, obligationDone: sn ? sn.satisfied : null,
      };
    };
    const live = [...byTorrent.entries()].filter(([, c]) => !hiddenSet.has(c.t.categoryId));
    const seeding = live.filter(([, c]) => c.seeding).map(([id, c]) => row(id, c)).sort((a, b) => b.uploaded - a.uploaded);
    const leeching = live.filter(([, c]) => c.leeching && !c.seeding).map(([id, c]) => row(id, c)).sort((a, b) => b.progress - a.progress);
    const seedingNow = new Set(seeding.map((r) => r.torrentId));

    // Volumes échangés sur chaque torrent terminé (suivi quotidien des annonces) : « reçu » et « envoyé », avec la première journée connue.
    const flows = snatchByTorrent.size ? await this.prisma.userTorrentFlow.groupBy({ by: ['torrentId'], where: { userId, torrentId: { in: [...snatchByTorrent.keys()] } }, _sum: { up: true, down: true }, _min: { day: true } }) : [];
    const flowOf = new Map(flows.map((f) => [f.torrentId, f]));
    const completed = [...snatchByTorrent.values()].filter((s) => !hiddenSet.has(s.torrent.categoryId)).map((s) => ({
      torrentId: s.torrentId, name: s.torrent.name, coverImage: s.torrent.coverImage, adult: adultIds.has(s.torrent.categoryId), size: Number(s.torrent.size), completedAt: s.completedAt,
      startedAt: s.startedAt ?? null, firstDay: flowOf.get(s.torrentId)?._min.day ?? null,
      receivedBytes: flowOf.has(s.torrentId) ? Number(flowOf.get(s.torrentId)!._sum.down ?? 0n) : null, sentBytes: flowOf.has(s.torrentId) ? Number(flowOf.get(s.torrentId)!._sum.up ?? 0n) : null,
      seedSeconds: s.seedSeconds, requiredSeconds: required, satisfied: s.satisfied,
      // Un hit & run régularisé est clos : il ne s'affiche plus comme un hit & run (seulement l'obligation atteinte).
      hnr: s.hnr && !s.satisfied, hnrResolved: s.hnr && s.satisfied, own: s.torrent.uploaderId === userId, seedingNow: seedingNow.has(s.torrentId),
    }));

    return {
      totals: {
        seeding: seeding.length, leeching: leeching.length, completed: completed.length, uploads: uploads.length,
        uploadedBytes: Number(user?.uploaded ?? 0), downloadedBytes: Number(user?.downloaded ?? 0),
        seedingBytes: seeding.reduce((n, r) => n + r.size, 0),
      },
      seeding, leeching, completed,
      uploads: uploads.filter((u) => !hiddenSet.has(u.categoryId)).map(({ categoryId, ...u }) => ({ ...u, size: Number(u.size) })),
      rules: { hnrSeedHours: ECONOMY.hnrSeedHours },
    };
  }

  /**
   * Tous les torrents du membre réunis en UNE liste (un torrent = une ligne, même s'il est à la fois terminé, en seed et à lui) : ce qu'il seede ou télécharge
   * en ce moment, tout ce qu'il a terminé, et ses propres envois, avec la catégorie, les dates, les volumes échangés et l'état de l'obligation de seed.
   * La page filtre, trie et choisit ses colonnes elle-même : on renvoie tout (plafonné) plutôt que de multiplier les requêtes.
   */
  async myTorrents(userId: string) {
    const fresh = new Date(Date.now() - SEED_FRESH_MS);
    const pick = { id: true, name: true, size: true, coverImage: true, uploaderId: true, createdAt: true, status: true, resolution: true, language: true, seeders: true, leechers: true, completedCount: true, category: { select: { id: true, name: true, parent: { select: { id: true, name: true } } } } } as const;
    const [user, peers, snatches, uploads] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { uploaded: true, downloaded: true } }),
      this.prisma.peer.findMany({ where: { userId, lastAnnounceAt: { gt: fresh }, NOT: { vod: true, isSeeder: false } }, select: { torrentId: true, isSeeder: true, left: true, uploaded: true, downloaded: true, lastAnnounceAt: true, torrent: { select: pick } } }),
      this.prisma.snatch.findMany({ where: { userId }, orderBy: { completedAt: 'desc' }, take: 3000, include: { torrent: { select: pick } } }),
      this.prisma.torrent.findMany({ where: { uploaderId: userId }, orderBy: { createdAt: 'desc' }, take: 1500, select: pick }),
    ]);
    type T = (typeof uploads)[number];
    const rows = new Map<string, { t: T; live?: { seeding: boolean; leeching: boolean; left: number; up: number; down: number; last: Date }; snatch?: (typeof snatches)[number]; mine: boolean }>();
    const slot = (t: T) => { let r = rows.get(t.id); if (!r) { r = { t, mine: false }; rows.set(t.id, r); } return r; };
    for (const p of peers) {
      const r = slot(p.torrent as T);
      const l = r.live ?? { seeding: false, leeching: false, left: Number.MAX_SAFE_INTEGER, up: 0, down: 0, last: p.lastAnnounceAt };
      if (p.isSeeder) l.seeding = true; else l.leeching = true;
      l.left = Math.min(l.left, Number(p.left)); l.up += Number(p.uploaded); l.down += Number(p.downloaded);
      if (p.lastAnnounceAt > l.last) l.last = p.lastAnnounceAt;
      r.live = l;
    }
    for (const s of snatches) { const r = slot(s.torrent as T); if (!r.snatch) r.snatch = s; } // le plus récent par torrent
    for (const t of uploads) slot(t).mine = true;

    const flowIds = [...rows.keys()];
    const flows = flowIds.length ? await this.prisma.userTorrentFlow.groupBy({ by: ['torrentId'], where: { userId, torrentId: { in: flowIds } }, _sum: { up: true, down: true }, _min: { day: true } }) : [];
    const flowOf = new Map(flows.map((f) => [f.torrentId, f]));
    const required = ECONOMY.hnrSeedHours * 3600;

    const items = [...rows.values()].map(({ t, live, snatch, mine }) => {
      const size = Number(t.size);
      const f = flowOf.get(t.id);
      const own = mine || t.uploaderId === userId;
      const received = f ? Number(f._sum.down ?? 0n) : live ? live.down : null;
      const sent = f ? Number(f._sum.up ?? 0n) : live ? live.up : null;
      const leechingNow = !!live?.leeching && !live.seeding;
      const state: 'done' | 'progress' | 'idle' | 'hnr' | 'none' = own || !snatch ? 'none' : snatch.satisfied ? 'done' : snatch.hnr ? 'hnr' : live?.seeding ? 'progress' : 'idle';
      return {
        torrentId: t.id, name: t.name, coverImage: t.coverImage, size,
        category: t.category ? { id: t.category.id, name: t.category.name, parent: t.category.parent ? { id: t.category.parent.id, name: t.category.parent.name } : null } : null,
        resolution: t.resolution, language: t.language, status: t.status, seeders: t.seeders, leechers: t.leechers, completedCount: t.completedCount,
        addedAt: t.createdAt, // date d'ajout du torrent sur le site
        startedAt: snatch?.startedAt ?? null, firstDay: f?._min.day ?? null, completedAt: snatch?.completedAt ?? null,
        seedingNow: !!live?.seeding, leechingNow, completed: !!snatch, own,
        progress: leechingNow && size > 0 ? Math.max(0, Math.min(1, 1 - live!.left / size)) : snatch || live?.seeding ? 1 : 0,
        lastAnnounceAt: live?.last ?? null,
        receivedBytes: received, sentBytes: sent,
        ratio: received && received > 0 ? Math.round(((sent ?? 0) / received) * 100) / 100 : null,
        seedSeconds: snatch?.seedSeconds ?? 0, requiredSeconds: required, satisfied: snatch?.satisfied ?? false,
        state, hnr: !!snatch && snatch.hnr && !snatch.satisfied, hnrResolved: !!snatch && snatch.hnr && snatch.satisfied,
      };
    });
    items.sort((a, b) => (b.completedAt ?? b.addedAt).getTime() - (a.completedAt ?? a.addedAt).getTime());
    return {
      totals: { uploadedBytes: Number(user?.uploaded ?? 0), downloadedBytes: Number(user?.downloaded ?? 0) },
      rules: { hnrSeedHours: ECONOMY.hnrSeedHours },
      items,
    };
  }

  /**
   * Page « Mes seeds » : ce que le membre seede en ce moment et ce qu'il a téléchargé, avec le temps de seed cumulé et
   * l'état de l'obligation de partage (terminée, en cours, à relancer, hit & run).
   */
  async mySeeds(userId: string) {
    const fresh = new Date(Date.now() - 45 * 60_000);
    const [peers, snatches] = await Promise.all([
      this.prisma.peer.findMany({ where: { userId, isSeeder: true, lastAnnounceAt: { gt: fresh } }, select: { torrentId: true, uploaded: true } }),
      this.prisma.snatch.findMany({ where: { userId }, orderBy: { completedAt: 'desc' }, take: 400 }),
    ]);
    const lastByTorrent = new Map<string, (typeof snatches)[number]>();
    for (const s of snatches) if (!lastByTorrent.has(s.torrentId)) lastByTorrent.set(s.torrentId, s); // le plus récent par torrent
    const seedingNow = new Set(peers.map((p) => p.torrentId));
    const ids = [...new Set([...lastByTorrent.keys(), ...seedingNow])];
    const [torrents, allPeers] = await Promise.all([
      this.prisma.torrent.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, size: true, coverImage: true, uploaderId: true } }),
      this.prisma.peer.findMany({ where: { userId, torrentId: { in: ids } }, select: { torrentId: true, uploaded: true } }),
    ]);
    const uploadedBy = new Map<string, number>();
    for (const p of allPeers) uploadedBy.set(p.torrentId, (uploadedBy.get(p.torrentId) ?? 0) + Number(p.uploaded));
    const required = ECONOMY.hnrSeedHours * 3600;

    const items = torrents.map((t) => {
      const s = lastByTorrent.get(t.id);
      const size = Number(t.size);
      const now = seedingNow.has(t.id);
      const own = t.uploaderId === userId;
      // done : obligation remplie (ou effacée avec des points) · progress : en cours · idle : ne seede plus, à relancer · hnr · none : aucune obligation
      let state: 'done' | 'progress' | 'idle' | 'hnr' | 'none';
      if (own || !s) state = 'none';
      else if (s.satisfied) state = 'done';
      else if (s.hnr) state = 'hnr';
      else state = now ? 'progress' : 'idle';
      return {
        torrentId: t.id, name: t.name, coverImage: t.coverImage, size,
        seedingNow: now, state, own,
        // Hit & run confirmé mais torrent seedé à nouveau : « en réparation » (disparaît à 72 h ou ratio 1).
        repairing: state === 'hnr' && now,
        cleared: !!s?.hnrClearedAt,
        completedAt: s?.completedAt ?? null,
        lastSeedAt: s?.lastSeedAt ?? null,
        seedSeconds: s?.seedSeconds ?? 0,
        requiredSeconds: required,
        remainingSeconds: s && !s.satisfied ? Math.max(0, required - s.seedSeconds) : 0,
        ratio: size > 0 ? Math.round(((uploadedBy.get(t.id) ?? 0) / size) * 100) / 100 : 0,
        deadline: s && !s.satisfied ? new Date(s.completedAt.getTime() + ECONOMY.hnrGraceHours * 3600_000) : null,
      };
    });
    const rank = { hnr: 0, idle: 1, progress: 2, done: 3, none: 4 } as const;
    items.sort((a, b) => Number(b.seedingNow) - Number(a.seedingNow) || rank[a.state] - rank[b.state] || (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0));
    const count = (st: string) => items.filter((i) => i.state === st).length;
    return {
      rules: { hnrSeedHours: ECONOMY.hnrSeedHours, hnrRatio: ECONOMY.hnrRatio, hnrGraceHours: ECONOMY.hnrGraceHours, bonusPerTorrentHour: ECONOMY.bonusPerTorrentHour },
      counts: { seeding: items.filter((i) => i.seedingNow).length, progress: count('progress') + count('idle') + count('hnr'), done: count('done'), hnr: items.filter((i) => i.state === 'hnr' && !i.repairing).length, repairing: items.filter((i) => i.repairing).length },
      items,
    };
  }

  /** Prix pour effacer un hit & run avec des points : voir ECONOMY.hnrClearBase. */
  private async clearQuote(userId: string, s: { seedSeconds: number }) {
    const recent = await this.prisma.snatch.count({ where: { userId, hnrClearedAt: { gt: new Date(Date.now() - 30 * 86400_000) } } });
    const missingHours = Math.max(0, ECONOMY.hnrSeedHours - s.seedSeconds / 3600);
    const raw = ECONOMY.hnrClearBase + ECONOMY.hnrClearPerHour * missingHours + ECONOMY.hnrClearRepeat * recent;
    return { cost: Math.min(ECONOMY.hnrClearMax, Math.max(5, Math.round(raw / 5) * 5)), recent };
  }

  /** Page « Hit & run » : uniquement les hit & run confirmés (avertissement déjà envoyé), avec le prix pour les effacer. */
  async hitAndRuns(userId: string) {
    const [user, rows] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { bonusPoints: true } }),
      this.prisma.snatch.findMany({ where: { userId, hnr: true, satisfied: false }, orderBy: { completedAt: 'desc' }, take: 100, include: { torrent: { select: { id: true, name: true, size: true, coverImage: true } } } }),
    ]);
    const recent = await this.prisma.snatch.count({ where: { userId, hnrClearedAt: { gt: new Date(Date.now() - 30 * 86400_000) } } });
    const peers = rows.length ? await this.prisma.peer.findMany({ where: { userId, torrentId: { in: rows.map((r) => r.torrentId) } }, select: { torrentId: true, uploaded: true, isSeeder: true, lastAnnounceAt: true } }) : [];
    const required = ECONOMY.hnrSeedHours * 3600;
    const fresh = Date.now() - 45 * 60_000;
    const items = await Promise.all(rows.map(async (s) => {
      const mine = peers.filter((p) => p.torrentId === s.torrentId);
      const size = Number(s.torrent.size);
      const { cost } = await this.clearQuote(userId, s);
      return {
        id: s.id, torrentId: s.torrentId, name: s.torrent.name, coverImage: s.torrent.coverImage, size,
        completedAt: s.completedAt, seedSeconds: s.seedSeconds, requiredSeconds: required,
        remainingSeconds: Math.max(0, required - s.seedSeconds),
        ratio: size > 0 ? Math.round((mine.reduce((n, p) => n + Number(p.uploaded), 0) / size) * 100) / 100 : 0,
        seedingNow: mine.some((p) => p.isSeeder && p.lastAnnounceAt.getTime() > fresh),
        cost,
      };
    }));
    return {
      points: user?.bonusPoints ?? 0,
      rules: { hnrSeedHours: ECONOMY.hnrSeedHours, hnrRatio: ECONOMY.hnrRatio, hnrGraceHours: ECONOMY.hnrGraceHours, hnrLimit: ECONOMY.hnrLimit, clearBase: ECONOMY.hnrClearBase, clearPerHour: ECONOMY.hnrClearPerHour, clearRepeat: ECONOMY.hnrClearRepeat, clearMax: ECONOMY.hnrClearMax, bonusPerTorrentHour: ECONOMY.bonusPerTorrentHour },
      clearedRecently: recent,
      items,
    };
  }

  /** Efface un hit & run en payant : points débités, avertissement automatique retiré, plus rien à régulariser sur ce torrent. */
  async clearHitAndRun(userId: string, snatchId: string) {
    const snatch = await this.prisma.snatch.findFirst({ where: { id: snatchId, userId, hnr: true, satisfied: false }, include: { torrent: { select: { name: true } } } });
    if (!snatch) throw new NotFoundException('Hit & run introuvable (déjà régularisé ?)');
    const { cost } = await this.clearQuote(userId, snatch);
    await this.prisma.$transaction(async (tx) => {
      await setSource(tx, 'echange');
      const debited = await tx.user.updateMany({ where: { id: userId, bonusPoints: { gte: cost } }, data: { bonusPoints: { decrement: cost } } });
      if (debited.count === 0) throw new BadRequestException(`Points bonus insuffisants : il t'en faut ${cost}`);
      await spendDonatedFirst(tx, userId, cost);
      const done = await tx.snatch.updateMany({ where: { id: snatch.id, hnr: true, satisfied: false }, data: { hnr: false, satisfied: true, hnrClearedAt: new Date(), hnrResolvedAt: new Date() } });
      if (done.count === 0) throw new BadRequestException('Ce hit & run a déjà été régularisé'); // annule aussi le débit
      await tx.warning.deleteMany({ where: { userId, issuedBy: 'Système', reason: { startsWith: `Hit & run : « ${snatch.torrent.name} »` } } });
    });
    return { ok: true, cost };
  }

  // ------------------------------------------------------------------ transferts de points entre membres

  /** Envoie des points à un autre membre (par pseudo ou identifiant). Le montant est débité et crédité d'un seul coup. */
  async transfer(fromId: string, target: { userId?: string; username?: string }, amountRaw: unknown, messageRaw?: string) {
    const amount = Math.floor(Number(amountRaw));
    if (!Number.isFinite(amount) || amount < ECONOMY.transferMin) throw new BadRequestException(`Montant minimum : ${ECONOMY.transferMin} points`);
    if (ECONOMY.transferDailyMax <= 0) throw new BadRequestException('Les transferts de points sont désactivés');
    const found = target.userId
      ? await this.prisma.user.findUnique({ where: { id: target.userId }, select: { id: true, parentId: true, username: true, status: true } })
      : await this.prisma.user.findFirst({ where: { username: { equals: (target.username ?? '').trim(), mode: 'insensitive' } }, select: { id: true, parentId: true, username: true, status: true } });
    if (!found) throw new NotFoundException('Membre introuvable');
    // Un profil famille reçoit les points sur son compte principal.
    const toId = found.parentId ?? found.id;
    if (toId === fromId) throw new BadRequestException('Tu ne peux pas t\'envoyer des points à toi-même');
    const recipient = found.parentId ? await this.prisma.user.findUnique({ where: { id: toId }, select: { id: true, username: true, status: true } }) : found;
    if (!recipient || recipient.status !== 'ACTIVE') throw new BadRequestException('Ce membre ne peut pas recevoir de points');
    const sender = await this.prisma.user.findUnique({ where: { id: fromId }, select: { username: true } });
    const message = (messageRaw ?? '').trim().slice(0, 140) || null;

    const sentToday = await this.prisma.pointTransfer.aggregate({ where: { fromId, createdAt: { gt: new Date(Date.now() - 86400_000) } }, _sum: { amount: true } });
    const left = ECONOMY.transferDailyMax - (sentToday._sum.amount ?? 0);
    if (amount > left) throw new BadRequestException(left > 0 ? `Limite journalière : tu ne peux plus envoyer que ${left} points aujourd'hui` : 'Limite atteinte : tu as déjà envoyé le maximum de points ces dernières 24 h');

    await this.prisma.$transaction(async (tx) => {
      // Verrou par expéditeur, puis nouveau contrôle de la limite : sans cela, des envois simultanés passeraient tous le contrôle fait plus haut et dépasseraient le plafond du jour.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'transfer:' + fromId}))`;
      const again = await tx.pointTransfer.aggregate({ where: { fromId, createdAt: { gt: new Date(Date.now() - 86400_000) } }, _sum: { amount: true } });
      if (amount > ECONOMY.transferDailyMax - (again._sum.amount ?? 0)) throw new BadRequestException('Limite journalière atteinte : réessaie plus tard');
      await setSource(tx, 'echange');
      const debited = await tx.user.updateMany({ where: { id: fromId, bonusPoints: { gte: amount } }, data: { bonusPoints: { decrement: amount } } });
      if (debited.count === 0) throw new BadRequestException('Points bonus insuffisants');
      await tx.user.update({ where: { id: toId }, data: { bonusPoints: { increment: amount } } });
      await moveDonated(tx, fromId, toId, amount);
      await tx.pointTransfer.create({ data: { fromId, toId, amount, message } });
    });
    await this.notifications.notify({
      userId: toId, type: 'SYSTEM', category: 'social', title: `${sender?.username ?? 'Un membre'} t'a envoyé ${amount} points bonus`,
      body: message ?? 'Cadeau de points bonus', link: '/bonus',
    });
    return { ok: true, amount, to: recipient.username };
  }

  /** Derniers transferts envoyés et reçus, et ce qu'il reste à envoyer aujourd'hui. */
  async transfers(userId: string) {
    const [rows, sent] = await Promise.all([
      this.prisma.pointTransfer.findMany({ where: { OR: [{ fromId: userId }, { toId: userId }] }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.pointTransfer.aggregate({ where: { fromId: userId, createdAt: { gt: new Date(Date.now() - 86400_000) } }, _sum: { amount: true } }),
    ]);
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.fromId, r.toId]))] } }, select: { id: true, username: true } });
    const name = new Map(people.map((p) => [p.id, p.username]));
    return {
      min: ECONOMY.transferMin, dailyMax: ECONOMY.transferDailyMax, leftToday: Math.max(0, ECONOMY.transferDailyMax - (sent._sum.amount ?? 0)),
      items: rows.map((r) => {
        const out = r.fromId === userId;
        const other = out ? r.toId : r.fromId;
        return { id: r.id, direction: out ? 'out' : 'in', amount: r.amount, message: r.message, createdAt: r.createdAt, other: { id: other, username: name.get(other) ?? '(membre supprimé)' } };
      }),
    };
  }

  // ------------------------------------------------------------------ boutique

  async redeem(userId: string, itemId: string) {
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) throw new BadRequestException('Article inconnu');

    // Débit atomique : ne passe que si le solde couvre le prix (deux clics simultanés ne peuvent pas dépenser deux fois).
    const [, debited] = await this.prisma.$transaction([setSource(this.prisma, 'echange'), this.prisma.user.updateMany({
      where: { id: userId, bonusPoints: { gte: item.cost } },
      data: { bonusPoints: { decrement: item.cost } },
    })]);
    if (debited.count === 0) throw new BadRequestException('Points bonus insuffisants');
    await spendDonatedFirst(this.prisma, userId, item.cost);

    let code: string | undefined;
    try {
      if (item.id === 'upload_5gb') await this.prisma.user.update({ where: { id: userId }, data: { uploaded: { increment: 5_000_000_000n } } });
      else if (item.id === 'upload_20gb') await this.prisma.user.update({ where: { id: userId }, data: { uploaded: { increment: 20_000_000_000n } } });
      else if (item.id === 'freeleech_token') await this.prisma.user.update({ where: { id: userId }, data: { freeleechTokens: { increment: 1 } } });
      else if (item.id === 'invite') {
        code = randomBytes(16).toString('hex');
        await this.prisma.inviteCode.create({ data: { code, createdById: userId, expiresAt: new Date(Date.now() + 7 * 86400_000) } });
      }
    } catch (err) {
      // L'effet a échoué : on rembourse.
      await this.prisma.$transaction([setSource(this.prisma, 'echange'), this.prisma.user.update({ where: { id: userId }, data: { bonusPoints: { increment: item.cost } } })]);
      throw err;
    }
    return { ok: true, item: item.id, inviteCode: code };
  }

  async useToken(userId: string, torrentId: string) {
    const torrent = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { id: true, freeleech: true } });
    if (!torrent) throw new NotFoundException('Torrent introuvable');
    if (torrent.freeleech) throw new BadRequestException('Ce torrent est déjà freeleech pour tout le monde');
    const existing = await this.prisma.personalFreeleech.findUnique({ where: { userId_torrentId: { userId, torrentId } } });
    if (existing && existing.expiresAt > new Date()) throw new BadRequestException('Tu as déjà un jeton actif sur ce torrent');

    const spent = await this.prisma.user.updateMany({ where: { id: userId, freeleechTokens: { gte: 1 } }, data: { freeleechTokens: { decrement: 1 } } });
    if (spent.count === 0) throw new BadRequestException("Tu n'as aucun jeton freeleech (achète-en dans la boutique bonus)");
    const expiresAt = new Date(Date.now() + TOKEN_DURATION_MS);
    await this.prisma.personalFreeleech.upsert({
      where: { userId_torrentId: { userId, torrentId } },
      update: { expiresAt },
      create: { userId, torrentId, expiresAt },
    });
    return { expiresAt };
  }

  async tokenStatus(userId: string, torrentId: string) {
    const row = await this.prisma.personalFreeleech.findUnique({ where: { userId_torrentId: { userId, torrentId } } });
    return { activeUntil: row && row.expiresAt > new Date() ? row.expiresAt : null };
  }

  // ------------------------------------------------------------------ freeleech global (staff)

  /** Lance (ou arrête) un freeleech immédiat : soit pour N heures, soit jusqu'à une date précise. */
  async setGlobalFreeleech(input: { hours?: number | null; until?: string | null }) {
    const stopping = (input.hours === null || input.hours === undefined || input.hours <= 0) && !input.until;
    if (stopping) {
      await this.settings.set('freeleechUntil', null);
      return { freeleechUntil: null };
    }
    const until = input.until ? new Date(input.until) : new Date(Date.now() + Number(input.hours) * 3600_000);
    if (Number.isNaN(until.getTime())) throw new BadRequestException('Date invalide');
    if (until.getTime() <= Date.now()) throw new BadRequestException('La fin doit être dans le futur');
    if (until.getTime() - Date.now() > 31 * 86400_000) throw new BadRequestException('Durée maximale : 31 jours');
    await this.settings.set('freeleechUntil', until.toISOString());
    return { freeleechUntil: until };
  }

  // ------------------------------------------------------------------ événements freeleech programmés

  private parseEventDates(startsAt: string, endsAt: string) {
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new BadRequestException('Dates invalides');
    if (end <= start) throw new BadRequestException('La fin doit être après le début');
    if (end.getTime() - start.getTime() > 31 * 86400_000) throw new BadRequestException("Un événement dure 31 jours au maximum");
    return { start, end };
  }

  listEvents() {
    const from = new Date(Date.now() - 60 * 86400_000);
    return this.prisma.freeleechEvent.findMany({ where: { endsAt: { gt: from } }, orderBy: { startsAt: 'asc' }, take: 300 });
  }

  async createEvent(userId: string, data: { title: string; message?: string; startsAt: string; endsAt: string; announce?: boolean; notifyStart?: boolean }) {
    const title = data.title?.trim();
    if (!title) throw new BadRequestException('Titre requis');
    const { start, end } = this.parseEventDates(data.startsAt, data.endsAt);
    if (end.getTime() <= Date.now()) throw new BadRequestException("Cet événement est déjà terminé");
    const event = await this.prisma.freeleechEvent.create({
      data: { title: title.slice(0, 120), message: data.message?.trim() || null, startsAt: start, endsAt: end, createdById: userId, notifyStart: data.notifyStart !== false },
    });
    this.settings.invalidateFreeleech();

    if (data.announce) {
      const fmt = (d: Date) => d.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Toronto' });
      const content = `[b]Du ${fmt(start)}\nau ${fmt(end)}[/b]\n\n${event.message ?? 'Les téléchargements ne comptent pas dans ton ratio pendant cet événement !'}`;
      await this.prisma.announcement.create({ data: { title: `🎉 ${event.title}`, content, pinned: false, authorId: userId } });
      await this.notifications.notifyAll({ type: 'ANNOUNCEMENT', title: `🎉 ${event.title}`, body: `Freeleech du ${fmt(start)} au ${fmt(end)}`, link: '/news' });
    }
    return event;
  }

  async updateEvent(id: string, data: { title?: string; message?: string | null; startsAt?: string; endsAt?: string; notifyStart?: boolean }) {
    const current = await this.prisma.freeleechEvent.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Événement introuvable');
    const { start, end } = this.parseEventDates(data.startsAt ?? current.startsAt.toISOString(), data.endsAt ?? current.endsAt.toISOString());
    const updated = await this.prisma.freeleechEvent.update({
      where: { id },
      data: {
        title: data.title?.trim() ? data.title.trim().slice(0, 120) : current.title,
        message: data.message !== undefined ? data.message?.trim() || null : current.message,
        startsAt: start, endsAt: end,
        notifyStart: data.notifyStart === undefined ? current.notifyStart : data.notifyStart === true,
      },
    });
    this.settings.invalidateFreeleech();
    return updated;
  }

  async deleteEvent(id: string) {
    const removed = await this.prisma.freeleechEvent.delete({ where: { id } }).catch(() => null);
    if (!removed) throw new NotFoundException('Événement introuvable');
    this.settings.invalidateFreeleech();
    return removed;
  }
}

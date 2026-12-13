import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../common/prisma.service';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RecapService } from '../recap/recap.service';
import { SupportService } from '../support/support.service';
import * as t from '../common/utils/email-templates';
import { advise, monthComment, type MemberFacts } from '../common/utils/member-advice';
import { inactivityStep, INACTIVITY, lossPercent, pointsLost, REACTIVATION_DELAY_MS, EMPTY_CYCLE } from '../common/utils/inactivity';
import { claimMailLink, createMailLink, findMailLink, unsubscribeUrl, validUnsubscribeKey } from '../common/utils/mail-links';
import { fmtDate, fmtDateTime, reachable } from '../common/utils/mail-format';
import { dailyGains, monthKeyOf, monthRange, previousMonth, RECAP_TZ } from '../common/utils/recap';
import { forgetIdentity } from '../common/utils/session-identity';
import { dayKey, setSource } from '../common/utils/ledger';
import { vodAccess } from '../common/utils/vod';
import { ECONOMY } from '../common/utils/economy';
import { normalizeEventConfig } from '../common/utils/event-themes';

const DAY = 86_400_000;
const STAFF = ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'];
/** Un vrai compte principal et actif : ni profil famille, ni robot, ni compte supprimé. */
const REAL = { parentId: null, deletedAt: null, profileType: { not: 'BOT' }, status: 'ACTIVE' as const };
/** Au plus tant de courriels par passage : le serveur d'envoi a ses limites. */
const PER_RUN = 150;
const START_KEY = 'memberMail.startAt';
const EVENT_DEFAULT_KEY = 'memberMail.eventMailDefault';

interface Budget { left: number }
const go = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 1 }) + ' Go';
const ratioText = (v: number) => v.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Au plus un courriel non urgent par semaine. */
const canOptional = (row: { lastOptionalAt: Date | null } | undefined, now: number) => !row?.lastOptionalAt || now - row.lastOptionalAt.getTime() >= 7 * DAY - 3_600_000;

@Injectable()
export class MemberMailService {
  private logger = new Logger('MemberMail');
  private busy = false;

  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private settings: SettingsService,
    private audit: AuditService,
    private notifications: NotificationsService,
    private recap: RecapService,
    private support: SupportService,
  ) {}

  private site() { return this.mail.siteUrl(); }
  private send(to: string, m: t.Mail) { return this.mail.send(to, m.subject, m.text, m.html); }
  private contactUrl(u: { id: string; email: string }) { return createMailLink(this.prisma, { userId: u.id, purpose: 'CONTACT', email: u.email }, this.site()); }
  private save(userId: string, data: Record<string, any>) { return this.prisma.memberMail.upsert({ where: { userId }, create: { userId, ...data }, update: data }); }
  private async rows(ids: string[]) {
    return new Map((await this.prisma.memberMail.findMany({ where: { userId: { in: ids } } })).map((r) => [r.userId, r]));
  }

  /** Le décompte de l'inactivité commence quand les courriels partent pour la première fois : personne n'est désactivé d'un coup. */
  private async startedAt(): Promise<Date> {
    const known = await this.settings.get<string>(START_KEY);
    if (known) return new Date(known);
    const now = new Date();
    await this.settings.set(START_KEY, now.toISOString());
    return now;
  }

  // ------------------------------------------------------------------ passages réguliers

  /** De 9 h à 20 h (Montréal) : personne ne reçoit de courriel la nuit. Sans envoi configuré, rien ne se passe (donc personne n'est désactivé). */
  @Cron('20 9-20 * * *', { timeZone: RECAP_TZ })
  async hourly() {
    if (!this.mail.enabled || this.busy) return;
    this.busy = true;
    const budget: Budget = { left: PER_RUN };
    try {
      const start = await this.startedAt();
      // Dans l'ordre d'importance : s'il n'y a plus de place, les bilans attendent le passage suivant.
      for (const job of [() => this.inactivity(start, budget), () => this.seedReminders(budget), () => this.lowRatio(budget), () => this.eventMails(budget), () => this.welcomes(start, budget), () => this.monthly(budget)]) {
        try { await job(); } catch (e: any) { this.logger.warn(`Courriels : ${e?.message ?? e}`); }
      }
    } finally { this.busy = false; }
  }

  /** Les réactivations dont le délai est écoulé, et le ménage des liens expirés. */
  @Cron('*/10 * * * *')
  async upkeep() {
    const due = await this.prisma.memberMail.findMany({ where: { disabledAt: { not: null }, reactivateAt: { lte: new Date() } }, select: { userId: true }, take: 100 });
    for (const r of due) await this.reactivate(r.userId).catch((e) => this.logger.warn(`Réactivation impossible : ${e?.message ?? e}`));
    await this.prisma.mailLink.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 60 * DAY) } } });
  }

  // ------------------------------------------------------------------ inactivité

  async inactivity(start: Date, budget: Budget, now = new Date()) {
    const cutoff = new Date(now.getTime() - INACTIVITY.first * DAY);
    if (start > cutoff) return;
    const users = await this.prisma.user.findMany({
      where: {
        ...REAL, role: { notIn: STAFF as any }, founderAt: null,
        AND: [
          { OR: [{ hnrExemptUntil: null }, { hnrExemptUntil: { lt: now } }] },
          { OR: [{ donorUntil: null }, { donorUntil: { lt: now } }] },
          { OR: [{ lastVisitAt: { lt: cutoff } }, { lastVisitAt: null, createdAt: { lt: cutoff } }] },
        ],
      },
      select: { id: true, username: true, email: true, lastVisitAt: true, createdAt: true },
      take: 5000,
    });
    if (!users.length) return;
    const ids = users.map((u) => u.id);
    const [rows, peers, snatches] = await Promise.all([
      this.rows(ids),
      this.prisma.peer.findMany({ where: { userId: { in: ids }, isSeeder: true, lastAnnounceAt: { gt: new Date(now.getTime() - 45 * 60_000) } }, select: { userId: true }, distinct: ['userId'] }),
      this.prisma.snatch.findMany({ where: { userId: { in: ids }, lastSeedAt: { gt: new Date(now.getTime() - 7 * DAY) } }, select: { userId: true }, distinct: ['userId'] }),
    ]);
    const seedingNow = new Set(peers.map((p) => p.userId));
    const seededLately = new Set(snatches.map((s) => s.userId));

    for (const u of users) {
      const row = rows.get(u.id);
      if (row?.exemptAt) continue; // protégé par l'équipe : ni courriel, ni désactivation
      const since = new Date(Math.max((u.lastVisitAt ?? u.createdAt).getTime(), start.getTime()));
      if (now.getTime() - since.getTime() < INACTIVITY.first * DAY - 3_600_000 || !reachable(u.email)) continue;

      if (seedingNow.has(u.id) && (!row?.seedSeenAt || now.getTime() - row.seedSeenAt.getTime() > DAY)) await this.save(u.id, { seedSeenAt: now });
      const sharing = seedingNow.has(u.id) || seededLately.has(u.id) || (!!row?.seedSeenAt && now.getTime() - row.seedSeenAt.getTime() < 7 * DAY);
      if (sharing) {
        // Il partage : un merci au lieu des avertissements, et jamais de désactivation.
        if (row?.warn1At) await this.save(u.id, { ...EMPTY_CYCLE });
        if ((!row?.thankedAt || row.thankedAt < since) && budget.left > 0) {
          budget.left--;
          if (await this.send(u.email, t.inactiveSharing({ name: u.username, url: `${this.site()}/` }))) await this.save(u.id, { thankedAt: now });
        }
        continue;
      }

      const r = inactivityStep(now, since, row ?? EMPTY_CYCLE);
      if (!r.step) continue;
      if (r.step === 'disable') { await this.disable(u); continue; }
      if (budget.left <= 0) continue;
      budget.left--;
      const make = { warn1: t.inactiveFirst, warn2: t.inactiveSecond, warn3: t.inactiveLast }[r.step];
      // Un courriel qui n'est pas parti n'est pas noté : sans les trois avertissements, pas de désactivation.
      if (await this.send(u.email, make({ name: u.username, deadline: fmtDate(r.deadline), url: `${this.site()}/login` }))) {
        await this.save(u.id, { ...r.cycle, deadline: r.deadline, [`${r.step}At`]: now });
      }
    }
  }

  private async disable(u: { id: string; username: string; email: string }) {
    const row = await this.prisma.memberMail.findUnique({ where: { userId: u.id } });
    const count = (row?.disableCount ?? 0) + 1;
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: u.id }, data: { status: 'DISABLED', sessionsValidAfter: new Date() } }),
      this.prisma.memberMail.update({ where: { userId: u.id }, data: { disabledAt: new Date(), disableCount: count, reactivateAt: null, requestText: null, requestAt: null, refusedAt: null, ...EMPTY_CYCLE } }),
    ]);
    forgetIdentity(u.id);
    await this.audit.log(u.id, 'INACTIVITY_DISABLED', { count });
    const step = Math.min(count, 3) as 1 | 2 | 3;
    await this.send(u.email, t.deactivated({ name: u.username, url: `${this.site()}/login`, contactUrl: await this.contactUrl(u), step }));
  }

  /** Rend le compte actif, retire la part de points prévue et prévient le membre. */
  async reactivate(userId: string, percent?: number): Promise<boolean> {
    const row = await this.prisma.memberMail.findUnique({ where: { userId } });
    if (!row?.disabledAt) return false;
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { status: true, username: true, email: true, bonusPoints: true, donatedPoints: true, deletedAt: true } });
    // Pris une seule fois, même si deux demandes arrivent ensemble.
    const claimed = await this.prisma.memberMail.updateMany({
      where: { userId, disabledAt: { not: null } },
      data: { disabledAt: null, reactivateAt: null, requestText: null, requestAt: null, refusedAt: null, thankedAt: null, ...EMPTY_CYCLE },
    });
    if (!claimed.count || !u || u.deletedAt || u.status !== 'DISABLED') return false;
    const lost = pointsLost(u.bonusPoints, u.donatedPoints, percent ?? lossPercent(row.disableCount));
    await this.prisma.$transaction([
      setSource(this.prisma, 'autre'),
      this.prisma.user.update({ where: { id: userId }, data: { status: 'ACTIVE', lastSeenAt: new Date(), lastVisitAt: new Date(), ...(lost ? { bonusPoints: { decrement: lost } } : {}) } }),
    ]);
    forgetIdentity(userId);
    await this.audit.log(userId, 'INACTIVITY_REACTIVATED', { lost });
    await this.send(u.email, t.reactivated({ name: u.username, url: `${this.site()}/login`, lost }));
    return true;
  }

  // ------------------------------------------------------------------ partage et ratio

  /** Un rappel tant qu'il est encore temps : au plus un par jour, tous les titres regroupés. */
  async seedReminders(budget: Budget, now = new Date()) {
    const grace = ECONOMY.hnrGraceHours * 3_600_000;
    const snatches = await this.prisma.snatch.findMany({
      where: {
        satisfied: false, hnr: false,
        completedAt: { gt: new Date(now.getTime() - grace), lt: new Date(now.getTime() - grace / 4) },
        OR: [{ lastSeedAt: null }, { lastSeedAt: { lt: new Date(now.getTime() - 3_600_000) } }],
      },
      select: { userId: true, torrentId: true },
      take: 3000,
    });
    if (!snatches.length) return;
    const ids = [...new Set(snatches.map((s) => s.userId))];
    const [rows, peers, users, torrents] = await Promise.all([
      this.rows(ids),
      this.prisma.peer.findMany({ where: { userId: { in: ids }, isSeeder: true, lastAnnounceAt: { gt: new Date(now.getTime() - 45 * 60_000) } }, select: { userId: true, torrentId: true } }),
      this.prisma.user.findMany({ where: { id: { in: ids }, ...REAL, role: { notIn: STAFF as any }, OR: [{ hnrExemptUntil: null }, { hnrExemptUntil: { lt: now } }] }, select: { id: true, username: true, email: true } }),
      this.prisma.torrent.findMany({ where: { id: { in: [...new Set(snatches.map((s) => s.torrentId))] } }, select: { id: true, name: true, uploaderId: true } }),
    ]);
    const active = new Set(peers.map((p) => `${p.userId}:${p.torrentId}`));
    const byId = new Map(torrents.map((x) => [x.id, x]));
    for (const u of users) {
      const row = rows.get(u.id);
      if (budget.left <= 0 || !reachable(u.email) || (row?.hnrMailAt && now.getTime() - row.hnrMailAt.getTime() < DAY)) continue;
      const titles = snatches.filter((s) => s.userId === u.id && !active.has(`${u.id}:${s.torrentId}`))
        .map((s) => byId.get(s.torrentId)).filter((x) => x && x.uploaderId !== u.id).map((x) => x!.name);
      if (!titles.length) continue;
      budget.left--;
      if (await this.send(u.email, t.seedReminder({ name: u.username, titles, hours: ECONOMY.hnrSeedHours, url: `${this.site()}/hit-and-run` }))) await this.save(u.id, { hnrMailAt: now });
    }
  }

  /** Une seule fois quand le ratio s'approche du minimum ; on repart quand il est bien remonté. */
  async lowRatio(budget: Budget) {
    const users = await this.prisma.user.findMany({
      where: { ...REAL, role: { notIn: STAFF as any }, downloaded: { gt: BigInt(Math.round(ECONOMY.ratioGraceGb * 1e9)) } },
      select: { id: true, username: true, email: true, uploaded: true, downloaded: true, minRatio: true },
    });
    if (!users.length) return;
    const rows = await this.rows(users.map((u) => u.id));
    for (const u of users) {
      if (!(u.minRatio > 0)) continue;
      const ratio = Number(u.uploaded) / Number(u.downloaded);
      const warned = !!rows.get(u.id)?.ratioWarned;
      if (warned) { if (ratio >= u.minRatio * 1.35) await this.save(u.id, { ratioWarned: false }); continue; }
      if (ratio >= u.minRatio * 1.25 || budget.left <= 0 || !reachable(u.email)) continue;
      budget.left--;
      if (await this.send(u.email, t.lowRatio({ name: u.username, ratio: ratioText(ratio), min: ratioText(u.minRatio), url: `${this.site()}/profile` }))) await this.save(u.id, { ratioWarned: true });
    }
  }

  // ------------------------------------------------------------------ facultatifs

  /** Ce qu'on sait du membre, pour choisir les idées. `since` borne les comptes de la période. */
  private async facts(userId: string, since: Date, part: Pick<MemberFacts, 'period' | 'upload' | 'download' | 'seedDays' | 'days' | 'completed' | 'uploadsApproved' | 'messages' | 'watched' | 'badges'>): Promise<MemberFacts> {
    const [u, peers, toComplete, hnr, warnings, tv] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { uploaded: true, downloaded: true, bonusPoints: true, twoFactorEnabled: true, avatarUrl: true, role: true, founderAt: true, donorUntil: true } }),
      this.prisma.peer.findMany({ where: { userId, isSeeder: true, lastAnnounceAt: { gt: new Date(Date.now() - 45 * 60_000) } }, select: { torrentId: true }, distinct: ['torrentId'] }),
      this.prisma.snatch.count({ where: { userId, satisfied: false, hnr: false } }),
      this.prisma.snatch.count({ where: { userId, hnr: true, satisfied: false, hnrClearedAt: null } }),
      this.prisma.warning.count({ where: { userId, createdAt: { gte: since } } }),
      this.prisma.playerUse.findFirst({ where: { userId, platform: 'ANDROID' }, select: { id: true } }),
    ]);
    const down = Number(u.downloaded);
    return {
      ...part,
      ratio: down > 0 ? Number(u.uploaded) / down : null,
      seedingNow: peers.length, toComplete, hnr, warnings,
      points: Math.floor(u.bonusPoints),
      twoFactor: u.twoFactorEnabled, avatar: !!u.avatarUrl,
      tvAccess: !!vodAccess(u), tvUsed: !!tv,
    };
  }

  // ------------------------------------------------------------------ freeleechs et événements

  async onModuleInit() {
    await this.enableEventMails().catch((e) => this.logger.warn(`Courriel des événements : ${e?.message ?? e}`));
  }

  /** Une seule fois : les événements ajoutés avant que la case soit cochée par défaut le sont aussi. Ensuite, le choix de l'équipe est respecté. */
  async enableEventMails(now = new Date()) {
    if (await this.settings.get<string>(EVENT_DEFAULT_KEY)) return;
    await this.prisma.freeleechEvent.updateMany({ where: { endsAt: { gt: now } }, data: { sendMail: true } });
    await this.settings.set(EVENT_DEFAULT_KEY, now.toISOString());
  }

  /** Trois jours avant un freeleech programmé (case cochée) : une annonce par membre, jamais deux en une semaine. */
  async eventMails(budget: Budget, now = new Date()) {
    const events = await this.prisma.freeleechEvent.findMany({ where: { sendMail: true, startsAt: { gt: now, lte: new Date(now.getTime() + 3 * DAY) } }, orderBy: { startsAt: 'asc' }, take: 5 });
    if (!events.length) return;
    const tv = normalizeEventConfig(await this.settings.get('eventThemes')).freeleechVod;
    const users = await this.prisma.user.findMany({ where: REAL, select: { id: true, username: true, email: true }, take: 20000 });
    for (const ev of events) {
      const rows = await this.rows(users.map((u) => u.id));
      for (const u of users) {
        if (budget.left <= 0) return;
        const row = rows.get(u.id);
        if (row?.events === false || row?.eventMailId === ev.id || (row?.eventMailAt && now.getTime() - row.eventMailAt.getTime() < 7 * DAY) || !reachable(u.email)) continue;
        budget.left--;
        const m = t.eventSoon({ name: u.username, event: ev.title, start: fmtDateTime(ev.startsAt), end: fmtDateTime(ev.endsAt), tv, url: `${this.site()}/`, tvUrl: `${this.site()}/wiki/guide-installer-sdtv`, unsubscribeUrl: unsubscribeUrl(this.site(), u.id) });
        if (await this.send(u.email, m)) await this.save(u.id, { eventMailId: ev.id, eventMailAt: now, lastOptionalAt: now });
      }
    }
  }

  /** Le jour même : une notification sur le site (pas de second courriel), même sans envoi de courriels configuré. */
  @Cron('*/10 * * * *')
  async eventStarts(now = new Date()) {
    const due = await this.prisma.freeleechEvent.findMany({ where: { sendMail: true, startNotifiedAt: null, startsAt: { lte: now, gt: new Date(now.getTime() - DAY) }, endsAt: { gt: now } }, take: 20 });
    for (const ev of due) {
      // marqué d'abord : un autre passage ne la renverra pas
      const claimed = await this.prisma.freeleechEvent.updateMany({ where: { id: ev.id, startNotifiedAt: null }, data: { startNotifiedAt: now } });
      // lancé sur-le-champ : son ouverture a déjà été annoncée, pas de deuxième avis
      const planned = ev.startsAt.getTime() - ev.createdAt.getTime() > 3_600_000;
      if (claimed.count && planned) await this.notifications.notifyAll({ type: 'ANNOUNCEMENT', title: `🎉 ${ev.title} : c\'est parti`, body: `Freeleech jusqu\'au ${fmtDateTime(ev.endsAt)}`, link: '/news' });
    }
  }

  /** Jour 1 puis après la première semaine : seulement les comptes créés depuis que les courriels sont en marche. */
  async welcomes(start: Date, budget: Budget, now = new Date()) {
    const floor = new Date(start.getTime() - DAY);
    const between = (from: number, to: number) => this.prisma.user.findMany({
      where: { ...REAL, role: { notIn: STAFF as any }, createdAt: { gt: new Date(Math.max(floor.getTime(), now.getTime() - from * DAY)), lt: new Date(now.getTime() - to * DAY) } },
      select: { id: true, username: true, email: true, createdAt: true, uploaded: true, downloaded: true },
      take: 1000,
    });

    const first = await between(3, 1);
    let rows = await this.rows(first.map((u) => u.id));
    for (const u of first) {
      const row = rows.get(u.id);
      if (budget.left <= 0 || row?.welcome1At || row?.tips === false || !canOptional(row, now.getTime()) || !reachable(u.email)) continue;
      budget.left--;
      if (await this.send(u.email, t.welcomeDay1({ name: u.username, url: `${this.site()}/wiki`, unsubscribeUrl: unsubscribeUrl(this.site(), u.id) }))) await this.save(u.id, { welcome1At: now, lastOptionalAt: now });
    }

    const week = await between(16, 7);
    rows = await this.rows(week.map((u) => u.id));
    for (const u of week) {
      const row = rows.get(u.id);
      if (budget.left <= 0 || row?.welcome7At || row?.tips === false || !canOptional(row, now.getTime()) || !reachable(u.email)) continue;
      const [snaps, completed, uploadsApproved, comments, posts, watched, badges] = await Promise.all([
        this.prisma.ratioSnapshot.findMany({ where: { userId: u.id, takenAt: { gte: u.createdAt } }, orderBy: { takenAt: 'asc' }, select: { takenAt: true, uploaded: true, downloaded: true } }),
        this.prisma.snatch.count({ where: { userId: u.id } }),
        this.prisma.torrent.count({ where: { uploaderId: u.id, approvedAt: { not: null } } }),
        this.prisma.torrentComment.count({ where: { authorId: u.id } }),
        this.prisma.forumPost.count({ where: { authorId: u.id } }),
        this.prisma.playbackPosition.count({ where: { userId: u.id } }),
        this.prisma.userBadge.count({ where: { userId: u.id } }),
      ]);
      const range = { key: 'semaine', start: u.createdAt, end: now, days: 7, label: '', year: 0, month: 0, dayKeys: Array.from({ length: 8 }, (_, i) => dayKey(new Date(u.createdAt.getTime() + i * DAY), RECAP_TZ)) };
      const gains = dailyGains(snaps.map((s) => ({ takenAt: s.takenAt, uploaded: Number(s.uploaded), downloaded: Number(s.downloaded) })), { takenAt: u.createdAt, uploaded: 0, downloaded: 0 }, range);
      const facts = await this.facts(u.id, u.createdAt, {
        period: 'cette semaine', upload: Number(u.uploaded), download: Number(u.downloaded),
        seedDays: Math.min(7, gains.filter((d) => d.up > 0).length), days: 7,
        completed, uploadsApproved, messages: comments + posts, watched, badges,
      });
      budget.left--;
      if (await this.send(u.email, t.welcomeDay7({ name: u.username, ...advise(facts), url: `${this.site()}/`, unsubscribeUrl: unsubscribeUrl(this.site(), u.id) }))) await this.save(u.id, { welcome7At: now, lastOptionalAt: now });
    }
  }

  /** Dans les dix premiers jours du mois : le bilan du mois écoulé, aux membres venus pendant ce mois. */
  async monthly(budget: Budget, now = new Date()) {
    if (Number(new Intl.DateTimeFormat('en-CA', { timeZone: RECAP_TZ, day: 'numeric' }).format(now)) > 10) return;
    const key = previousMonth(monthKeyOf(now));
    const range = monthRange(key)!;
    const users = await this.prisma.user.findMany({
      where: { ...REAL, role: { notIn: STAFF as any }, createdAt: { lt: new Date(range.end.getTime() - 7 * DAY) }, lastVisitAt: { gte: range.start } },
      select: { id: true, username: true, email: true },
    });
    const rows = await this.rows(users.map((u) => u.id));
    const turn = range.month;
    for (const u of users) {
      if (budget.left <= 0) return;
      const row = rows.get(u.id);
      if (row?.report === false || row?.reportMonth === key || !canOptional(row, now.getTime()) || !reachable(u.email)) continue;
      const r = await this.recap.monthly(u.id, key);
      const facts = await this.facts(u.id, range.start, {
        period: 'ce mois-ci', upload: r.sharing.uploaded, download: r.sharing.downloaded, seedDays: r.sharing.activeDays, days: r.month.days,
        completed: r.activity.completed, uploadsApproved: r.activity.uploadsApproved, messages: r.activity.comments + r.activity.forumPosts,
        watched: r.watching.totalSeconds > 0 ? 1 : 0, badges: r.badges.length,
      });
      const stats = [
        { label: 'Partagé', value: go(r.sharing.uploaded / 1e9) },
        { label: 'Téléchargé', value: go(r.sharing.downloaded / 1e9) },
        { label: 'Ratio', value: facts.ratio === null ? '∞' : ratioText(facts.ratio) },
        { label: 'Points gagnés', value: r.points.earned.toLocaleString('fr-CA') },
      ];
      budget.left--;
      const m = t.monthlyReport({ name: u.username, month: range.label, stats, comment: monthComment(facts), ...advise(facts, turn), url: `${this.site()}/recap?mois=${key}`, unsubscribeUrl: unsubscribeUrl(this.site(), u.id) });
      if (await this.send(u.email, m)) await this.save(u.id, { reportMonth: key, lastOptionalAt: now });
    }
  }

  // ------------------------------------------------------------------ liens des courriels (sans connexion)

  private invalid() { return new NotFoundException('Lien invalide ou expiré'); }

  private async linkMember(token: unknown, purpose?: 'CONTACT' | 'REACTIVATE') {
    const link = await findMailLink(this.prisma, token, purpose);
    if (!link) throw this.invalid();
    const user = await this.prisma.user.findUnique({ where: { id: link.userId }, select: { id: true, username: true, email: true, deletedAt: true } });
    if (!user || user.deletedAt) throw this.invalid();
    return { link, user };
  }

  private async reactivationRow(userId: string) {
    const row = await this.prisma.memberMail.findUnique({ where: { userId } });
    if (!row?.disabledAt || row.reactivateAt || row.requestAt || row.disableCount > 2) throw this.invalid();
    return row;
  }

  /** Ce que la page doit montrer pour ce lien (sans le consommer). */
  async checkLink(token: unknown) {
    const { link, user } = await this.linkMember(token);
    if (link.purpose === 'CONTACT') return { kind: 'contact' as const, name: user.username, reply: !!link.ticketId };
    const row = await this.reactivationRow(user.id);
    return { kind: 'reactivate' as const, name: user.username, step: row.disableCount === 1 ? ('confirm' as const) : ('request' as const) };
  }

  async contact(token: unknown, subject: unknown, message: unknown) {
    const { link, user } = await this.linkMember(token, 'CONTACT');
    const content = String(message ?? '').trim();
    const title = String(subject ?? '').trim().slice(0, 140);
    if (content.length < 10 || content.length > 4000) throw new BadRequestException('Écris un message de 10 à 4 000 caractères');
    if (!link.ticketId && title.length < 4) throw new BadRequestException('Donne un titre à ton message (4 caractères minimum)');
    if (!(await claimMailLink(this.prisma, link.hash))) throw this.invalid();
    const ticketId = await this.support.fromMailLink(user.id, { subject: title, content, ticketId: link.ticketId, email: link.email });
    await this.prisma.mailLink.update({ where: { hash: link.hash }, data: { ticketId } });
    return { sent: true };
  }

  async confirmReactivation(token: unknown) {
    const { link, user } = await this.linkMember(token, 'REACTIVATE');
    const row = await this.reactivationRow(user.id);
    if (row.disableCount !== 1 || !(await claimMailLink(this.prisma, link.hash))) throw this.invalid();
    const at = new Date(Date.now() + REACTIVATION_DELAY_MS);
    await this.save(user.id, { reactivateAt: at });
    await this.send(user.email, t.reactivationScheduled({ name: user.username, when: fmtDateTime(at) }));
    return { when: at };
  }

  async requestReactivation(token: unknown, message: unknown) {
    const { link, user } = await this.linkMember(token, 'REACTIVATE');
    const row = await this.reactivationRow(user.id);
    const text = String(message ?? '').trim();
    if (text.length < 30 || text.length > 4000) throw new BadRequestException('Explique ta situation (de 30 à 4 000 caractères)');
    if (row.disableCount !== 2 || !(await claimMailLink(this.prisma, link.hash))) throw this.invalid();
    await this.save(user.id, { requestText: text, requestAt: new Date() });
    await this.send(user.email, t.reactivationReceived({ name: user.username }));
    const admins = await this.prisma.user.findMany({ where: { role: { in: ['ADMIN', 'OWNER'] }, status: 'ACTIVE', parentId: null }, select: { id: true } });
    for (const a of admins) await this.notifications.notify({ userId: a.id, type: 'SYSTEM', title: '🔁 Demande de réactivation', body: `${user.username} demande la réactivation de son compte.`, link: '/admin?tab=Inactivit%C3%A9' }).catch(() => undefined);
    return { sent: true };
  }

  async unsubscribe(userId: unknown, key: unknown) {
    const id = String(userId ?? '');
    if (!validUnsubscribeKey(id, String(key ?? '')) || !(await this.prisma.user.findUnique({ where: { id }, select: { id: true } }))) throw this.invalid();
    await this.save(id, { tips: false, report: false, events: false });
    return { done: true };
  }

  // ------------------------------------------------------------------ préférences du membre

  async preferences(userId: string) {
    const row = await this.prisma.memberMail.findUnique({ where: { userId }, select: { tips: true, report: true, events: true } });
    return { tips: row?.tips ?? true, report: row?.report ?? true, events: row?.events ?? true, sending: this.mail.enabled };
  }

  async setPreferences(userId: string, body: { tips?: unknown; report?: unknown; events?: unknown }) {
    const data: Record<string, boolean> = {};
    if (typeof body?.tips === 'boolean') data.tips = body.tips;
    if (typeof body?.report === 'boolean') data.report = body.report;
    if (typeof body?.events === 'boolean') data.events = body.events;
    await this.save(userId, data);
    return this.preferences(userId);
  }

  // ------------------------------------------------------------------ équipe

  async overview() {
    const [rows, coming, shielded] = await Promise.all([
      this.prisma.memberMail.findMany({ where: { disabledAt: { not: null } }, orderBy: [{ requestAt: 'desc' }, { disabledAt: 'desc' }], take: 500 }),
      // les comptes avertis, la désactivation la plus proche d'abord : l'équipe les voit venir
      this.prisma.memberMail.findMany({ where: { disabledAt: null, warn1At: { not: null }, exemptAt: null }, orderBy: { deadline: 'asc' }, take: 200 }),
      this.prisma.memberMail.findMany({ where: { exemptAt: { not: null } }, orderBy: { exemptAt: 'desc' }, take: 500 }),
    ]);
    const others = new Map((await this.prisma.user.findMany({ where: { id: { in: [...coming, ...shielded].map((r) => r.userId) }, deletedAt: null }, select: { id: true, username: true, status: true, lastVisitAt: true } })).map((u) => [u.id, u]));
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) }, deletedAt: null, status: 'DISABLED' }, select: { id: true, username: true, bonusPoints: true } })).map((u) => [u.id, u]));
    return {
      sending: this.mail.enabled,
      warned: coming.length,
      upcoming: coming.filter((r) => others.get(r.userId)?.status === 'ACTIVE').map((r) => ({
        userId: r.userId, username: others.get(r.userId)!.username, lastVisitAt: others.get(r.userId)!.lastVisitAt, deadline: r.deadline, warnings: [r.warn1At, r.warn2At, r.warn3At].filter(Boolean).length,
      })),
      protected: shielded.filter((r) => others.has(r.userId)).map((r) => ({ userId: r.userId, username: others.get(r.userId)!.username, by: r.exemptBy, note: r.exemptNote, at: r.exemptAt })),
      accounts: rows.filter((r) => users.has(r.userId)).map((r) => ({
        userId: r.userId, username: users.get(r.userId)!.username, points: Math.floor(users.get(r.userId)!.bonusPoints),
        disabledAt: r.disabledAt, times: r.disableCount, reactivateAt: r.reactivateAt, request: r.requestText, requestAt: r.requestAt, refusedAt: r.refusedAt,
      })),
    };
  }

  async approve(userId: string) {
    const row = await this.prisma.memberMail.findUnique({ where: { userId } });
    if (!row?.requestAt) throw new BadRequestException('Aucune demande en attente pour ce compte');
    if (!(await this.reactivate(userId, 50))) throw new BadRequestException('Ce compte n’est plus désactivé');
    return { done: true };
  }

  async refuse(userId: string, reason: unknown) {
    const row = await this.prisma.memberMail.findUnique({ where: { userId } });
    if (!row?.requestAt) throw new BadRequestException('Aucune demande en attente pour ce compte');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, email: true } });
    await this.save(userId, { requestText: null, requestAt: null, refusedAt: new Date() });
    if (user) await this.send(user.email, t.reactivationRefused({ name: user.username, reason: String(reason ?? '').trim().slice(0, 500) || null, contactUrl: await this.contactUrl(user) }));
    return { done: true };
  }

  /** Protège un compte contre la désactivation pour inactivité. S'il l'est déjà, il est réactivé aussitôt, sans retrait de points. */
  async protect(by: string, username: unknown, note: unknown) {
    const name = String(username ?? '').trim();
    const found = name ? await this.prisma.user.findFirst({ where: { username: { equals: name, mode: 'insensitive' }, deletedAt: null }, select: { id: true, parentId: true } }) : null;
    if (!found) throw new BadRequestException('Aucun compte avec ce pseudo');
    const userId = found.parentId ?? found.id;
    const data = { exemptAt: new Date(), exemptBy: by.slice(0, 60), exemptNote: String(note ?? '').trim().slice(0, 200) || null };
    await this.save(userId, data);
    const reactivated = await this.reactivate(userId, 0);
    if (!reactivated) await this.save(userId, { ...EMPTY_CYCLE });
    await this.audit.log(userId, 'INACTIVITY_PROTECTED', { by, note: data.exemptNote });
    return { done: true, reactivated };
  }

  /** Retire la protection : le compte reprend la règle ordinaire, avec ses trois avertissements avant toute désactivation. */
  async unprotect(by: string, userId: string) {
    await this.save(userId, { exemptAt: null, exemptBy: null, exemptNote: null, ...EMPTY_CYCLE });
    await this.audit.log(userId, 'INACTIVITY_UNPROTECTED', { by });
    return { done: true };
  }

  /** Réactivation directe par un administrateur ; `keepPoints` : sans retrait de points. */
  async reactivateByStaff(userId: string, keepPoints: boolean) {
    if (!(await this.reactivate(userId, keepPoints ? 0 : undefined))) throw new BadRequestException('Ce compte n’est pas désactivé pour inactivité');
    return { done: true };
  }
}

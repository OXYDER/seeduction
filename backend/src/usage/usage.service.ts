import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../common/prisma.service';
import { scrubTerm } from './usage-scrub';

/** Les compteurs restent en mémoire et sont écrits en un seul lot : le NAS n'aime pas les écritures à chaque requête. */
const FLUSH_MS = 5 * 60_000;
/** Au-delà, les nouvelles clés attendent le prochain lot (protège la mémoire contre des envois en boucle). */
const MAX_WAITING = 3000;
const RETENTION_DAYS = 365;
const MAX_EVENTS = 40;

/** Ce que le site peut envoyer, et la forme de la clé attendue. Tout le reste est ignoré. */
const FROM_SITE: Record<string, (key: string) => string | null> = {
  page: (k) => (/^\/[a-z0-9\-/:]{0,60}$/i.test(k) ? k : null),
  device: (k) => (['téléphone', 'tablette', 'ordinateur'].includes(k) ? k : null),
  pref: (k) => (/^[a-zé]{2,20}:[a-z0-9-]{1,30}$/i.test(k) ? k : null),
  'torrent-search': (k) => scrubTerm(k),
  'torrent-miss': (k) => scrubTerm(k),
  'help-search': (k) => scrubTerm(k),
  'help-miss': (k) => scrubTerm(k),
  helpful: (k) => (/^[a-z0-9-]{1,80}$/.test(k) ? k : null),
  unhelpful: (k) => (/^[a-z0-9-]{1,80}$/.test(k) ? k : null),
};

interface Waiting { day: Date; kind: string; key: string; count: number; ms: number }

/**
 * Statistiques d'utilisation pour Admin > Tendances : des totaux par jour, sans membre, sans adresse IP, sans heure précise.
 * Ce qui est propre à un membre reste dans son journal d'activité, à part.
 */
@Injectable()
export class UsageService implements OnModuleDestroy {
  private readonly logger = new Logger(UsageService.name);
  private waiting = new Map<string, Waiting>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private prisma: PrismaService) {}

  onModuleDestroy() { return this.flush(); }

  note(kind: string, key: string, count = 1, ms = 0) {
    const day = new Date(new Date().toISOString().slice(0, 10));
    const k = `${day.getTime()}|${kind}|${key.slice(0, 160)}`;
    const known = this.waiting.get(k);
    if (known) { known.count += count; known.ms += ms; }
    else if (this.waiting.size < MAX_WAITING) this.waiting.set(k, { day, kind, key: key.slice(0, 160), count, ms });
    if (!this.timer) { this.timer = setTimeout(() => void this.flush(), FLUSH_MS); this.timer.unref?.(); }
  }

  /** Événements envoyés par le site : seuls les genres prévus sont comptés, et les textes sont nettoyés. */
  record(events: unknown) {
    if (!Array.isArray(events)) return;
    for (const e of events.slice(0, MAX_EVENTS)) {
      const kind = String(e?.kind ?? '');
      if (!Object.prototype.hasOwnProperty.call(FROM_SITE, kind)) continue;
      const key = FROM_SITE[kind](String(e?.key ?? ''));
      if (key === null) continue;
      this.note(kind, key, Math.min(20, Math.max(1, Math.floor(Number(e?.count) || 1))));
    }
  }

  /** Une question que l'assistant n'a pas réglée (posée dans le canal public « Support »), sans le nom de qui l'a posée. */
  question(text: unknown) {
    const key = scrubTerm(text, 160);
    if (key && key.length >= 8) this.note('question', key);
  }

  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const rows = [...this.waiting.values()];
    this.waiting.clear();
    if (!rows.length) return;
    try {
      for (let i = 0; i < rows.length; i += 200) {
        await this.prisma.$transaction(rows.slice(i, i + 200).map((r) => this.prisma.usageStat.upsert({
          where: { day_kind_key: { day: r.day, kind: r.kind, key: r.key } },
          create: r,
          update: { count: { increment: r.count }, ms: { increment: r.ms } },
        })));
      }
    } catch (err: any) {
      this.logger.warn(`Statistiques : ${rows.length} compteur(s) non écrit(s) (${err?.message ?? err})`);
    }
  }

  @Cron('40 4 * * *')
  async purge() {
    await this.prisma.usageStat.deleteMany({ where: { day: { lt: new Date(Date.now() - RETENTION_DAYS * 86_400_000) } } });
  }

  async report(days: number) {
    await this.flush();
    const span = Math.min(RETENTION_DAYS, Math.max(1, Math.floor(days) || 30));
    const since = new Date(new Date(Date.now() - (span - 1) * 86_400_000).toISOString().slice(0, 10));
    const [groups, support] = await Promise.all([
      this.prisma.usageStat.groupBy({ by: ['kind', 'key'], where: { day: { gte: since } }, _sum: { count: true, ms: true } }),
      this.prisma.supportChatEvent.groupBy({ by: ['kind'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    ]);
    const rows = groups.map((g) => ({ kind: g.kind, key: g.key, count: g._sum.count ?? 0, ms: g._sum.ms ?? 0 }));
    const of = (kind: string) => rows.filter((r) => r.kind === kind).sort((a, b) => b.count - a.count);
    const top = (kind: string, n = 200) => of(kind).slice(0, n).map((r) => ({ key: r.key, count: r.count }));
    const total = (kind: string) => of(kind).reduce((sum, r) => sum + r.count, 0);

    const helpful = new Map(of('helpful').map((r) => [r.key, r.count]));
    const unhelpful = new Map(of('unhelpful').map((r) => [r.key, r.count]));
    const views = new Map(of('article').map((r) => [r.key, r.count]));
    const slugs = [...new Set([...views.keys(), ...helpful.keys(), ...unhelpful.keys()])];
    const titles = slugs.length ? await this.prisma.wikiArticle.findMany({ where: { slug: { in: slugs } }, select: { slug: true, title: true } }) : [];
    const titleOf = new Map(titles.map((a) => [a.slug, a.title]));

    return {
      days: span,
      since: since.toISOString().slice(0, 10),
      totals: { torrentSearches: total('torrent-search'), torrentMisses: total('torrent-miss'), helpSearches: total('help-search'), helpMisses: total('help-miss') },
      torrentSearches: top('torrent-search'),
      torrentMisses: top('torrent-miss'),
      helpSearches: top('help-search'),
      helpMisses: top('help-miss'),
      articles: slugs.map((slug) => ({ slug, title: titleOf.get(slug) ?? slug, views: views.get(slug) ?? 0, helpful: helpful.get(slug) ?? 0, unhelpful: unhelpful.get(slug) ?? 0 }))
        .sort((a, b) => b.views - a.views),
      questions: top('question'),
      support: Object.fromEntries(support.map((s) => [s.kind, s._count._all])) as Record<string, number>,
      pages: top('page'),
      devices: top('device'),
      prefs: top('pref'),
      slow: of('slow').slice(0, 50).map((r) => ({ key: r.key, count: r.count, avgMs: r.count ? Math.round(r.ms / r.count) : 0 })),
    };
  }
}

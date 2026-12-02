import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../common/prisma.service';
import { takeCrashes } from '../common/crash-file';
import { ErrorCategory, ErrorEntry, errorSink, recordError } from '../common/utils/error-sink';

export const ERROR_CATEGORIES: ErrorCategory[] = ['api', 'sql', 'serveur', 'tache', 'site'];
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export interface ErrorQuery { category?: string; level?: string; q?: string; hours?: number; resolved?: 'no' | 'yes' | 'all'; limit?: number }

/**
 * Admin > Erreurs : écrit dans la base ce que le collecteur a regroupé (toutes les 10 s), et le relit pour l'administration.
 * Si la base est injoignable ou saturée (c'est justement quand on veut voir les erreurs), la page se rabat sur la mémoire du serveur.
 */
@Injectable()
export class ErrorLogService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private flushing: Promise<boolean> | null = null;
  private lastWarnAt = 0;
  private hits = new Map<string, number[]>();

  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    for (const c of takeCrashes()) {
      recordError({ category: 'serveur', context: 'arrêt brutal', message: `Arrêt brutal du serveur (${c.origin}) le ${new Date(c.at).toLocaleString('fr-CA')} : ${c.message}`, stack: c.stack });
    }
    this.timer = setInterval(() => void this.flush(), 10_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await Promise.race([this.flush(), new Promise((r) => setTimeout(r, 2000))]);
  }

  /** Écrit les erreurs en attente. Une seule écriture à la fois ; en cas d'échec, tout est remis en file pour la fois suivante. */
  flush(): Promise<boolean> {
    if (this.flushing) return this.flushing;
    this.flushing = this.doFlush().finally(() => { this.flushing = null; });
    return this.flushing;
  }

  private async doFlush(): Promise<boolean> {
    const items = errorSink.take();
    for (let i = 0; i < items.length; i++) {
      const { entry: e, delta } = items[i];
      try {
        await this.prisma.errorLog.upsert({
          where: { fingerprint: e.fingerprint },
          create: { fingerprint: e.fingerprint, category: e.category, level: e.level, message: e.message, context: e.context, route: e.route, method: e.method, status: e.status, code: e.code, stack: e.stack, userId: e.userId, userAgent: e.userAgent, count: delta, firstAt: new Date(e.firstAt), lastAt: new Date(e.lastAt) },
          update: { count: { increment: delta }, lastAt: new Date(e.lastAt), resolved: false, message: e.message, stack: e.stack, status: e.status, code: e.code, userId: e.userId, userAgent: e.userAgent },
        });
      } catch (err: any) {
        errorSink.restore(items.slice(i));
        if (Date.now() - this.lastWarnAt > 300_000) { this.lastWarnAt = Date.now(); console.warn(`Journal d'erreurs : écriture impossible pour l'instant (${String(err?.message ?? err).split('\n').pop()?.slice(0, 160)}), réessai dans 10 s`); }
        return false;
      }
    }
    return true;
  }

  private memoryList(q: ErrorQuery, since: number): ErrorEntry[] {
    const needle = (q.q ?? '').toLowerCase();
    return errorSink.snapshot().filter((e) => e.lastAt >= since && (!q.category || e.category === q.category) && (!q.level || e.level === q.level)
      && (!needle || [e.message, e.route, e.context].some((v) => (v ?? '').toLowerCase().includes(needle))));
  }

  async list(q: ErrorQuery) {
    const hours = Math.min(Math.max(Number(q.hours) || 24, 1), 24 * 30);
    const since = Date.now() - hours * 3600_000;
    const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 300);
    await Promise.race([this.flush(), new Promise((r) => setTimeout(r, 2500))]); // ne bloque pas la page si la base est lente
    try {
      const where: any = { lastAt: { gte: new Date(since) } };
      if (q.category && ERROR_CATEGORIES.includes(q.category as ErrorCategory)) where.category = q.category;
      if (q.level === 'error' || q.level === 'warn') where.level = q.level;
      if (q.resolved !== 'all') where.resolved = q.resolved === 'yes';
      const needle = (q.q ?? '').trim();
      if (needle) where.OR = ['message', 'route', 'context', 'code'].map((f) => ({ [f]: { contains: needle, mode: 'insensitive' } }));
      const [items, groups] = await Promise.all([
        this.prisma.errorLog.findMany({ where, orderBy: { lastAt: 'desc' }, take: limit, select: { fingerprint: true, category: true, level: true, message: true, context: true, route: true, method: true, status: true, code: true, count: true, firstAt: true, lastAt: true, resolved: true } }),
        this.prisma.errorLog.groupBy({ by: ['category'], where: { lastAt: { gte: new Date(since) }, resolved: false }, _count: { _all: true }, _sum: { count: true } }),
      ]);
      const summary = Object.fromEntries(ERROR_CATEGORIES.map((c) => { const g = groups.find((x) => x.category === c); return [c, { kinds: g?._count._all ?? 0, total: g?._sum.count ?? 0 }]; }));
      return { items, summary, degraded: false, hours };
    } catch {
      const all = this.memoryList({ ...q, category: undefined, level: undefined, q: undefined }, since);
      const summary = Object.fromEntries(ERROR_CATEGORIES.map((c) => { const l = all.filter((e) => e.category === c); return [c, { kinds: l.length, total: l.reduce((s, e) => s + e.count, 0) }]; }));
      const items = this.memoryList(q, since).slice(0, limit).map(({ stack, userAgent, userId, ...e }) => ({ ...e, resolved: false, firstAt: new Date(e.firstAt), lastAt: new Date(e.lastAt) }));
      return { items, summary, degraded: true, hours };
    }
  }

  async detail(fingerprint: string) {
    try {
      const row = await this.prisma.errorLog.findUnique({ where: { fingerprint } });
      if (row) return row;
    } catch { /* base injoignable : repli sur la mémoire */ }
    const mem = errorSink.snapshot().find((e) => e.fingerprint === fingerprint);
    return mem ? { ...mem, resolved: false, firstAt: new Date(mem.firstAt), lastAt: new Date(mem.lastAt) } : null;
  }

  async setResolved(fingerprint: string, resolved: boolean) {
    await this.prisma.errorLog.update({ where: { fingerprint }, data: { resolved } });
    return { ok: true };
  }

  async resolveAll(category?: string) {
    const r = await this.prisma.errorLog.updateMany({ where: { resolved: false, ...(category && ERROR_CATEGORIES.includes(category as ErrorCategory) ? { category } : {}) }, data: { resolved: true } });
    return { ok: true, count: r.count };
  }

  async deleteResolved() {
    const r = await this.prisma.errorLog.deleteMany({ where: { resolved: true } });
    return { ok: true, count: r.count };
  }

  /** Une erreur de test pour vérifier que le circuit fonctionne (collecteur, base, page). */
  test() {
    recordError({ category: 'serveur', level: 'warn', context: 'test', message: `Erreur de test déclenchée depuis Admin > Erreurs (${new Date().toLocaleTimeString('fr-CA')}) : tout fonctionne, tu peux la marquer comme réglée.` });
    return { ok: true };
  }

  /** Erreur JavaScript envoyée par le navigateur d'un visiteur (sans connexion). Limitée par adresse pour qu'on ne puisse pas inonder la page. */
  clientReport(body: any, ip: string, userAgent: string | undefined) {
    const now = Date.now();
    const recent = (this.hits.get(ip) ?? []).filter((t) => now - t < 600_000);
    if (recent.length >= 30) return;
    recent.push(now); this.hits.set(ip, recent);
    if (this.hits.size > 5000) this.hits.clear();
    const message = str(body?.message, 500);
    if (!message) return;
    recordError({ category: 'site', message, stack: str(body?.stack, 3000) || undefined, route: str(body?.url, 200) || undefined, context: str(body?.kind, 40) || 'navigateur', userAgent });
  }

  /** Ménage : rien au-delà de 30 jours, et les erreurs marquées « réglées » partent après 7 jours. */
  @Cron('17 * * * *')
  async purge() {
    try {
      await this.prisma.errorLog.deleteMany({ where: { OR: [{ lastAt: { lt: new Date(Date.now() - 30 * 86_400_000) } }, { resolved: true, lastAt: { lt: new Date(Date.now() - 7 * 86_400_000) } }] } });
    } catch { /* base indisponible : au prochain passage */ }
  }
}

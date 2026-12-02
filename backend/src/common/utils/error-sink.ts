import { createHash } from 'crypto';

/**
 * Collecteur des erreurs du site (Admin > Erreurs). Tout ce qui va mal est envoyé ici, d'où que ça vienne :
 *   api     : une route a répondu une erreur serveur (5xx) ;
 *   sql     : la base de données (erreurs Prisma : connexions épuisées, requête refusée, base injoignable...) ;
 *   serveur : une erreur écrite dans les journaux par un service, ou un arrêt brutal du serveur ;
 *   tache   : une tâche planifiée a échoué ;
 *   site    : une erreur JavaScript dans le navigateur d'un membre.
 * Les erreurs identiques sont regroupées (même empreinte = un seul enregistrement avec un compteur) : une boucle qui échoue mille fois donne UNE ligne, pas mille.
 * Ce module ne dépend de rien (ni base de données, ni Nest) : il est appelé de partout, y compris quand la base est en panne, et ne doit JAMAIS lever d'exception.
 */
export type ErrorCategory = 'api' | 'sql' | 'serveur' | 'site' | 'tache';
export type ErrorLevel = 'error' | 'warn';

export interface ErrorInput {
  category?: ErrorCategory;
  level?: ErrorLevel;
  message: string;
  stack?: string;
  /** Service ou tâche d'origine, ou appel Prisma (« this.prisma.user.findMany() »). */
  context?: string;
  route?: string;
  method?: string;
  status?: number;
  code?: string;
  userId?: string;
  userAgent?: string;
}

export interface ErrorEntry {
  fingerprint: string;
  category: ErrorCategory;
  level: ErrorLevel;
  message: string;
  context: string | null;
  route: string | null;
  method: string | null;
  status: number | null;
  code: string | null;
  stack: string | null;
  userId: string | null;
  userAgent: string | null;
  count: number;
  firstAt: number;
  lastAt: number;
}

const MAX_ENTRIES = 1000;
const PRISMA_CODE = /\bP\d{4}\b/;
const SQL_HINT = /prisma|connection pool|can't reach database|database server|\bP(1\d|2\d|3\d)\d{2}\b|ECONNREFUSED.*5432|too many (clients|connections)|deadlock detected|statement timeout/i;

/**
 * Les erreurs Prisma ressemblent à « Invalid `this.prisma.user.findMany()` invocation in /app/dist/x.js:73:42 ... 70 lignes de code ... → 73 ... Timed out fetching... ».
 * On en tire l'appel fautif (contexte), le code d'erreur et le vrai motif (la fin du message), sans l'extrait de code.
 */
export function cleanMessage(raw: string): { message: string; context?: string; code?: string; sql: boolean } {
  const text = String(raw ?? '').replace(/\u001b\[[0-9;]*m/g, '').trim();
  const call = /Invalid `([^`]+)` invocation/.exec(text);
  const sql = !!call || SQL_HINT.test(text);
  if (!call) return { message: text.slice(0, 600), code: PRISMA_CODE.exec(text)?.[0], sql };
  const lines = text.split('\n');
  const arrow = lines.findIndex((l) => l.trimStart().startsWith('→'));
  const tail = (arrow >= 0 ? lines.slice(arrow + 1) : lines.slice(-3)).map((l) => l.trim()).filter(Boolean);
  const message = (tail.join(' ') || text).slice(0, 600);
  return { message, context: call[1], code: PRISMA_CODE.exec(text)?.[0], sql: true };
}

/** Route sans paramètres de requête ni identifiants : « /api/torrents/3f2a…/files?x=1 » devient « /api/torrents/:id/files ». */
export function normalizeRoute(url: string | undefined): string | undefined {
  if (!url) return undefined;
  return url.split('?')[0].split('#')[0]
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d{2,}(?=\/|$)/g, '/:id')
    .slice(0, 200);
}

/** Empreinte d'une erreur : deux erreurs qui ne diffèrent que par un identifiant ou un nombre sont la même. */
export function fingerprintOf(e: { category: string; level: string; route?: string | null; context?: string | null; message: string }): string {
  const norm = e.message.toLowerCase().replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{27}/g, '#').replace(/\d{3,}/g, '#').replace(/\s+/g, ' ').slice(0, 160);
  return createHash('sha1').update(`${e.category}|${e.level}|${e.route ?? e.context ?? ''}|${norm}`).digest('hex').slice(0, 20);
}

const cut = (v: string | undefined, n: number) => (v ? String(v).slice(0, n) : null);

/** Transforme ce qu'on a reçu en enregistrement normalisé (sans le compteur). */
export function normalizeError(input: ErrorInput, now = Date.now()): Omit<ErrorEntry, 'count'> {
  const cleaned = cleanMessage(input.message);
  let category: ErrorCategory = input.category ?? 'serveur';
  if (cleaned.sql && (category === 'api' || category === 'serveur')) category = 'sql';
  const level: ErrorLevel = input.level ?? 'error';
  const route = normalizeRoute(input.route) ?? null;
  const context = cut(input.context ?? cleaned.context, 160);
  const message = cleaned.message || 'Erreur sans message';
  const base = { category, level, route, context, message };
  return {
    fingerprint: fingerprintOf(base), ...base,
    method: cut(input.method, 10), status: input.status ?? null, code: cut(input.code ?? cleaned.code, 40),
    stack: cut(input.stack, 4000), userId: cut(input.userId, 60), userAgent: cut(input.userAgent, 200), firstAt: now, lastAt: now,
  };
}

class ErrorSink {
  private entries = new Map<string, ErrorEntry>();
  /** Occurrences pas encore écrites dans la base, par empreinte. */
  private pending = new Map<string, number>();

  record(input: ErrorInput): void {
    try {
      const n = normalizeError(input);
      const old = this.entries.get(n.fingerprint);
      if (old) {
        old.count++; old.lastAt = n.lastAt;
        if (n.stack) old.stack = n.stack;
        if (n.userId) old.userId = n.userId;
        if (n.userAgent) old.userAgent = n.userAgent;
        if (n.status) old.status = n.status;
      } else {
        this.entries.set(n.fingerprint, { ...n, count: 1 });
        if (this.entries.size > MAX_ENTRIES) this.evict();
      }
      this.pending.set(n.fingerprint, (this.pending.get(n.fingerprint) ?? 0) + 1);
    } catch { /* un collecteur d'erreurs ne doit jamais en créer une */ }
  }

  private evict() {
    const oldest = [...this.entries.values()].sort((a, b) => a.lastAt - b.lastAt).slice(0, Math.ceil(MAX_ENTRIES * 0.1));
    for (const e of oldest) { this.entries.delete(e.fingerprint); this.pending.delete(e.fingerprint); }
  }

  /** Ce qu'il reste à écrire dans la base (vide la file : à remettre avec `restore` si l'écriture échoue). */
  take(): { entry: ErrorEntry; delta: number }[] {
    const out: { entry: ErrorEntry; delta: number }[] = [];
    for (const [fp, delta] of this.pending) { const entry = this.entries.get(fp); if (entry) out.push({ entry: { ...entry }, delta }); }
    this.pending.clear();
    return out;
  }

  restore(items: { entry: ErrorEntry; delta: number }[]): void {
    for (const { entry, delta } of items) if (this.entries.has(entry.fingerprint)) this.pending.set(entry.fingerprint, (this.pending.get(entry.fingerprint) ?? 0) + delta);
  }

  /** Copie de ce qui est en mémoire (repli quand la base est injoignable : c'est justement là qu'on veut voir les erreurs). */
  snapshot(): ErrorEntry[] { return [...this.entries.values()].map((e) => ({ ...e })).sort((a, b) => b.lastAt - a.lastAt); }

  size(): number { return this.entries.size; }
  clear(): void { this.entries.clear(); this.pending.clear(); }
}

export const errorSink = new ErrorSink();
export const recordError = (input: ErrorInput) => errorSink.record(input);

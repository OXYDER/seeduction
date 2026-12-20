import { Injectable } from '@nestjs/common';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { SettingsService } from '../settings/settings.service';
import { PrismaService } from '../common/prisma.service';
import { bbcodeToText } from '../common/utils/bbcode';

export interface ChangeEntry { hash: string; at: string; title: string; details: string[] }

const MAJOR_MINOR = (() => {
  try { return String(JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).version ?? '1.0.0').split('.').slice(0, 2).join('.'); } catch { return '1.0'; }
})();

/**
 * Journal des modifications du site : rempli automatiquement à partir de l'historique des commits (changelog.txt écrit par
 * deploy.sh après validation du déploiement ; en développement, git directement). Le numéro de version est
 * « majeur.mineur » de package.json suivi du nombre de commits : il augmente à chaque modification mise en ligne.
 */
@Injectable()
export class RoadmapService {
  private cache: { key: string; count: number; entries: ChangeEntry[] } | null = null;

  constructor(private settings: SettingsService, private prisma: PrismaService) {}

  private fileRaw: { file: string; mtimeMs: number; size: number; value: { count: number; text: string } } | null = null;
  private gitRaw: { at: number; value: { count: number; text: string } | null } | null = null;

  /** Le journal n'est relu que si le fichier a changé (sans fichier, l'historique git est relu au plus une fois par minute) : cette route est appelée par chaque visiteur toutes les quelques secondes. */
  private raw(): { count: number; text: string } | null {
    // Le projet est monté en lecture seule par Compose : le journal est actualisable
    // même si seul le frontend a été redéployé. Le fichier embarqué reste un repli.
    const published = process.env.PROJECT_DIR && path.join(process.env.PROJECT_DIR, 'backend', 'changelog.txt');
    const file = published && fs.existsSync(published) ? published : path.join(process.cwd(), 'changelog.txt');
    try {
      const stat = fs.statSync(file);
      if (this.fileRaw?.file === file && this.fileRaw.mtimeMs === stat.mtimeMs && this.fileRaw.size === stat.size) return this.fileRaw.value;
      const text = fs.readFileSync(file, 'utf8');
      const value = { count: Number((/^COUNT=(\d+)/.exec(text) ?? [])[1] ?? 0), text: text.replace(/^COUNT=\d+\n/, '') + `\u0000${stat.mtimeMs}` };
      this.fileRaw = { file, mtimeMs: stat.mtimeMs, size: stat.size, value };
      return value;
    } catch { /* pas de fichier : développement ou déploiement sans changelog */ }
    if (this.gitRaw && Date.now() - this.gitRaw.at < 60_000) return this.gitRaw.value;
    const value = this.fromGit();
    this.gitRaw = { at: Date.now(), value };
    return value;
  }

  private fromGit(): { count: number; text: string } | null {
    try {
      const count = Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8', timeout: 5000 }).trim());
      const text = execFileSync('git', ['log', '-n', '400', '--pretty=format:%H%x1f%aI%x1f%s%x1f%b%x1e'], { cwd: process.cwd(), encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1024 * 1024 });
      return { count, text };
    } catch { return null; }
  }

  private load() {
    const raw = this.raw();
    if (!raw) return { count: 0, entries: [] as ChangeEntry[] };
    const key = `${raw.count}:${raw.text.length}`;
    if (this.cache?.key === key) return this.cache;
    const entries: ChangeEntry[] = [];
    for (const rec of raw.text.split('\u001e')) {
      const [hash, at, title, body] = rec.replace(/^\s+/, '').split('\u001f');
      if (!hash || !at || !title) continue;
      const details = (body ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !/^co-authored-by:/i.test(l)).map((l) => l.replace(/^[-•*]\s*/, ''));
      entries.push({ hash: hash.trim().slice(0, 7), at, title: title.trim(), details });
    }
    this.cache = { key, count: raw.count || entries.length, entries };
    return this.cache;
  }

  version() {
    const { count, entries } = this.load();
    return { version: `${MAJOR_MINOR}.${count}`, build: count, updatedAt: entries[0]?.at ?? null };
  }

  async feed(limit = 120, before?: string) {
    const { entries } = this.load();
    const list = before ? entries.filter((e) => e.at < before) : entries;
    const items = list.slice(0, Math.min(300, Math.max(1, limit)));
    return { ...this.version(), items, hasMore: list.length > items.length, upcoming: (await this.settings.get<string[]>('roadmapUpcoming')) ?? [], suggestions: await this.plannedSuggestions() };
  }

  /**
   * Les suggestions des membres « planifiées » ou « en cours » figurent dans « À venir » ; elles en sortent toutes seules dès qu'elles passent
   * « réalisées » (ou refusées). Les plus avancées d'abord, puis les plus votées.
   */
  async plannedSuggestions() {
    const rows = await this.prisma.suggestion.findMany({
      where: { status: { in: ['PLANNED', 'PROGRESS'] } },
      select: { id: true, title: true, status: true, voteCount: true, statusNote: true },
      take: 60,
    });
    const rank = (s: string) => (s === 'PROGRESS' ? 0 : 1);
    return rows
      .sort((a, b) => rank(a.status) - rank(b.status) || b.voteCount - a.voteCount)
      .map((r) => ({ id: r.id, title: r.title, status: r.status, voteCount: r.voteCount, note: r.statusNote ? (() => { const p = bbcodeToText(r.statusNote).replace(/\s+/g, ' ').trim(); return p.length > 200 ? p.slice(0, 200).trimEnd() + '…' : p || null; })() : null }));
  }

  async setUpcoming(items: string[]) {
    const clean = (Array.isArray(items) ? items : []).map((t) => String(t).trim().slice(0, 200)).filter(Boolean).slice(0, 40);
    await this.settings.set('roadmapUpcoming', clean);
    return clean;
  }
}

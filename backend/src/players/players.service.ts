import { PrismaService } from '../common/prisma.service';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { createReadStream, createWriteStream, promises as fsp } from 'fs';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import { Transform } from 'stream';
import { isValidVersion } from '../common/utils/app-version';
import { SettingsService } from '../settings/settings.service';

export type Platform = 'android';

export interface Release { version: string; file: string; size: number; sha256: string; notes: string | null; publishedAt: string }
type Manifest = Partial<Record<Platform, Release>>;

const CHUNK_MAX = 12 * 1024 * 1024;
const TOTAL_MAX = 400 * 1024 * 1024;
const STALE_MS = 6 * 3600_000;

/** Ce qu'on accepte : extension, début du fichier (un .apk est une archive « PK ») et nom du téléchargement. */
const SPEC: Record<Platform, { ext: string; magic: number[]; mime: string; downloadName: (v: string) => string }> = {
  android: { ext: '.apk', magic: [0x50, 0x4b], mime: 'application/vnd.android.package-archive', downloadName: () => 'Seeduction.TV.apk' },
};

export function isPlatform(v: string): v is Platform { return v === 'android'; }

/**
 * L'application Seeduction TV (APK Android) est hébergée par le site lui-même, dans un dossier du serveur (PLAYER_DOWNLOADS_DIR) :
 * plus besoin de la publier sur GitHub. L'administration l'envoie par morceaux (elle dépasse les limites du serveur web), avec un numéro de version.
 * L'application interroge la liste des versions pour proposer elle-même une mise à jour.
 */
/** Change à chaque fichier publié (même version republiée comprise). */
const fileTag = (r: { version: string; sha256?: string | null }) => `${r.version}-${String(r.sha256 ?? '').slice(0, 8)}`;
/**
 * L'adresse de téléchargement se termine par « .apk » et change avec le fichier : Cloudflare peut la garder et l'envoyer lui-même,
 * au lieu de faire sortir les dizaines de Mo du serveur à chaque téléchargement.
 */
const downloadUrl = (platform: string, r: { version: string; sha256?: string | null }) => `/api/downloads/players/${platform}/${fileTag(r)}/Seeduction.TV.apk`;

@Injectable()
export class PlayersService implements OnModuleInit {
  private readonly log = new Logger(PlayersService.name);
  /** Envois en cours (en mémoire) : un envoi interrompu par un redémarrage du serveur recommence simplement. */
  private uploads = new Map<string, { platform: Platform; received: number; bytes: number; at: number }>();

  constructor(private settings: SettingsService, private prisma: PrismaService) {}

  /** Il n'y a plus de logiciel Windows : l'ancien installateur publié est retiré du serveur au démarrage. */
  async onModuleInit() {
    try {
      const m = (await this.readManifest()) as Record<string, Release | undefined>;
      if (!m.windows) return;
      try { await fsp.unlink(path.join(this.dir(), m.windows.file)); } catch { /* déjà absent */ }
      delete m.windows;
      await this.writeManifest(m as Manifest);
    } catch { /* le ménage se refera au prochain démarrage */ }
  }

  /** Qui utilise Seeduction TV : totaux par système et liste des membres (dernière utilisation d'abord). */
  async usage() {
    const rows = await this.prisma.playerUse.findMany({ orderBy: { lastAt: 'desc' }, take: 300 });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, username: true, avatarUrl: true } });
    const byId = new Map(users.map((u) => [u.id, u]));
    const totals: Record<string, { members: number; last7d: number }> = {};
    const week = Date.now() - 7 * 86_400_000;
    for (const r of rows) { const t = (totals[r.platform] ??= { members: 0, last7d: 0 }); t.members++; if (r.lastAt.getTime() > week) t.last7d++; }
    return { totals, distinctMembers: new Set(rows.map((r) => r.userId)).size, items: rows.map((r) => ({ id: r.id, platform: r.platform, version: r.version, plays: r.plays, firstAt: r.firstAt, lastAt: r.lastAt, user: byId.get(r.userId) ?? { id: r.userId, username: '(supprimé)', avatarUrl: null } })) };
  }

  private dir() { return process.env.PLAYER_DOWNLOADS_DIR ?? './storage/downloads'; }
  private tmpDir() { return path.join(this.dir(), '.tmp'); }
  private manifestPath() { return path.join(this.dir(), 'manifest.json'); }

  private async readManifest(): Promise<Manifest> {
    try { return JSON.parse(await fsp.readFile(this.manifestPath(), 'utf8')) as Manifest; } catch { return {}; }
  }

  private async writeManifest(m: Manifest) {
    await fsp.mkdir(this.dir(), { recursive: true });
    const tmp = this.manifestPath() + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(m, null, 2));
    await fsp.rename(tmp, this.manifestPath());
  }

  // ── Côté public : liste des versions et téléchargement ────────────────────

  /** Ce que voient la page de téléchargement et les lecteurs : version, taille, empreinte et adresse de téléchargement (jamais le chemin du serveur). */
  async publicList() {
    const m = await this.readManifest();
    const out: Record<string, unknown> = {};
    for (const p of ['android'] as Platform[]) {
      const r = m[p];
      if (r) out[p] = { version: r.version, size: r.size, sha256: r.sha256, notes: r.notes, publishedAt: r.publishedAt, url: downloadUrl(p, r) };
    }
    return out;
  }

  async fileFor(platform: Platform) {
    const r = (await this.readManifest())[platform];
    if (!r) throw new NotFoundException('Aucun installateur publié pour ce système.');
    const full = path.join(this.dir(), r.file);
    try { await fsp.access(full); } catch { throw new NotFoundException('Fichier introuvable sur le serveur.'); }
    return { path: full, name: SPEC[platform].downloadName(r.version), mime: SPEC[platform].mime, tag: fileTag(r), url: downloadUrl(platform, r) };
  }

  // ── Côté administration : publication par morceaux ────────────────────────

  /** Ce que voit l'administration : ce qui est publié sur le site, la version écrite dans le code (à compiler et publier si elle est plus récente) et l'état de la clé de publication. */
  async overview() {
    const m = await this.readManifest();
    const key = await this.keyInfo();
    return { android: m.android ?? null, code: await this.codeVersions(), key };
  }

  // ── Clé de publication (script « publier-lecteurs » : compile et publie sans mot de passe) ──

  private static KEY = 'playerPublishKey';
  private hashKey(k: string) { return createHash('sha256').update(k).digest('hex'); }

  async keyInfo() {
    const v = await this.settings.get<{ hash: string; createdAt: string }>(PlayersService.KEY);
    return { set: !!v?.hash, createdAt: v?.createdAt ?? null };
  }

  /** Crée (ou remplace) la clé : elle n'est montrée qu'une fois, seule son empreinte est gardée. */
  async createKey() {
    const key = randomBytes(32).toString('hex');
    await this.settings.set(PlayersService.KEY, { hash: this.hashKey(key), createdAt: new Date().toISOString() });
    return { key };
  }

  async revokeKey() { await this.settings.set(PlayersService.KEY, null); }

  async verifyKey(candidate: string): Promise<boolean> {
    const v = await this.settings.get<{ hash: string }>(PlayersService.KEY);
    if (!v?.hash || typeof candidate !== 'string' || candidate.length > 200) return false;
    const a = Buffer.from(this.hashKey(candidate), 'hex'), b = Buffer.from(v.hash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Version inscrite dans le code du projet (dossier monté en lecture seule dans le conteneur) : celle de la prochaine application à compiler. */
  async codeVersions(): Promise<{ android: string | null }> {
    const root = process.env.PROJECT_DIR ?? '/host/project';
    const read = async (rel: string) => { try { return await fsp.readFile(path.join(root, rel), 'utf8'); } catch { return null; } };
    const gradle = await read('android-player/app/build.gradle.kts');
    const android = gradle ? (/versionName\s*=\s*"([^"]+)"/.exec(gradle)?.[1] ?? null) : null;
    return { android: isValidVersion(android) ? android : null };
  }

  /** Nouveautés de chaque version de l'application (android-player/CHANGELOG.json, tenu à jour à chaque modification), la plus récente d'abord. */
  async changelog(): Promise<{ version: string; date: string; notes: string[] }[]> {
    const root = process.env.PROJECT_DIR ?? '/host/project';
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(root, 'android-player/CHANGELOG.json'), 'utf8'));
      return (Array.isArray(raw) ? raw : [])
        .filter((e: any) => isValidVersion(e?.version) && Array.isArray(e?.notes))
        .slice(0, 12)
        .map((e: any) => ({ version: String(e.version), date: String(e.date ?? '').slice(0, 10), notes: e.notes.filter((n: unknown) => typeof n === 'string').map((n: string) => n.slice(0, 300)).slice(0, 12) }));
    } catch { return []; }
  }

  async startUpload(platform: Platform) {
    const id = randomUUID();
    this.uploads.set(id, { platform, received: 0, bytes: 0, at: Date.now() });
    await fsp.mkdir(this.tmpDir(), { recursive: true });
    return { upload: id, chunkMax: CHUNK_MAX };
  }

  /** Un morceau du fichier (corps brut de la requête), dans l'ordre : le morceau n°N n'est accepté qu'après le n°N-1. */
  async appendChunk(upload: string, index: number, body: NodeJS.ReadableStream) {
    const u = this.uploads.get(upload);
    if (!u) throw new NotFoundException('Envoi inconnu ou expiré : recommence l\'envoi.');
    if (!Number.isInteger(index) || index !== u.received) throw new ConflictException(`Morceau hors séquence (attendu n°${u.received}).`);
    let n = 0;
    const limit = new Transform({
      transform(chunk, _enc, cb) {
        n += chunk.length;
        if (n > CHUNK_MAX) return cb(new BadRequestException('Morceau trop gros.'));
        cb(null, chunk);
      },
    });
    const part = path.join(this.tmpDir(), `${upload}.part`);
    await pipeline(body, limit, createWriteStream(part, { flags: index === 0 ? 'w' : 'a' }));
    if (u.bytes + n > TOTAL_MAX) { await fsp.rm(part, { force: true }); this.uploads.delete(upload); throw new BadRequestException('Fichier trop gros (400 Mo au plus).'); }
    u.received++; u.bytes += n; u.at = Date.now();
    return { received: u.received, bytes: u.bytes };
  }

  /** Dernier pas : vérifie le fichier (début, taille), calcule son empreinte, le met en place et remplace l'ancien. */
  async finish(upload: string, version: unknown, notes: unknown) {
    const u = this.uploads.get(upload);
    if (!u) throw new NotFoundException('Envoi inconnu ou expiré : recommence l\'envoi.');
    if (!isValidVersion(version)) throw new BadRequestException('Numéro de version invalide : des nombres séparés par des points, par exemple 1.2.0.');
    const spec = SPEC[u.platform];
    const part = path.join(this.tmpDir(), `${upload}.part`);
    const cleanup = async () => { this.uploads.delete(upload); await fsp.rm(part, { force: true }); };
    let stat;
    try { stat = await fsp.stat(part); } catch { await cleanup(); throw new BadRequestException('Aucun fichier reçu.'); }
    if (stat.size < 1024) { await cleanup(); throw new BadRequestException('Fichier trop petit pour être un installateur.'); }
    const fh = await fsp.open(part, 'r');
    const head = Buffer.alloc(spec.magic.length);
    try { await fh.read(head, 0, head.length, 0); } finally { await fh.close(); }
    if (!spec.magic.every((b, i) => head[i] === b)) { await cleanup(); throw new BadRequestException(`Ce fichier n'est pas un installateur ${spec.ext} valide.`); }

    const hash = createHash('sha256');
    for await (const c of createReadStream(part)) hash.update(c);

    const m = await this.readManifest();
    const file = `${u.platform}-${version.trim()}${spec.ext}`;
    await fsp.mkdir(this.dir(), { recursive: true });
    await fsp.rename(part, path.join(this.dir(), file));
    const release: Release = { version: version.trim(), file, size: stat.size, sha256: hash.digest('hex'), notes: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 1000) : null, publishedAt: new Date().toISOString() };
    const previous = m[u.platform];
    m[u.platform] = release;
    await this.writeManifest(m);
    if (previous && previous.file !== file) await fsp.rm(path.join(this.dir(), previous.file), { force: true });
    this.uploads.delete(upload);
    this.log.log(`Lecteur ${u.platform} ${release.version} publié (${(release.size / 1048576).toFixed(1)} Mo)`);
    return release;
  }

  async remove(platform: Platform) {
    const m = await this.readManifest();
    const r = m[platform];
    if (!r) throw new NotFoundException('Rien à retirer.');
    delete m[platform];
    await this.writeManifest(m);
    await fsp.rm(path.join(this.dir(), r.file), { force: true });
  }

  /** Les envois abandonnés (page fermée, panne) ne doivent pas s'accumuler. */
  @Interval(3600_000)
  async cleanStale() {
    const now = Date.now();
    for (const [id, u] of this.uploads) if (now - u.at > STALE_MS) this.uploads.delete(id);
    try {
      for (const f of await fsp.readdir(this.tmpDir())) {
        const p = path.join(this.tmpDir(), f);
        const st = await fsp.stat(p);
        if (now - st.mtimeMs > STALE_MS) await fsp.rm(p, { force: true });
      }
    } catch { /* dossier absent : rien à nettoyer */ }
  }
}

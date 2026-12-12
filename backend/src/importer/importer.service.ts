import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { importEnd, importStart } from '../common/utils/import-inflight';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../common/prisma.service';
import { TorrentsService } from '../torrents/torrents.service';
import { AdminService } from '../admin/admin.service';
import { ImportConfig, ImportSecrets, openSecrets, sealSecrets } from './importer.types';
import { Qbit, QbitTorrent } from './qbit.client';
import { ClientKind, CLIENT_KINDS, TorrentClient } from './torrent-clients';
import { FtpConnectError, fallbackNfo, hasNfo, nfoFor, probeFor } from './release-files';
import { LANGUAGE_TAGS, normalizeLanguage } from '../common/utils/language';
import { detectReleaseMeta, hasMediainfoAudio } from './release-meta';
import { MetadataService, titleKey } from '../metadata/metadata.service';
import { sameWork } from './same-work';
import { bestProposal } from './review-proposals';
import { SupportBotService } from '../support/support-bot.service';
import { NotificationsService } from '../notifications/notifications.service';
import { choiceHashOf, memoryKeyOf, pickLearned } from './import-memory';
import { contentMismatch, ContentFile, isMostlyVideo } from '../common/utils/content-check';
import { parseTorrentFile } from '../common/utils/torrent-file';
import { cleanTitle, ContentType, feedLabelOf, guessType, isFilmLike, isSeriesLike, isVideoRelease, leafKey, refineWithGenres, resolveCandidate, typeFromFeedLabel } from './category-guess';

/** Ce que la détection a compris d'une release (rempli par chooseCategory) : sert à la mise en vérification manuelle. */
/** Catégorie choisie pour une release, avec la fiche à rattacher ; `noMeta` : le staff a déjà dit « sans fiche » pour ce genre de release. */
export interface ChosenCategory { name: string; id: string; how: string; meta?: { kind: 'FILM' | 'SERIE' | 'XXX'; id: string; title: string; year?: string }; noMeta?: boolean }

/** Choix appris au poids, pas encore assez sûr pour être appliqué tout seul : proposé en un clic. */
export interface LearnedSuggestion { categoryId: string; categoryName: string; noMeta: boolean; metaKind: string | null; metaId: string | null; metaTitle: string | null; weight: number }
export interface ReleaseInfo { type?: ContentType; title?: string; year?: number; suggestion?: LearnedSuggestion }
/** Choix final avant l'envoi : catégorie de Seeduction + fiche à rattacher (facultative). */
interface Chosen { id: string; name: string; how: string; meta?: { kind: string; id: string; title: string; year?: string }; /** Langue choisie à la main dans « À vérifier » : passe avant celle lue dans le nom et le MediaInfo. */ language?: string }
const META_KINDS = ['FILM', 'SERIE', 'MUSIQUE', 'LIVRE', 'JEU', 'XXX'];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Nombre de passes de suite où une release peut échouer avant d'être mise dans « À vérifier ». */
const MAX_REPEATED_FAILURES = 3;
const PASS_BUDGET_MS = 8 * 60_000;
const str = (v: any, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: any, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
const regexList = (v: any, what: string): string[] => {
  const out: string[] = [];
  for (const p of Array.isArray(v) ? v.slice(0, 30) : []) {
    const s = str(p, 200);
    if (!s) continue;
    try { new RegExp(s, 'i'); } catch { throw new BadRequestException(`Expression régulière invalide (${what}) : ${s}`); }
    out.push(s);
  }
  return out;
};

/**
 * Import automatique depuis un qBittorrent (Admin > Import) : les releases terminées d'une catégorie sont envoyées sur Seeduction
 * (NFO lu ou MediaInfo calculé par FTP), publiées au nom du robot « Seeduction » (pas d'un compte de membre), approuvées, puis le torrent de Seeduction est ajouté dans qBittorrent
 * sur les mêmes fichiers pour seeder. Une passe toutes les `intervalMinutes`, chaque torrent n'est traité qu'une fois.
 */
@Injectable()
export class ImporterService {
  private readonly logger = new Logger(ImporterService.name);
  private running: { sourceId: string; dryRun: boolean; startedAt: number; last: string } | null = null;
  /** Lancement manuel demandé pendant une autre passe : il démarre dès qu'elle se termine. */
  private queued: { id: string; dryRun: boolean } | null = null;

  /** Étape en cours (pour dire où une passe est restée bloquée). */
  private step(what: string) { if (this.running) this.running.last = what.slice(0, 200); }
  private warnedNoNfo = new Set<string>();
  /** Échecs de suite d'une même release (par processus) : au bout de MAX_REPEATED_FAILURES passes, elle passe dans « À vérifier ». */
  private repeatedFailures = new Map<string, number>();

  constructor(private prisma: PrismaService, private torrents: TorrentsService, private admin: AdminService, private metadata: MetadataService, private bot: SupportBotService, private notifications: NotificationsService) {}

  // ------------------------------------------------------------------ réparation : vidéos rangées dans les livres ou la musique

  onApplicationBootstrap() {
    setTimeout(() => void this.repairMisfiledVideos().catch((e: any) => this.logger.warn(`Réparation des vidéos mal rangées : ${e?.message ?? e}`)), 90_000).unref?.();
  }

  /** Filet de sécurité : chaque heure, les envois récents (au démarrage, tout le catalogue est vérifié). */
  @Cron('17 * * * *')
  async hourlyMisfiledCheck() {
    await this.repairMisfiledVideos(300, new Date(Date.now() - 48 * 3600_000)).catch((e: any) => this.logger.warn(`Réparation des vidéos mal rangées : ${e?.message ?? e}`));
  }

  /**
   * Les vidéos publiées dans les livres ou la musique (le titre contenait « Livre »...) : bonne catégorie, saison et épisode, puis la fiche TMDB et son affiche.
   * Seulement quand le nom est clairement celui d'un film ou d'une série ET que les fichiers sont des vidéos ; une fois rangées, elles ne sont plus concernées.
   */
  async repairMisfiledVideos(limit = 300, since?: Date): Promise<number> {
    const robot = await this.bot.ensureBot();
    const kinds = ['LIVRE', 'MUSIQUE'] as any[];
    const found = await this.prisma.torrent.findMany({
      where: { status: { not: 'REJECTED' }, ...(since ? { createdAt: { gte: since } } : {}), category: { OR: [{ contentKind: { in: kinds } }, { contentKind: null, parent: { contentKind: { in: kinds } } }] } },
      select: { id: true, name: true, uploaderId: true, metaSource: true, fileList: true, category: { select: { contentKind: true, parent: { select: { contentKind: true } } } } },
      orderBy: { createdAt: 'desc' }, take: 20000,
    });
    const rows = found.filter((t) => {
      const type = guessType(t.name);
      if (!isVideoRelease(t.name) || !type || !(isFilmLike(type) || isSeriesLike(type))) return false;
      const files = Array.isArray(t.fileList) ? (t.fileList as any[]) : [];
      if (files.length && !isMostlyVideo(files)) return false;
      const kind = t.category?.contentKind ?? t.category?.parent?.contentKind;
      // Dans la musique, un concert ou un clip envoyé par un membre reste en place.
      return kind === 'LIVRE' || t.uploaderId === robot.id || !!contentMismatch(kind, t.name, files);
    }).slice(0, limit);
    let fixed = 0;
    for (const t of rows) {
      try {
        const place = await this.videoPlacement(t.name);
        if (!place) continue;
        const meta = detectReleaseMeta(t.name);
        await this.admin.updateTorrent(t.id, { categoryId: place.categoryId, attrs: {}, ...(meta.season ? { season: meta.season } : {}), ...(meta.episode ? { episode: meta.episode } : {}) });
        if (place.meta && !t.metaSource) await this.metadata.replaceFiche(t.id, place.meta.kind, place.meta.id, true);
        fixed++;
      } catch (e: any) {
        this.logger.warn(`Réparation de « ${t.name} » : ${e?.message ?? e}`);
      }
    }
    if (rows.length) this.logger.log(`Vidéos mal rangées : ${fixed} sur ${rows.length} remise(s) à leur place.`);
    return fixed;
  }

  // ------------------------------------------------------------------ configuration

  /** Valide et nettoie les réglages envoyés par le formulaire. */
  normalize(raw: any): ImportConfig {
    const q = raw?.qbit ?? {};
    const url = str(q.url, 300);
    if (!/^https?:\/\/[^\s]+$/i.test(url)) throw new BadRequestException("Adresse de l'interface web de qBittorrent invalide (ex. https://qbittorrent.exemple.com)");
    const kind = String(raw?.client ?? 'qbittorrent');
    if (!CLIENT_KINDS.includes(kind as ClientKind)) throw new BadRequestException('Client torrent inconnu (qBittorrent, Transmission ou ruTorrent)');
    const cfg: ImportConfig = {
      client: kind as ClientKind,
      qbit: { url: url.replace(/\/$/, ''), username: str(q.username, 100) || undefined, category: str(q.category, 100) || undefined, tag: str(q.tag, 100) || undefined, doneTag: str(q.doneTag, 100) || 'seeduction-envoye', conflictTag: str(q.conflictTag, 100) || 'interference-seeduction', conflictCategory: str(q.conflictCategory, 100) || undefined },
      defaultCategory: str(raw?.defaultCategory, 100) || undefined,
      autoCategory: raw?.autoCategory !== false,
      readFeedCategory: raw?.readFeedCategory !== false,
      attachMetadata: raw?.attachMetadata !== false,
      reviewUnmatched: raw?.reviewUnmatched !== false,
      categoryRules: [],
      include: regexList(raw?.include, 'filtre « inclure »'),
      exclude: regexList(raw?.exclude, 'filtre « exclure »'),
      description: str(raw?.description, 2000) || undefined,
      mediainfo: raw?.mediainfo !== false,
      autoApprove: raw?.autoApprove !== false,
      seedOnSeeduction: raw?.seedOnSeeduction !== false,
      seedCategory: str(raw?.seedCategory, 100) || 'seeduction',
      skipChecking: raw?.skipChecking !== false,
      intervalMinutes: num(raw?.intervalMinutes, 1, 1440, 10),
      maxPerRun: num(raw?.maxPerRun, 1, 50, 5),
      delaySeconds: num(raw?.delaySeconds, 0, 120, 30),
    };
    for (const r of Array.isArray(raw?.categoryRules) ? raw.categoryRules.slice(0, 30) : []) {
      const match = str(r?.match, 200), category = str(r?.category, 100);
      if (!match || !category) continue;
      try { new RegExp(match, 'i'); } catch { throw new BadRequestException(`Expression régulière invalide (règle de catégorie) : ${match}`); }
      cfg.categoryRules!.push({ match, category });
    }
    const f = raw?.ftp;
    if (f && str(f.host, 200)) {
      cfg.ftp = { host: str(f.host, 200), port: num(f.port, 1, 65535, 21), username: str(f.username, 100), secure: f.secure !== false, rejectUnauthorized: f.rejectUnauthorized !== false, headMB: num(f.headMB, 1, 64, 16), searchDepth: num(f.searchDepth, 1, 8, 6) };
    }
    return cfg;
  }

  private view(s: any, counts: Record<string, number> = {}) {
    const secrets = openSecrets(s.secrets);
    return { id: s.id, name: s.name, enabled: s.enabled, config: s.config, hasQbitPassword: !!secrets.qbitPassword, hasFtpPassword: !!secrets.ftpPassword, lastRunAt: s.lastRunAt, lastError: s.lastError, createdAt: s.createdAt, counts };
  }

  async list() {
    const [sources, groups] = await Promise.all([
      this.prisma.importSource.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prisma.importItem.groupBy({ by: ['sourceId', 'status'], _count: { _all: true } }),
    ]);
    return sources.map((s) => {
      const counts: Record<string, number> = {};
      for (const g of groups) if (g.sourceId === s.id) counts[g.status] = g._count._all;
      return this.view(s, counts);
    });
  }

  private mergeSecrets(prev: string, body: any): string {
    const old = openSecrets(prev);
    const next: ImportSecrets = { ...old };
    if (typeof body?.qbitPassword === 'string' && body.qbitPassword) next.qbitPassword = body.qbitPassword;
    if (typeof body?.ftpPassword === 'string' && body.ftpPassword) next.ftpPassword = body.ftpPassword;
    return sealSecrets(next);
  }

  async create(uploaderId: string, body: any) {
    const name = str(body?.name, 100);
    if (!name) throw new BadRequestException('Donne un nom à cette source');
    const created = await this.prisma.importSource.create({ data: { name, enabled: false, uploaderId, config: this.normalize(body?.config) as any, secrets: this.mergeSecrets('', body?.secrets) } });
    return this.view(created);
  }

  async update(id: string, body: any) {
    const cur = await this.prisma.importSource.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Source introuvable');
    const data: any = {};
    if (typeof body?.name === 'string' && body.name.trim()) data.name = str(body.name, 100);
    if (typeof body?.enabled === 'boolean') data.enabled = body.enabled;
    if (body?.config) data.config = this.normalize(body.config);
    if (body?.secrets) data.secrets = this.mergeSecrets(cur.secrets, body.secrets);
    const next = await this.prisma.importSource.update({ where: { id }, data });
    return this.view(next);
  }

  async remove(id: string) {
    await this.prisma.importSource.delete({ where: { id } }).catch(() => { throw new NotFoundException('Source introuvable'); });
    return { deleted: true };
  }

  /** Historique d'une source (300 derniers éléments) ; `status` accepte plusieurs états séparés par des virgules (« REVIEW,READY ») : le filtre est fait côté base, pour que les éléments à vérifier plus anciens que les 300 derniers ne disparaissent pas. */
  items(sourceId: string, status?: string) {
    const statuses = (status ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    return this.prisma.importItem.findMany({ where: { sourceId, ...(statuses.length ? { status: { in: statuses } } : {}) }, orderBy: { updatedAt: 'desc' }, take: 300 });
  }

  async retryItem(id: string) {
    const item = await this.prisma.importItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Élément introuvable');
    if (!['SKIPPED', 'REJECTED', 'REVIEW', 'CONFLICT'].includes(item.status)) throw new BadRequestException('Seuls les éléments mis de côté, refusés, à vérifier ou en interférence peuvent être retentés');
    await this.prisma.importItem.delete({ where: { id } }); // il sera repris à la prochaine passe
    return { retried: true };
  }

  /**
   * Remet en file les releases « à vérifier » d'une source dont le motif peut avoir changé depuis : fiche introuvable, catégorie non détectée, lecture du NFO / MediaInfo en échec ou absente
   * (un délai du FTP passait avant pour « pas de NFO »). La prochaine passe les examine de nouveau ; celles qui restent douteuses reviennent avec leur motif.
   */
  async retryUnmatched(sourceId: string) {
    const prefixes = ['aucune fiche', 'catégorie non détectée', 'échec répété', 'NFO / MediaInfo introuvable'];
    const res = await this.prisma.importItem.deleteMany({ where: { sourceId, status: 'REVIEW', OR: prefixes.map((p) => ({ why: { startsWith: p } })) } });
    return { retried: res.count };
  }

  /**
   * « À vérifier » : pour chaque release en attente, la fiche proposée (parmi celles déjà trouvées) qui correspond vraiment à son titre : voir review-proposals.ts.
   * Le staff coche ce qui est juste et valide d'un coup ; rien ne part sans lui. Toutes les sortes de contenu (films, séries, adulte...).
   */
  async reviewProposals(sourceId: string) {
    const items = await this.prisma.importItem.findMany({ where: { sourceId, status: 'REVIEW' }, orderBy: { updatedAt: 'desc' }, take: 600 });
    const out: { id: string; name: string; kind: string; categoryId: string; categoryName: string; level: 'exact' | 'probable'; score: number; fiche: { id: string; title: string; subtitle: string; thumbnail: string | null } }[] = [];
    for (const it of items) {
      const d: any = it.detail ?? {};
      if (!d.category?.id || !d.kind) continue; // sans catégorie sûre, la release reste à examiner à la main
      const p = bestProposal({ title: d.title, year: d.year, suggestions: d.suggestions }, it.name);
      if (!p) continue;
      out.push({ id: it.id, name: it.name, kind: String(d.kind), categoryId: String(d.category.id), categoryName: String(d.category.name ?? ''), level: p.level, score: p.score, fiche: { id: p.suggestion.id, title: p.suggestion.title, subtitle: p.suggestion.subtitle ?? '', thumbnail: p.suggestion.thumbnail ?? null } });
    }
    return out.sort((a, b) => Number(b.level === 'exact') - Number(a.level === 'exact') || b.score - a.score);
  }

  events(sourceId?: string, limit = 100) {
    return this.prisma.importEvent.findMany({ where: sourceId ? { sourceId } : {}, orderBy: { createdAt: 'desc' }, take: Math.min(Math.max(limit, 1), 300) });
  }

  status() {
    return { running: this.running, queued: this.queued };
  }

  private logged = new Map<string, number>();
  /** La même ligne (même source, même texte) n'est écrite qu'une fois par heure : une passe par minute répétait sinon les mêmes erreurs sans fin. Les essais lancés à la main gardent tout. */
  private worthLogging(sourceId: string | null, level: string, message: string) {
    if (message.startsWith('(essai) ')) return true;
    const key = `${sourceId}|${level}|${message}`;
    const now = Date.now();
    if (now - (this.logged.get(key) ?? 0) < 3600_000) return false;
    this.logged.set(key, now);
    if (this.logged.size > 20_000) this.logged.clear();
    return true;
  }

  /** Mise en seed qui échoue en boucle : après 3 essais, on n'y revient qu'aux 30 minutes. */
  private seedFailures = new Map<string, { n: number; at: number }>();

  private async event(sourceId: string | null, level: 'INFO' | 'WARN' | 'ERROR', message: string) {
    if (!this.worthLogging(sourceId, level, message)) return;
    this.logger[level === 'ERROR' ? 'error' : 'log'](`[${sourceId?.slice(0, 8) ?? '-'}] ${message}`);
    await this.prisma.importEvent.create({ data: { sourceId, level, message: message.slice(0, 1000) } }).catch(() => undefined);
  }

  /** Statistiques internes du robot (jamais publiques) : ce qu'il a publié, ce qu'il seede, ce qu'il a envoyé et reçu. */
  async botStats() {
    const robot = await this.bot.ensureBot();
    const user = await this.prisma.user.findUnique({ where: { id: robot.id }, select: { id: true, username: true, passkey: true, uploaded: true, downloaded: true, bonusPoints: true, createdAt: true } });
    const [byStatus, agg, peers, recent] = await Promise.all([
      this.prisma.torrent.groupBy({ by: ['status'], where: { uploaderId: robot.id }, _count: { _all: true } }),
      this.prisma.torrent.aggregate({ where: { uploaderId: robot.id, status: { in: ['APPROVED', 'PENDING'] } }, _count: { _all: true }, _sum: { size: true, completedCount: true, seeders: true, leechers: true } }),
      this.prisma.peer.findMany({ where: { userId: robot.id }, select: { isSeeder: true, lastAnnounceAt: true } }),
      this.prisma.torrent.findMany({ where: { uploaderId: robot.id }, orderBy: { createdAt: 'desc' }, take: 12, select: { id: true, name: true, size: true, status: true, seeders: true, leechers: true, completedCount: true, createdAt: true } }),
    ]);
    const up = Number(user?.uploaded ?? 0n), down = Number(user?.downloaded ?? 0n);
    return {
      id: robot.id,
      username: robot.username,
      passkeyHint: user?.passkey ? `…${user.passkey.slice(-6)}` : null, // le passkey complet n'est jamais affiché
      uploaded: String(user?.uploaded ?? 0n),
      downloaded: String(user?.downloaded ?? 0n),
      ratio: down > 0 ? up / down : null,
      bonusPoints: user?.bonusPoints ?? 0,
      torrents: {
        byStatus: Object.fromEntries(byStatus.map((g) => [g.status, g._count._all])),
        live: agg._count._all,
        totalSize: String(agg._sum.size ?? 0n),
        completedByOthers: agg._sum.completedCount ?? 0,
        seedersOnThem: agg._sum.seeders ?? 0,
        leechersOnThem: agg._sum.leechers ?? 0,
      },
      peers: { seeding: peers.filter((p) => p.isSeeder).length, downloading: peers.filter((p) => !p.isSeeder).length, lastAnnounceAt: peers.reduce<Date | null>((m, p) => (!m || p.lastAnnounceAt > m ? p.lastAnnounceAt : m), null) },
      recent,
    };
  }

  // ------------------------------------------------------------------ exécution

  /** Planification : toutes les minutes, les sources actives dont la dernière passe date de plus de `intervalMinutes`. */
  @Cron('* * * * *')
  async tick() {
    if (this.running) {
      // Chien de garde : une passe qui dure plus de 30 minutes est bloquée (FTP ou client qui ne répond plus). Sans cela, elle empêcherait toutes les suivantes, y compris l'envoi des releases validées à la main.
      const age = Date.now() - this.running.startedAt;
      if (age < 30 * 60_000) return;
      const r = this.running;
      this.running = null;
      this.logger.warn(`Import : passe bloquée depuis ${Math.round(age / 60_000)} min (dernière étape : ${r.last}), abandonnée`);
      await this.event(r.sourceId, 'ERROR', `La passe était bloquée depuis ${Math.round(age / 60_000)} min (dernière étape : ${r.last}) : elle est abandonnée, la suivante reprend dans une minute.`).catch(() => undefined);
      return;
    }
    try {
      // 1. Releases validées à la main d'abord, pour toutes les sources (même désactivées) : elles n'attendent plus derrière de longues passes.
      for (const s of await this.prisma.importSource.findMany({ where: { items: { some: { status: 'READY' } } }, select: { id: true } })) await this.execute(s.id, false, true);
      // 2. Passes complètes : la source qui n'a pas tourné depuis le plus longtemps passe en premier. Avant, l'ordre était toujours le même : quand les passes des premières
      //    sources duraient plus que l'intervalle, la dernière de la liste n'avait jamais son tour.
      const due = (await this.prisma.importSource.findMany({ where: { enabled: true } }))
        .filter((s) => !s.lastRunAt || Date.now() - s.lastRunAt.getTime() >= ((s.config as unknown as ImportConfig).intervalMinutes ?? 10) * 60_000)
        .sort((a, b) => (a.lastRunAt?.getTime() ?? 0) - (b.lastRunAt?.getTime() ?? 0));
      for (const s of due) await this.execute(s.id, false);
      // Journal : on ne garde que 14 jours.
      if (new Date().getMinutes() === 0) await this.prisma.importEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 14 * 86400_000) } } });
    } catch (err: any) {
      this.logger.warn(`Import : ${err?.message ?? err}`);
    }
  }

  /** Lancement à la demande (bouton « Lancer maintenant » / « Essai ») : en arrière-plan, le suivi se lit dans le journal. */
  async start(id: string, dryRun: boolean) {
    if (!(await this.prisma.importSource.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Source introuvable');
    // Une passe est déjà en cours (parfois sur une autre source, plusieurs minutes) : la demande est mise en file et part dès qu'elle est finie, avant les passes automatiques.
    if (this.running) { this.queued = { id, dryRun }; return { started: true, queued: true }; }
    void this.execute(id, dryRun);
    return { started: true, queued: false };
  }

  /** Releases terminées : une ou plusieurs catégories qBittorrent (séparées par des virgules), ou une étiquette, ou tout. */
  async listCompleted(q: Pick<TorrentClient, 'completed'>, cfg: ImportConfig): Promise<QbitTorrent[]> {
    const cats = String(cfg.qbit.category ?? '').split(',').map((c) => c.trim()).filter(Boolean);
    if (cats.length <= 1) return q.completed({ category: cats[0], tag: cfg.qbit.tag });
    const seen = new Map<string, QbitTorrent>();
    for (const c of cats) for (const t of await q.completed({ category: c, tag: cfg.qbit.tag })) seen.set(t.hash, t);
    return [...seen.values()];
  }

  /** Libellé de catégorie du flux RSS pour chaque release (l'article dont le titre contient le nom de la release). */
  private async feedLabels(q: Qbit, cfg: ImportConfig, list: QbitTorrent[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (cfg.readFeedCategory === false || list.length === 0) return out;
    let articles: { title: string; description: string; torrentURL: string }[] = [];
    try { articles = await q.rssArticles(); } catch { return out; }
    if (articles.length === 0) return out;
    const flat = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const indexed = articles.map((a) => ({ key: flat(a.title.replace(/^\s*(\[[^\]]+\]\s*)+/, '')), label: feedLabelOf(a) })).filter((a) => a.key);
    for (const t of list) {
      const k = flat(t.name);
      if (k.length < 8) continue;
      const hit = indexed.find((a) => a.key === k) ?? indexed.find((a) => a.key.includes(k) || k.includes(a.key));
      if (hit?.label) out.set(t.hash, hit.label);
    }
    return out;
  }

  private leafCache: { at: number; ids: Map<string, string>; names: Map<string, string> } | null = null;

  /** Sous-catégories existantes (seules elles reçoivent des torrents), par nom sans accents ni casse. */
  private async leaves() {
    if (this.leafCache && Date.now() - this.leafCache.at < 60_000) return this.leafCache;
    const all = await this.prisma.category.findMany({ select: { id: true, name: true, parentId: true } });
    const parents = new Set(all.map((c) => c.parentId).filter(Boolean));
    const ids = new Map<string, string>();
    const names = new Map<string, string>();
    for (const c of all) if (!parents.has(c.id)) { ids.set(leafKey(c.name), c.id); names.set(leafKey(c.name), c.name); }
    this.leafCache = { at: Date.now(), ids, names };
    return this.leafCache;
  }

  /**
   * Catégorie d'une release, dans cet ordre : 1) tes règles (nom ou catégorie qBittorrent) ; 2) détection automatique d'après le nom
   * (série, film, sport, musique...) affinée par la fiche TMDB (animation, émission, documentaire) si la clé TMDB est configurée ;
   * 3) la catégorie par défaut, si tu en as choisi une. Sinon null : la release est mise de côté plutôt que rangée au hasard.
   */
  /** La même série (ou le même film) est déjà sur le site avec une fiche TMDB : sa fiche et sa catégorie, pour ne pas la chercher à chaque épisode. */
  private async knownFiche(series: boolean, title: string, year?: number): Promise<{ id: string; title: string; year?: string; categoryId: string | null } | null> {
    const key = titleKey(title);
    const words = title.split(/\s+/).filter(Boolean);
    if (!key || words.length === 0) return null;
    const rows = await this.prisma.torrent.findMany({
      where: {
        metaSource: { in: ['tmdb', 'tvmaze', 'jikan', 'imdb'] }, metaExternalId: { not: null }, status: { not: 'REJECTED' },
        OR: [words.join('.'), words.join(' ')].map((p) => ({ name: { startsWith: p, mode: 'insensitive' as const } })),
      },
      select: { name: true, metaExternalId: true, metadata: true, categoryId: true },
      orderBy: { createdAt: 'desc' }, take: 40,
    });
    for (const r of rows) {
      const parsed = cleanTitle(r.name);
      if (titleKey(parsed.title) !== key) continue;
      const m: any = r.metadata ?? {};
      if ((m.kind === 'tv') !== series) continue;
      if (!series && year && parsed.year && parsed.year !== year) continue; // deux films du même titre : l'année les départage
      return { id: r.metaExternalId!, title: String(m.originalTitle ?? parsed.title), year: typeof m.releaseDate === 'string' ? m.releaseDate.slice(0, 4) : undefined, categoryId: r.categoryId };
    }
    return null;
  }

  /** Affine un film ou une série d'après sa fiche TMDB : les genres, puis, pour une œuvre japonaise sans genre d'animation, le mot-clé « anime ». */
  private async refineWithTmdb(type: 'FILM' | 'SERIE', match: { id: string; genreIds: number[]; originalLanguage?: string }): Promise<ContentType> {
    const refined = refineWithGenres(type, match.genreIds);
    if (refined !== type || match.originalLanguage !== 'ja') return refined;
    if (match.genreIds.some((g) => [99, 10764, 10767, 10763].includes(g))) return refined; // documentaire, téléréalité : déjà classé
    return (await this.metadata.tmdbIsAnime(type === 'SERIE' ? 'tv' : 'movie', match.id)) ? (type === 'SERIE' ? 'ANIMATION_SERIE' : 'ANIMATION') : refined;
  }

  private animeMemo = new Map<string, { at: number; value: boolean }>();

  /** La catégorie reprise d'un épisode déjà sur le site est la « Série TV » ou « Film » ordinaire, mais la fiche TMDB est un animé : mal rangée au départ. Gardé 24 h par fiche. */
  private async animeMisfiled(leaf: string, meta: { kind: string; id: string }): Promise<boolean> {
    if (!/^(serie tv|series tv|series|film|films)$/.test(leaf) || (meta.kind !== 'SERIE' && meta.kind !== 'FILM')) return false;
    const key = `${meta.kind}:${meta.id}`;
    const hit = this.animeMemo.get(key);
    if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.value;
    const value = await this.metadata.tmdbIsAnime(meta.kind === 'SERIE' ? 'tv' : 'movie', meta.id);
    if (this.animeMemo.size > 500) this.animeMemo.clear();
    this.animeMemo.set(key, { at: Date.now(), value });
    return value;
  }

  /** Type de fiche à chercher pour un type de contenu (TMDB film / série, ThePornDB pour l'adulte), null si ce type n'a pas de fiche ou si la source n'est pas configurée. */
  ficheKindOf(type?: ContentType): 'FILM' | 'SERIE' | 'XXX' | null {
    if (!type) return null;
    if (type === 'XXX') return this.metadata.supportedKinds.includes('XXX') ? 'XXX' : null;
    if (!this.metadata.supportedKinds.includes('FILM')) return null;
    return isSeriesLike(type) ? 'SERIE' : isFilmLike(type) ? 'FILM' : null;
  }

  /**
   * Choix déjà faits pour une release qui ressemble à celle-ci (même série, même film, même site) : d'abord ceux du STAFF (toujours appliqués), puis ceux
   * APPRIS des membres au poids (voir pickLearned) : « auto » une fois assez de releases acceptées, sinon « suggest » (proposé en un clic).
   */
  private async recall(name: string, type: ContentType | undefined, leaves: { ids: Map<string, string>; names: Map<string, string> }): Promise<{ categoryId: string; categoryName: string; noMeta: boolean; meta?: { kind: 'FILM' | 'SERIE' | 'XXX'; id: string; title: string }; level: 'auto' | 'suggest'; weight: number; source: 'staff' | 'learned' } | null> {
    const k = memoryKeyOf(name, type);
    if (!k) return null;
    const leafOf = (categoryId: string) => [...leaves.ids.entries()].find(([, id]) => id === categoryId); // la catégorie mémorisée doit exister encore (et être une sous-catégorie)
    const metaOf = (kind: string | null, id: string | null, title: string | null) => (k.withFiche && id && kind ? { kind: kind as 'FILM' | 'SERIE' | 'XXX', id, title: title ?? id } : undefined);
    const row = await this.prisma.importMemory.findUnique({ where: { key: k.key } }).catch(() => null);
    const leaf = row ? leafOf(row.categoryId) : undefined;
    if (row && leaf) return { categoryId: row.categoryId, categoryName: leaves.names.get(leaf[0])!, noMeta: row.noMeta, meta: metaOf(row.metaKind, row.metaId, row.metaTitle), level: 'auto', weight: 0, source: 'staff' };
    const learned = await this.prisma.memberChoice.findMany({ where: { key: k.key } }).catch(() => []);
    const pick = pickLearned(learned);
    const pLeaf = pick ? leafOf(pick.row.categoryId) : undefined;
    if (!pick || !pLeaf) return null;
    return { categoryId: pick.row.categoryId, categoryName: leaves.names.get(pLeaf[0])!, noMeta: pick.row.noMeta, meta: metaOf(pick.row.metaKind, pick.row.metaId, pick.row.metaTitle), level: pick.level, weight: pick.weight, source: 'learned' };
  }

  /**
   * Un torrent de membre vient d'être ACCEPTÉ par la modération : le choix (catégorie + fiche) fait pour ce genre de release gagne 1 de poids.
   * Un même membre ne compte qu'une fois dans la liste des membres distincts, mais chaque acceptation ajoute au poids.
   */
  async learnChoice(memberId: string, release: { name: string; type?: string | null }, choice: { categoryId: string; categoryName: string; metaKind?: string | null; metaId?: string | null; metaTitle?: string | null; noMeta?: boolean }) {
    const k = memoryKeyOf(release.name, (release.type ?? undefined) as ContentType | undefined);
    if (!k) return;
    const metaId = k.withFiche ? choice.metaId || null : null;
    const data = { categoryId: choice.categoryId, categoryName: choice.categoryName, metaKind: metaId ? choice.metaKind ?? null : null, metaId, metaTitle: metaId ? choice.metaTitle ?? null : null, noMeta: !metaId && !!choice.noMeta };
    const choiceHash = choiceHashOf({ categoryId: data.categoryId, metaKind: data.metaKind, metaId: data.metaId, noMeta: data.noMeta });
    const cur = await this.prisma.memberChoice.findUnique({ where: { key_choiceHash: { key: k.key, choiceHash } } });
    if (cur) {
      const members = cur.members.includes(memberId) ? cur.members : [...cur.members, memberId].slice(-20);
      await this.prisma.memberChoice.update({ where: { id: cur.id }, data: { confirmations: { increment: 1 }, members, lastConfirmedAt: new Date(), categoryName: data.categoryName, metaTitle: data.metaTitle } });
    } else {
      await this.prisma.memberChoice.create({ data: { key: k.key, choiceHash, label: k.label, ...data, confirmations: 1, members: [memberId] } });
    }
  }

  /** Les choix appris des membres, avec leur poids et ce qu'ils déclenchent (Admin > Import) ; un faux se retire. */
  async memberChoices() {
    const rows = await this.prisma.memberChoice.findMany({ orderBy: [{ confirmations: 'desc' }, { lastConfirmedAt: 'desc' }], take: 500 });
    const byKey = new Map<string, typeof rows>();
    for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
    return rows.map((r) => {
      const pick = pickLearned(byKey.get(r.key) ?? []);
      const level = pick?.row.id === r.id ? pick.level : null; // null : contesté par d'autres choix, rien n'est appliqué
      return { id: r.id, key: r.key, label: r.label, categoryName: r.categoryName, metaId: r.metaId, metaTitle: r.metaTitle, noMeta: r.noMeta, confirmations: r.confirmations, members: r.members.length, level, lastConfirmedAt: r.lastConfirmedAt };
    });
  }

  async forgetMemberChoice(id: string) {
    await this.prisma.memberChoice.delete({ where: { id } }).catch(() => { throw new NotFoundException('Choix introuvable'); });
    return { forgotten: true };
  }

  /** Retient le choix fait à la main pour les prochaines releases qui ressemblent (voir memoryKeyOf). */
  private async remember(name: string, detail: any, cat: { id: string; name: string }, fiche: { kind: string; id: string; title: string | null } | null) {
    const k = memoryKeyOf(name, (detail?.type ?? undefined) as ContentType | undefined);
    if (!k) return;
    const data = { label: k.label, categoryId: cat.id, categoryName: cat.name, metaKind: k.withFiche && fiche ? fiche.kind : null, metaId: k.withFiche && fiche ? fiche.id : null, metaTitle: k.withFiche && fiche ? fiche.title : null, noMeta: !fiche };
    await this.prisma.importMemory.upsert({ where: { key: k.key }, create: { key: k.key, ...data }, update: data });
  }

  /** Les choix mémorisés (Admin > Import) : le staff peut en retirer un qui serait faux. */
  memory() {
    return this.prisma.importMemory.findMany({ orderBy: { updatedAt: 'desc' }, take: 500 });
  }

  async forget(id: string) {
    await this.prisma.importMemory.delete({ where: { id } }).catch(() => { throw new NotFoundException('Choix mémorisé introuvable'); });
    return { forgotten: true };
  }

  async chooseCategory(cfg: ImportConfig, t: QbitTorrent, feedLabel = '', info: ReleaseInfo = {}): Promise<ChosenCategory | null> {
    const leaves = await this.leaves();
    // Type de contenu : la catégorie du flux RSS (si claire) prime sur le nom ; sinon le nom.
    const byName = guessType(t.name);
    const byFeed = cfg.readFeedCategory !== false && feedLabel ? typeFromFeedLabel(feedLabel, byName, t.name) : undefined;
    let type = byFeed ?? byName;
    let how = byFeed ? 'flux RSS' : 'détection';
    const parsed = cleanTitle(t.name);
    info.title = parsed.title; info.year = parsed.year; info.type = type;

    // Fiche TMDB (film ou série) : sert à classer (animation, émission, documentaire) ET à rattacher la fiche au torrent.
    let meta: { kind: 'FILM' | 'SERIE' | 'XXX'; id: string; title: string; year?: string } | undefined;
    let siblingCategoryId: string | undefined;
    const wantsTmdb = cfg.attachMetadata !== false || cfg.autoCategory !== false;
    // Mémoire du staff : une release qui ressemble à une release déjà vérifiée à la main (même série, même film, même site) reprend ses choix.
    const recalled = await this.recall(t.name, type, leaves);
    // Un choix appris qui rangerait une vidéo dans les livres ou la musique est ignoré.
    const unfit = !!recalled && isVideoRelease(t.name) && /^(livres?|bds?|comics|manga|presse|musique)$/.test(leafKey(recalled.categoryName));
    const mem = recalled && recalled.level === 'auto' && !unfit ? recalled : null;
    if (recalled && recalled.level === 'suggest') info.suggestion = { categoryId: recalled.categoryId, categoryName: recalled.categoryName, noMeta: recalled.noMeta, metaKind: recalled.meta?.kind ?? null, metaId: recalled.meta?.id ?? null, metaTitle: recalled.meta?.title ?? null, weight: recalled.weight };
    const memHow = mem ? (mem.source === 'staff' ? 'mémorisé' : `appris de ${mem.weight} releases acceptées`) : '';
    if (mem?.meta) { meta = mem.meta; how = memHow; }
    // Release adulte : fiche ThePornDB rattachée seulement si le résultat est clair (scène : site + date + interprètes ; film : titre exact + année).
    if (!meta && type === 'XXX' && cfg.attachMetadata !== false && this.ficheKindOf(type)) {
      const m = await this.metadata.porndbMatch(t.name);
      if (m) { meta = { kind: 'XXX', id: m.id, title: m.title, year: m.year }; how = how === 'flux RSS' ? 'flux RSS + ThePornDB' : 'ThePornDB'; }
    }
    if (!meta && type && wantsTmdb && (isFilmLike(type) || isSeriesLike(type))) {
      const { title, year } = cleanTitle(t.name);
      const series = isSeriesLike(type);
      // 1) La même série (ou le même film) est déjà sur le site avec sa fiche : on la reprend telle quelle, avec sa catégorie (chaque épisode suivant se range pareil).
      const known = await this.knownFiche(series, title, year);
      if (known) {
        meta = { kind: series ? 'SERIE' : 'FILM', id: known.id, title: known.title, year: known.year };
        siblingCategoryId = known.categoryId ?? undefined;
        how = how === 'flux RSS' ? 'flux RSS + déjà sur le site' : 'déjà sur le site';
      } else {
        // 2) Sinon, recherche sur TMDB (titre exact, tolérant sur les accents, ligatures, article, année).
        const match = await this.metadata.autoMatch(series ? 'tv' : 'movie', title, year);
        if (match) {
          meta = { kind: series ? 'SERIE' : 'FILM', id: match.id, title: match.title, year: match.year };
          if (cfg.autoCategory !== false && (type === 'FILM' || type === 'SERIE')) {
            const refined = await this.refineWithTmdb(type, match);
            if (refined !== type) { how = how === 'flux RSS' ? 'flux RSS + TMDB' : 'TMDB'; type = refined; info.type = type; }
          }
        }
      }
    }

    // Release adulte SANS l'étiquette « XXX » (« [Vivid].Titre.2009.720p… », « Studio.Titre.1080p.mp4 ») : TMDB ne la connaît pas. Une fiche ThePornDB claire la range en XXX avec sa fiche ;
    // sinon, si ses premiers mots sont un studio connu de ThePornDB, elle est rangée en XXX et attend dans « À vérifier » avec les résultats de ThePornDB.
    if (!meta && !mem && (type === 'FILM' || !type) && cfg.attachMetadata !== false && this.ficheKindOf('XXX')) {
      const m = await this.metadata.porndbMatch(t.name);
      if (m) { meta = { kind: 'XXX', id: m.id, title: m.title, year: m.year }; type = 'XXX'; info.type = type; how = 'ThePornDB (sans étiquette XXX)'; }
      else {
        const studio = await this.metadata.porndbStudioPrefix(t.name);
        if (studio) { type = 'XXX'; info.type = type; how = `studio ${studio} (ThePornDB)`; }
      }
    }

    for (const r of cfg.categoryRules ?? []) {
      if (!new RegExp(r.match, 'i').test(`${t.name} ${t.category} ${feedLabel}`)) continue;
      const id = leaves.ids.get(leafKey(r.category));
      if (id) return { name: leaves.names.get(leafKey(r.category))!, id, how: 'règle', meta };
    }
    if (mem) return { name: mem.categoryName, id: mem.categoryId, how: memHow, meta: mem.meta, noMeta: mem.noMeta };
    if (cfg.autoCategory !== false && siblingCategoryId) {
      const hit = [...leaves.ids.entries()].find(([, cid]) => cid === siblingCategoryId);
      // Un épisode déjà rangé en « Série TV » (ou « Film ») alors que la fiche est un animé : on ne répète pas l'erreur.
      const wrongForAnime = !!hit && !!meta && (type === 'SERIE' || type === 'FILM') && (await this.animeMisfiled(hit[0], meta));
      if (wrongForAnime) { type = type === 'SERIE' ? 'ANIMATION_SERIE' : 'ANIMATION'; info.type = type; how = 'TMDB (animé)'; }
      else if (hit) return { name: leaves.names.get(hit[0])!, id: siblingCategoryId, how, meta };
    }
    if (cfg.autoCategory !== false && type) {
      const name = resolveCandidate(type, leaves.names);
      if (name) return { name, id: leaves.ids.get(leafKey(name))!, how, meta };
    }
    if (cfg.defaultCategory) {
      const id = leaves.ids.get(leafKey(cfg.defaultCategory));
      if (id) return { name: leaves.names.get(leafKey(cfg.defaultCategory))!, id, how: 'défaut', meta };
    }
    return null;
  }

  private async execute(id: string, dryRun: boolean, onlyReady = false) {
    if (this.running) return;
    const mine = { sourceId: id, dryRun, startedAt: Date.now(), last: 'démarrage' };
    this.running = mine;
    const src = await this.prisma.importSource.findUnique({ where: { id } });
    if (!src) { if (this.running === mine) this.running = null; return; }
    const cfg = src.config as unknown as ImportConfig;
    const secrets = openSecrets(src.secrets);
    const ev = (level: 'INFO' | 'WARN' | 'ERROR', msg: string) => { mine.last = msg.slice(0, 200); return this.event(id, level, (dryRun ? '(essai) ' : '') + msg); };
    let lastError: string | null = null;
    try {
      if (!dryRun && !onlyReady) await this.prisma.importSource.update({ where: { id }, data: { lastRunAt: new Date() } });
      // Les torrents sont publiés (et seedés, avec son passkey) par le compte du robot « Seeduction » : jamais par un compte de membre.
      const robot = await this.bot.ensureBot();
      const uploaderId = robot.id;
      if (src.uploaderId !== robot.id) await this.prisma.importSource.update({ where: { id }, data: { uploaderId: robot.id } }).catch(() => undefined);
      const q = new Qbit(cfg.qbit.url, cfg.qbit.username, secrets.qbitPassword);
      this.step('connexion à qBittorrent');
      await q.login();
      this.step('mise en seed des torrents envoyés');
      await this.seedPass(src.id, uploaderId, cfg, q, dryRun, ev);

      this.step('liste des releases terminées dans qBittorrent');
      const list = (await this.listCompleted(q, cfg)).sort((a, b) => (a.completion_on || a.added_on) - (b.completion_on || b.added_on));
      await this.readyPass(id, uploaderId, cfg, secrets, q, list, dryRun, ev);
      if (onlyReady) { await this.seedPass(src.id, uploaderId, cfg, q, dryRun, ev); return; }
      const known = new Set((await this.prisma.importItem.findMany({ where: { sourceId: id }, select: { key: true } })).map((i) => i.key));
      let reviewReads = 0, reviewFtpDown = false;
      const labels = await this.feedLabels(q, cfg, list);
      let sent = 0;
      const loopStart = Date.now();
      for (const t of list) {
        if (known.has(t.hash)) continue;
        // Une passe ne dure pas des heures : les recherches de fiches (ThePornDB est espacé pour ne pas être refusé) continuent à la passe suivante, et les validations du staff passent entre-temps.
        if (Date.now() - loopStart > PASS_BUDGET_MS) { await ev('INFO', `Passe limitée à ${Math.round(PASS_BUDGET_MS / 60_000)} minutes : le reste des releases est examiné à la passe suivante.`); break; }
        const skip = async (why: string) => { if (!dryRun) await this.prisma.importItem.create({ data: { sourceId: id, key: t.hash, name: t.name, status: 'SKIPPED', why } }); await ev('WARN', `${t.name} — mis de côté : ${why}`); };
        if ((cfg.include ?? []).length && !(cfg.include ?? []).some((p) => new RegExp(p, 'i').test(t.name))) { await skip('ne correspond à aucun filtre « inclure »'); continue; }
        if ((cfg.exclude ?? []).some((p) => new RegExp(p, 'i').test(t.name))) { await skip('exclu par un filtre « exclure »'); continue; }
        // Interférence : la même release est déjà sur Seeduction (autre source, autre membre...) : rien n'est envoyé, l'administrateur est averti tout de suite.
        const clash = await this.findClash(t);
        if (clash) { await this.recordConflict(id, cfg, q, t, `« ${clash.name} » est déjà sur Seeduction${clash.uploader ? ` (envoyé par ${clash.uploader})` : ''}`, clash, dryRun, ev); continue; }

        const info: ReleaseInfo = {};
        const found = await this.chooseCategory(cfg, t, labels.get(t.hash) ?? '', info);
        const wantsFiche = cfg.attachMetadata !== false && cfg.reviewUnmatched !== false && !!this.ficheKindOf(info.type);
        if (!found && cfg.reviewUnmatched === false) { await skip("type de contenu non détecté : ajoute une règle de catégorie ou choisis une catégorie par défaut, puis « Retenter »"); continue; }
        if (!found || (wantsFiche && !found.meta && !found.noMeta)) {
          // Pas de catégorie ou pas de fiche sûre : la release attend dans « À vérifier » que tu la complètes à la main (elle ne compte pas dans la limite par passe).
          let reviewNfo = '';
          if (!dryRun && cfg.ftp && !reviewFtpDown && reviewReads < 12) { // au plus 12 lectures FTP par passe pour les releases à vérifier
            reviewReads++;
            try { reviewNfo = await nfoFor(cfg, secrets, id, t); } catch (e: any) { if (e instanceof FtpConnectError) reviewFtpDown = true; }
          }
          await this.queueReview(id, t, found, info, labels.get(t.hash) ?? '', found ? `aucune fiche sûre pour « ${info.title} »` : 'catégorie non détectée', reviewNfo, dryRun, ev);
          continue;
        }
        const chosen: Chosen = { id: found.id, name: found.name, how: found.how, meta: cfg.attachMetadata !== false ? found.meta : undefined };
        if (sent >= (cfg.maxPerRun ?? 5)) { await ev('INFO', `Limite de ${cfg.maxPerRun} envoi(s) par passe atteinte : la suite à la prochaine passe.`); break; }

        let buf: Buffer; let nfo = '';
        try {
          this.step(`export du .torrent et lecture du NFO / MediaInfo : ${t.name}`);
          buf = await q.exportTorrent(t.hash);
          if (!buf.length || buf[0] !== 0x64) throw new Error("le fichier exporté n'est pas un .torrent");
          nfo = await nfoFor(cfg, secrets, id, t);
        } catch (e: any) {
          await ev('ERROR', `${t.name} — ${e.message}`);
          // Erreur temporaire : on réessaie à la prochaine passe... mais pas indéfiniment. Si la même release échoue plusieurs passes de suite (format de fichier que
          // MediaInfo ne lit pas en lecture partielle, torrent introuvable...), elle passe dans « À vérifier » avec le motif, au lieu de refaire la même erreur à chaque passe.
          const fails = (this.repeatedFailures.get(t.hash) ?? 0) + 1;
          this.repeatedFailures.set(t.hash, fails);
          if (fails >= MAX_REPEATED_FAILURES && !dryRun) {
            this.repeatedFailures.delete(t.hash);
            await this.queueReview(id, t, found, info, labels.get(t.hash) ?? '', `échec répété à ${fails} passes de suite : ${String(e.message ?? e).slice(0, 200)}`, '', dryRun, ev);
          }
          continue;
        }
        if (!hasNfo(nfo)) {
          // Sans NFO ni MediaInfo lisible (fréquent pour les scènes adultes : un seul .mp4, pas de .nfo), la release attendait en silence, sans jamais apparaître nulle part.
          // Elle va maintenant dans « À vérifier » avec ce motif : le staff la valide à la main (description tirée du nom) ou ajoute un .nfo puis « Retenter ».
          await this.queueReview(id, t, found, info, labels.get(t.hash) ?? '', 'NFO / MediaInfo introuvable (obligatoire) : valide-la à la main, ou ajoute un .nfo dans le dossier de la release puis « Retenter »', '', dryRun, ev);
          continue;
        }
        if (dryRun) { await ev('INFO', `enverrait : ${t.name} → ${chosen.name}`); sent++; continue; }
        // Les fichiers du torrent ont le dernier mot sur le nom et le libellé du flux.
        if (!(await this.fitCategory(t, buf, chosen, cfg.attachMetadata !== false, ev))) {
          await this.queueReview(id, t, found, info, labels.get(t.hash) ?? '', `le torrent contient des vidéos mais la catégorie détectée est « ${chosen.name} » : choisis une catégorie vidéo`, nfo, dryRun, ev);
          continue;
        }
        this.step(`envoi sur Seeduction : ${t.name}`);
        if (await this.publish(id, uploaderId, cfg, q, t, buf, nfo, chosen, ev)) sent++;
        if (cfg.delaySeconds) await sleep(cfg.delaySeconds * 1000);
      }
      await this.seedPass(src.id, uploaderId, cfg, q, dryRun, ev); // les torrents envoyés pendant cette passe partent seeder tout de suite, sans attendre la passe suivante
      await ev('INFO', `Passe terminée : ${sent} ${dryRun ? 'à envoyer' : 'envoyé(s)'} sur ${list.length} release(s) terminée(s).`);
    } catch (e: any) {
      lastError = String(e?.message ?? e);
      await ev('ERROR', lastError);
    } finally {
      if (!dryRun) await this.prisma.importSource.update({ where: { id }, data: { lastError } }).catch(() => undefined);
      if (this.running === mine) { // une passe abandonnée par le chien de garde ne doit pas libérer la suivante
        this.running = null;
        const next = this.queued;
        if (next) { this.queued = null; void this.execute(next.id, next.dryRun); }
      }
    }
  }

  /**
   * Garde-fou : si les fichiers contredisent la catégorie détectée (des vidéos rangées dans les livres...), la bonne catégorie est prise
   * d'après le nom, et la fiche correspondante si on la trouve. Faux : impossible de trancher, la release attend une vérification.
   */
  private async fitCategory(t: QbitTorrent, buf: Buffer, chosen: Chosen, keepMeta: boolean, ev: (l: 'INFO' | 'WARN' | 'ERROR', m: string) => Promise<void>): Promise<boolean> {
    let files: ContentFile[];
    try { files = parseTorrentFile(buf).files; } catch { return true; } // illisible : l'envoi le refusera avec son propre message
    const cat = await this.prisma.category.findUnique({ where: { id: chosen.id }, select: { contentKind: true, parent: { select: { contentKind: true } } } });
    if (!contentMismatch(cat?.contentKind ?? cat?.parent?.contentKind, t.name, files)) return true;
    const better = await this.videoPlacement(t.name);
    if (!better) return false;
    await ev('WARN', `${t.name} — garde-fou : les fichiers sont des vidéos, pas « ${chosen.name} » : rangée dans « ${better.categoryName} »`);
    chosen.id = better.categoryId;
    chosen.name = better.categoryName;
    chosen.how = 'garde-fou (fichiers vidéo)';
    chosen.meta = keepMeta ? better.meta : undefined;
    return true;
  }

  /** Où ranger une vidéo d'après son seul nom : la série ou le film déjà sur le site, sinon TMDB, sinon Film / Série TV. */
  private async videoPlacement(name: string): Promise<{ categoryId: string; categoryName: string; meta?: { kind: 'FILM' | 'SERIE'; id: string; title: string; year?: string } } | null> {
    let type: ContentType = guessType(name) ?? 'FILM';
    if (!isFilmLike(type) && !isSeriesLike(type)) type = 'FILM';
    const series = isSeriesLike(type);
    const { title, year } = cleanTitle(name);
    let meta: { kind: 'FILM' | 'SERIE'; id: string; title: string; year?: string } | undefined;
    let knownCategory: string | undefined;
    const known = await this.knownFiche(series, title, year);
    if (known) {
      meta = { kind: series ? 'SERIE' : 'FILM', id: known.id, title: known.title, year: known.year };
      knownCategory = known.categoryId ?? undefined;
    } else {
      const match = await this.metadata.autoMatch(series ? 'tv' : 'movie', title, year);
      if (match) {
        meta = { kind: series ? 'SERIE' : 'FILM', id: match.id, title: match.title, year: match.year };
        if (type === 'FILM' || type === 'SERIE') type = await this.refineWithTmdb(type, match);
      }
    }
    const leaves = await this.leaves();
    const sibling = knownCategory ? [...leaves.ids.entries()].find(([, id]) => id === knownCategory) : undefined;
    if (sibling && meta && (type === 'SERIE' || type === 'FILM') && (await this.animeMisfiled(sibling[0], meta))) type = type === 'SERIE' ? 'ANIMATION_SERIE' : 'ANIMATION';
    // La fiche déjà sur le site peut venir d'un envoi mal rangé : sa catégorie ne compte que si ce n'est ni les livres ni la musique.
    else if (sibling && !/^(livres?|bds?|comics|manga|presse|musique)$/.test(sibling[0])) return { categoryId: sibling[1], categoryName: leaves.names.get(sibling[0])!, meta };
    const leaf = resolveCandidate(type, leaves.names);
    const categoryId = leaf ? leaves.ids.get(leafKey(leaf)) : undefined;
    return leaf && categoryId ? { categoryId, categoryName: leaf, meta } : null;
  }

  /** Envoie une release (déjà exportée, NFO prêt) : upload, approbation, mémoire, étiquette qBittorrent. Vrai si elle est partie. */
  private async publish(sourceId: string, uploaderId: string, cfg: ImportConfig, q: Qbit, t: QbitTorrent, buf: Buffer, nfo: string, chosen: Chosen, ev: (l: 'INFO' | 'WARN' | 'ERROR', m: string) => Promise<void>, onTemporaryError?: (msg: string) => Promise<void>): Promise<boolean> {
    const where = { sourceId_key: { sourceId, key: t.hash } };
    if (cfg.autoApprove !== false) importStart(uploaderId); // le torrent attend quelques secondes entre sa création et son approbation : il reste hors de la file de modération
    try {
      const meta = detectReleaseMeta(t.name, nfo, { assumeLanguage: true }); // langue (VFQ en priorité), résolution, source, codec, saison / épisode...
      if (meta.languageAssumed) await ev('INFO', `${t.name} — langue supposée ${meta.language} : le nom dit « FRENCH » / « MULTi » sans préciser la variante, et ni le NFO ni le MediaInfo ne la donnent (modifiable sur la fiche)`);
      const created = await this.torrents.upload({ userId: uploaderId, fileBuffer: buf, name: t.name, description: cfg.description, categoryId: chosen.id, tags: [], anonymous: false, nfo, standardizeName: true, ...meta, ...(chosen.language ? { language: chosen.language } : {}), ...(chosen.meta ? { metaKind: chosen.meta.kind, metaId: chosen.meta.id } : {}) });
      if (created.name !== t.name) await ev('INFO', `${t.name} — nom standardisé : « ${created.name} » (d'après les fichiers et le NFO ; modifiable sur la fiche)`);
      const status = cfg.autoApprove !== false ? (await this.admin.approveTorrent(created.id)).status : created.status; // import configuré par un administrateur : approuvé directement
      await this.prisma.importItem.upsert({ where, create: { sourceId, key: t.hash, name: t.name, status: 'UPLOADED', torrentId: created.id, savePath: t.save_path }, update: { status: 'UPLOADED', torrentId: created.id, savePath: t.save_path, why: null } });
      await ev('INFO', `✓ ${t.name} → ${chosen.name} [${chosen.how}]${meta.language ? ` · ${meta.language}` : ''}${chosen.meta ? ` · fiche : ${chosen.meta.title}` : ''} (${status === 'APPROVED' ? 'approuvé' : 'en attente de validation'})`);
      q.addTags(t.hash, cfg.qbit.doneTag || 'seeduction-envoye').catch(() => undefined);
      return true;
    } catch (e: any) {
      if (e instanceof BadRequestException) {
        const msg = String(e.message);
        const dupe = /dupe|existe déjà/i.test(msg);
        if (dupe) {
          // Même contenu (même empreinte) déjà sur le site : c'est une interférence, signalée tout de suite à l'administrateur.
          const clash = await this.findClash(t);
          await this.recordConflict(sourceId, cfg, q, t, clash ? `« ${clash.name} » a exactement le même contenu${clash.uploader ? ` (envoyé par ${clash.uploader})` : ''}` : 'ce contenu existe déjà sur Seeduction', clash, false, ev);
          return false;
        }
        await this.prisma.importItem.upsert({ where, create: { sourceId, key: t.hash, name: t.name, status: 'REJECTED', why: msg }, update: { status: 'REJECTED', why: msg } });
        await ev('WARN', `${t.name} — refusé : ${msg}`);
      } else {
        await ev('ERROR', `${t.name} — erreur d'envoi : ${e?.message ?? e}`); // temporaire : réessayé plus tard
        await onTemporaryError?.(String(e?.message ?? e));
      }
      return false;
    } finally {
      if (cfg.autoApprove !== false) importEnd(uploaderId);
    }
  }

  // ------------------------------------------------------------------ interférences (même release déjà sur Seeduction)

  /** Torrent déjà sur Seeduction qui porte exactement le même nom que cette release (autre source, autre membre...). */
  async findClash(t: QbitTorrent): Promise<{ id: string; name: string; uploader: string | null } | null> {
    const base = t.name.replace(/\.(mkv|mp4|avi)$/i, '');
    const names = new Set<string>();
    for (const b of [t.name, base, base.replace(/\./g, ' '), base.replace(/ /g, '.')]) for (const ext of ['', '.mkv', '.mp4', '.avi']) names.add(b + ext);
    const hit = await this.prisma.torrent.findFirst({
      where: { status: { not: 'REJECTED' }, OR: [...names].map((n) => ({ name: { equals: n, mode: 'insensitive' as const } })) },
      select: { id: true, name: true, anonymousUpload: true, uploader: { select: { username: true } } },
    });
    return hit ? { id: hit.id, name: hit.name, uploader: hit.anonymousUpload ? null : hit.uploader?.username ?? null } : null;
  }

  /**
   * Une release fait interférence : elle n'est PAS envoyée, l'élément passe en « Interférence » (rouge, en haut de la page d'import), un message
   * d'erreur est écrit dans le journal, les administrateurs reçoivent une notification, et la release est étiquetée dans ce qBittorrent
   * (étiquette « interference-seeduction » par défaut ; sa catégorie n'est changée que si tu l'as demandé : ça peut déplacer les fichiers).
   */
  private async recordConflict(sourceId: string, cfg: ImportConfig, q: Qbit, t: QbitTorrent, why: string, clash: { id: string; name: string; uploader: string | null } | null, dryRun: boolean, ev: (l: 'INFO' | 'WARN' | 'ERROR', m: string) => Promise<void>) {
    const reason = `Interférence : ${why}`;
    if (dryRun) { await ev('ERROR', `⚠ ${t.name} — ${reason} : ne serait pas envoyé`); return; }
    const detail = { existingId: clash?.id ?? null, existingName: clash?.name ?? null, existingUploader: clash?.uploader ?? null, qbitCategory: t.category, size: t.size };
    await this.prisma.importItem.upsert({
      where: { sourceId_key: { sourceId, key: t.hash } },
      create: { sourceId, key: t.hash, name: t.name, status: 'CONFLICT', why: reason, savePath: t.save_path, detail: detail as any },
      update: { status: 'CONFLICT', why: reason, detail: detail as any },
    });
    await ev('ERROR', `⚠ INTERFÉRENCE — ${t.name} : ${why}. Rien n'a été envoyé ; à régler dans Admin > Import.`);
    try {
      await q.addTags(t.hash, cfg.qbit.conflictTag || 'interference-seeduction');
      if (cfg.qbit.conflictCategory) await q.setCategory(t.hash, cfg.qbit.conflictCategory);
    } catch (e: any) { await ev('WARN', `${t.name} — étiquette d'interférence non posée dans qBittorrent : ${e?.message ?? e}`); }
    const source = await this.prisma.importSource.findUnique({ where: { id: sourceId }, select: { name: true } });
    const admins = await this.prisma.user.findMany({ where: { role: { in: ['ADMIN', 'OWNER'] as any }, parentId: null, status: 'ACTIVE' }, select: { id: true } });
    await Promise.all(admins.map((a) => this.notifications.notify({ userId: a.id, type: 'SYSTEM', category: 'staff', title: "⚠ Interférence à l'import", body: `${source?.name ?? 'Une source'} : ${t.name} — ${why}`, link: '/admin' }).catch(() => undefined)));
  }

  /** Toutes les interférences en cours, toutes sources confondues (affichées en rouge en haut de la page d'import). */
  conflicts() {
    return this.prisma.importItem.findMany({ where: { status: 'CONFLICT' }, include: { source: { select: { id: true, name: true } } }, orderBy: { updatedAt: 'desc' }, take: 200 });
  }

  /** Met une release dans « À vérifier » avec ce qui a été détecté et les fiches que TMDB propose pour ce titre. */
  private async queueReview(sourceId: string, t: QbitTorrent, found: { id: string; name: string; how: string } | null, info: ReleaseInfo, feedLabel: string, reason: string, nfo: string, dryRun: boolean, ev: (l: 'INFO' | 'WARN' | 'ERROR', m: string) => Promise<void>) {
    if (dryRun) { await ev('WARN', `${t.name} — irait dans « À vérifier » : ${reason}`); return; }
    const kind = this.ficheKindOf(info.type) ?? 'FILM';
    let suggestions: { id: string; title: string; subtitle: string; thumbnail: string | null }[] = [];
    const title = info.title || cleanTitle(t.name).title;
    if (title && this.metadata.supportedKinds.includes(kind) && (!info.type || this.ficheKindOf(info.type))) {
      suggestions = await this.metadata.search(kind, title, info.year ? String(info.year) : undefined, true).catch(() => []);
      if (suggestions.length === 0 && info.year) suggestions = await this.metadata.search(kind, title, undefined, true).catch(() => []);
      // Rien non plus : le titre sans son sous-titre (« Titre : Le retour » → « Titre »), que beaucoup de fiches n'ont pas.
      const short = title.split(/\s*[:\-–—]\s+/)[0]?.trim();
      if (suggestions.length === 0 && short && short !== title && short.length >= 4) suggestions = await this.metadata.search(kind, short, info.year ? String(info.year) : undefined, true).catch(() => []);
    }
    const meta = detectReleaseMeta(t.name, nfo, { assumeLanguage: true }); // la langue vient du nom ET du NFO / MediaInfo (pistes audio) ; « supposée » seulement en dernier recours
    const detail = {
      nfoState: hasNfo(nfo) ? 'OK' : 'MISSING', reason, type: info.type ?? null, kind, title, year: info.year ?? null, feedLabel: feedLabel || null,
      category: found ? { id: found.id, name: found.name, how: found.how } : null,
      language: meta.language ?? null, languageAssumed: !!meta.languageAssumed, resolution: meta.resolution ?? null, size: t.size, suggestions: suggestions.slice(0, 6),
    };
    await this.prisma.importItem.create({ data: { sourceId, key: t.hash, name: t.name, status: 'REVIEW', why: reason, savePath: t.save_path, detail: detail as any } });
    await ev('WARN', `${t.name} — à vérifier : ${reason}`);
  }

  /** Releases validées à la main (« À vérifier » > Importer) : elles partent avec la catégorie et la fiche choisies, sans attendre la limite par passe. */
  private async readyPass(sourceId: string, uploaderId: string, cfg: ImportConfig, secrets: ImportSecrets, q: Qbit, list: QbitTorrent[], dryRun: boolean, ev: (l: 'INFO' | 'WARN' | 'ERROR', m: string) => Promise<void>) {
    const ready = await this.prisma.importItem.findMany({ where: { sourceId, status: 'READY' } });
    for (const it of ready) {
      const back = (why: string) => this.prisma.importItem.update({ where: { id: it.id }, data: { status: 'REVIEW', why } }).then(() => undefined);
      const detail: any = it.detail ?? {};
      const o = detail.override ?? {};
      if (dryRun) { await ev('INFO', `enverrait (validé à la main) : ${it.name} → ${o.categoryName ?? '?'}`); continue; }
      this.step(`envoi d'une release validée à la main : ${it.name}`);
      const t = list.find((x) => x.hash === it.key);
      if (!t) { await ev('WARN', `${it.name} — introuvable dans qBittorrent (supprimé ou hors catégorie)`); await back('introuvable dans qBittorrent : vérifie la catégorie, puis valide à nouveau'); continue; }
      if (!o.categoryId) { await back('catégorie manquante'); continue; }
      let buf: Buffer; let nfo = '';
      try {
        buf = await q.exportTorrent(t.hash);
        if (!buf.length || buf[0] !== 0x64) throw new Error("le fichier exporté n'est pas un .torrent");
        try { nfo = await nfoFor(cfg, secrets, sourceId, t); }
        catch (e: any) {
          // MediaInfo ne sait pas lire cette vidéo : le staff l'a validée à la main, on ne la laisse pas revenir indéfiniment dans « À vérifier » (description tirée du nom)
          if (!/MediaInfo n'a rien reconnu/.test(String(e?.message))) throw e;
          nfo = fallbackNfo(t.name, t.size);
          await ev('WARN', `${t.name} — MediaInfo illisible : description déduite du nom de la release (validée à la main)`);
        }
      } catch (e: any) { await ev('ERROR', `${t.name} — ${e.message}`); await back(String(e.message)); continue; }
      if (!hasNfo(nfo)) { await ev('WARN', `${t.name} — NFO / MediaInfo introuvable (obligatoire)`); await back('NFO / MediaInfo introuvable : ajoute un .nfo dans le dossier de la release, puis valide à nouveau'); continue; }
      const chosen: Chosen = { id: o.categoryId, name: o.categoryName ?? '', how: 'validé à la main', meta: o.metaKind && o.metaId ? { kind: o.metaKind, id: o.metaId, title: o.metaTitle ?? o.metaId } : undefined, language: o.language || undefined };
      await this.publish(sourceId, uploaderId, cfg, q, t, buf, nfo, chosen, ev, back);
    }
  }

  // ------------------------------------------------------------------ « À vérifier » : choix manuel de la fiche et de la catégorie

  /** Ce dont l'écran « À vérifier » a besoin : sous-catégories de Seeduction et types de fiches recherchables. */
  async reviewOptions() {
    const leaves = await this.leaves();
    const categories = [...leaves.ids.entries()].map(([k, id]) => ({ id, name: leaves.names.get(k)! })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    return { categories, kinds: this.metadata.supportedKinds.filter((k) => META_KINDS.includes(k)) };
  }

  /** Recherche manuelle d'une fiche (TMDB pour films et séries, Deezer, livres, RAWG), la même que sur la page d'envoi. */
  searchFiche(kind: string, q: string, year?: string) {
    if (!META_KINDS.includes(kind)) throw new BadRequestException('Type de fiche inconnu');
    return this.metadata.search(kind, q, year);
  }

  /** Valide à la main une release « À vérifier » : catégorie + fiche (ou « sans fiche »), puis envoi en arrière-plan. */
  async approveItem(id: string, body: any) {
    const it = await this.prisma.importItem.findUnique({ where: { id } });
    if (!it) throw new NotFoundException('Élément introuvable');
    if (it.status !== 'REVIEW') throw new BadRequestException("Cet élément n'est pas en attente de vérification");
    const detail: any = it.detail ?? {};
    const categoryId = str(body?.categoryId, 60) || detail.category?.id;
    const leaves = await this.leaves();
    const cat = categoryId ? await this.prisma.category.findUnique({ where: { id: categoryId }, select: { id: true, name: true } }) : null;
    if (!cat) throw new BadRequestException('Choisis la catégorie de Seeduction');
    if (![...leaves.ids.values()].includes(cat.id)) throw new BadRequestException('Choisis une sous-catégorie (pas une catégorie parente)');
    const metaKind = str(body?.metaKind, 20), metaId = str(body?.metaId, 220);
    if (metaId && !META_KINDS.includes(metaKind)) throw new BadRequestException('Type de fiche inconnu');
    if (!metaId && body?.noMeta !== true) throw new BadRequestException('Choisis une fiche, ou « Importer sans fiche »');
    const lang = normalizeLanguage(str(body?.language, 30));
    if (lang && !LANGUAGE_TAGS.includes(lang)) throw new BadRequestException('Langue inconnue : choisis une étiquette de la liste');
    const override = { categoryId: cat.id, categoryName: cat.name, metaKind: metaId ? metaKind : null, metaId: metaId || null, metaTitle: str(body?.metaTitle, 200) || null, language: lang || null };
    await this.prisma.importItem.update({ where: { id }, data: { status: 'READY', why: 'validé à la main : envoi en cours', detail: { ...detail, override } as any } });
    // Les autres releases de la même œuvre déjà en attente (ex. 30 épisodes d'une série) reçoivent le même choix d'un coup, sauf si le staff décoche la case.
    let alsoApproved = 0;
    if (body?.applyToSame !== false) {
      const others = await this.prisma.importItem.findMany({ where: { sourceId: it.sourceId, status: 'REVIEW', id: { not: it.id } }, select: { id: true, detail: true } });
      for (const o of others) {
        const od: any = o.detail ?? {};
        if (!sameWork(detail, od)) continue;
        await this.prisma.importItem.update({ where: { id: o.id }, data: { status: 'READY', why: `validé avec « ${it.name} » (même œuvre) : envoi en cours`, detail: { ...od, override: { ...override, language: null } } as any } });
        alsoApproved++;
      }
    }
    // Se souvenir pour les prochaines releases qui ressemblent (sauf si le staff décoche la case).
    if (body?.remember !== false) await this.remember(it.name, detail, cat, metaId ? { kind: metaKind, id: metaId, title: str(body?.metaTitle, 200) || null } : null).catch(() => undefined);
    const now = !this.running;
    if (now) void this.execute(it.sourceId, false, true); // n'envoie que les éléments validés à la main, même si la source est désactivée
    return { queued: true, now, alsoApproved };
  }

  /** Écarte une release « À vérifier » (elle ne sera plus proposée ; « Retenter » la remet en file). */
  async dismissItem(id: string) {
    const it = await this.prisma.importItem.findUnique({ where: { id } });
    if (!it) throw new NotFoundException('Élément introuvable');
    if (!['REVIEW', 'READY', 'CONFLICT'].includes(it.status)) throw new BadRequestException("Cet élément n'est pas en attente de vérification");
    await this.prisma.importItem.update({ where: { id }, data: { status: 'SKIPPED', why: it.status === 'CONFLICT' ? 'interférence ignorée à la main' : 'écarté à la main' } });
    return { dismissed: true };
  }

  /** Torrents envoyés puis approuvés : on ajoute la version de Seeduction (avec ton passkey) dans qBittorrent, sur les MÊMES fichiers. */
  private async seedPass(sourceId: string, uploaderId: string, cfg: ImportConfig, q: Qbit, dryRun: boolean, ev: (l: 'INFO' | 'WARN' | 'ERROR', m: string) => Promise<void>) {
    if (cfg.seedOnSeeduction === false) return;
    const items = await this.prisma.importItem.findMany({ where: { sourceId, status: 'UPLOADED', seeded: null, torrentId: { not: null } } });
    for (const it of items) {
      const t = await this.prisma.torrent.findUnique({ where: { id: it.torrentId! }, select: { status: true } });
      if (!t) { if (!dryRun) await this.prisma.importItem.update({ where: { id: it.id }, data: { seeded: 'UNAVAILABLE' } }); await ev('WARN', `${it.name} — supprimé de Seeduction : seed abandonné`); continue; }
      if (t.status === 'PENDING') continue; // en attente de validation : le seed démarrera ensuite
      if (!['APPROVED', 'DEAD'].includes(t.status)) { if (!dryRun) await this.prisma.importItem.update({ where: { id: it.id }, data: { seeded: 'UNAVAILABLE' } }); await ev('WARN', `${it.name} — statut ${t.status} : seed abandonné`); continue; }
      if (dryRun) { await ev('INFO', `ajouterait le torrent de Seeduction dans qBittorrent : ${it.name}`); continue; }
      const failed = this.seedFailures.get(it.id);
      if (failed && failed.n >= 3 && Date.now() - failed.at < 30 * 60_000) continue;
      try {
        const file = await this.torrents.getDownloadFile(it.torrentId!, uploaderId);
        await q.add(file, { savepath: it.savePath ?? '', category: cfg.seedCategory || 'seeduction', tags: 'seeduction', skipChecking: cfg.skipChecking !== false });
        await this.prisma.importItem.update({ where: { id: it.id }, data: { seeded: 'OK' } });
        this.seedFailures.delete(it.id);
        await ev('INFO', `🌱 ${it.name} — ajouté dans qBittorrent pour seeder sur Seeduction`);
      } catch (e: any) {
        this.seedFailures.set(it.id, { n: (failed?.n ?? 0) + 1, at: Date.now() });
        await ev('ERROR', `${it.name} — seed : ${e?.message ?? e}`);
      }
    }
  }

  // ------------------------------------------------------------------ test d'une source (tâche de fond : le résultat se lit par interrogation)

  private inspections = new Map<string, { status: 'running' | 'done' | 'error'; startedAt: number; result?: any; error?: string }>();

  /** Lance le test en arrière-plan : il peut durer (FTP lent) et un serveur web devant le site coupe les réponses trop longues (504). */
  // ------------------------------------------------------------------ langues manquantes

  private langFix: { status: 'idle' | 'running' | 'done' | 'error'; startedAt: number; total: number; done: number; fixed: number; assumed: number; unknown: number; message: string } =
    { status: 'idle', startedAt: 0, total: 0, done: 0, fixed: 0, assumed: 0, unknown: 0, message: '' };

  getLanguageFix() { return this.langFix; }

  /**
   * Cherche la langue des torrents importés automatiquement (staff et membres) qui n'en ont pas : d'abord avec leur nom et leur NFO déjà enregistré,
   * puis, pour ceux de l'import staff, en relisant le MediaInfo de la vidéo sur la seedbox (le .nfo de scène ne décrit souvent pas les pistes audio).
   * En dernier recours « FRENCH » devient VFF et « MULTi » MULTI.VFF (signalé dans le journal). Tourne en arrière-plan.
   */
  startLanguageFix() {
    if (this.langFix.status === 'running' && Date.now() - this.langFix.startedAt < 45 * 60_000) return { started: true };
    this.langFix = { status: 'running', startedAt: Date.now(), total: 0, done: 0, fixed: 0, assumed: 0, unknown: 0, message: 'Recherche en cours…' };
    void this.fixLanguagesNow()
      .then(() => { this.langFix.status = 'done'; this.langFix.message = `${this.langFix.fixed} langue(s) trouvée(s) dont ${this.langFix.assumed} supposée(s), ${this.langFix.unknown} toujours inconnue(s).`; })
      .catch((e: any) => { this.langFix.status = 'error'; this.langFix.message = String(e?.message ?? e).slice(0, 300); });
    return { started: true };
  }

  private async fixLanguagesNow() {
    const st = this.langFix;
    const [staffItems, memberItems] = await Promise.all([
      this.prisma.importItem.findMany({ where: { status: 'UPLOADED', torrentId: { not: null } }, select: { sourceId: true, key: true, torrentId: true } }),
      this.prisma.memberImportItem.findMany({ where: { status: 'UPLOADED', torrentId: { not: null } }, select: { torrentId: true } }),
    ]);
    const ids = [...new Set([...staffItems.map((i) => i.torrentId!), ...memberItems.map((i) => i.torrentId!)])];
    const empty: { id: string; name: string; nfoFile: { content: string } | null }[] = [];
    for (let i = 0; i < ids.length; i += 500) {
      empty.push(...(await this.prisma.torrent.findMany({ where: { id: { in: ids.slice(i, i + 500) }, OR: [{ language: null }, { language: '' }] }, select: { id: true, name: true, nfoFile: { select: { content: true } } } })));
    }
    st.total = empty.length;
    const stillEmpty = new Map<string, { name: string; nfo: string }>();
    const apply = async (torrentId: string, name: string, nfo: string, assume: boolean, extraNfo?: string) => {
      const meta = detectReleaseMeta(name, nfo, { assumeLanguage: assume });
      if (!meta.language) return false;
      await this.prisma.torrent.update({ where: { id: torrentId }, data: { language: meta.language, ...(extraNfo ? { nfoFile: { upsert: { create: { content: extraNfo }, update: { content: extraNfo } } } } : {}) } });
      st.fixed++;
      if (meta.languageAssumed) st.assumed++;
      return true;
    };
    // 1. nom + NFO déjà enregistré (aucun accès à la seedbox), sans rien supposer
    for (const t of empty) {
      if (await apply(t.id, t.name, t.nfoFile?.content ?? '', false)) st.done++;
      else stillEmpty.set(t.id, { name: t.name, nfo: t.nfoFile?.content ?? '' });
    }
    // 2. MediaInfo relu sur la seedbox, pour les torrents de l'import staff
    const bySource = new Map<string, { key: string; torrentId: string }[]>();
    for (const i of staffItems) if (stillEmpty.has(i.torrentId!)) bySource.set(i.sourceId, [...(bySource.get(i.sourceId) ?? []), { key: i.key, torrentId: i.torrentId! }]);
    const deadline = Date.now() + 30 * 60_000;
    for (const [sourceId, items] of bySource) {
      const src = await this.prisma.importSource.findUnique({ where: { id: sourceId } });
      if (!src) continue;
      const cfg = src.config as unknown as ImportConfig;
      if (!cfg.ftp) { await this.event(sourceId, 'WARN', 'Langues manquantes : aucun FTP configuré sur cette source, le MediaInfo ne peut pas être relu'); continue; }
      const secrets = openSecrets(src.secrets);
      const q = new Qbit(cfg.qbit.url, cfg.qbit.username, secrets.qbitPassword);
      let byHash: Map<string, QbitTorrent>;
      try { await q.login(); byHash = new Map((await q.completed({})).map((t) => [t.hash.toLowerCase(), t])); }
      catch (e: any) { await this.event(sourceId, 'WARN', `Langues manquantes : qBittorrent injoignable (${String(e?.message ?? e).slice(0, 120)})`); continue; }
      let missing = 0;
      for (const it of items) {
        if (Date.now() > deadline) break;
        const t = byHash.get(it.key.toLowerCase());
        const cur = stillEmpty.get(it.torrentId);
        if (!t || !cur) { missing++; continue; }
        try {
          const deep = await nfoFor(cfg, secrets, sourceId, t);
          const better = hasMediainfoAudio(deep) && !hasMediainfoAudio(cur.nfo) ? deep : undefined;
          if (await apply(it.torrentId, cur.name, deep, false, better)) { st.done++; stillEmpty.delete(it.torrentId); }
          else cur.nfo = deep;
        } catch (e: any) {
          if (e instanceof FtpConnectError) { await this.event(sourceId, 'WARN', `Langues manquantes : FTP injoignable (${String(e.message).slice(0, 120)})`); break; }
        }
      }
      if (missing) await this.event(sourceId, 'INFO', `Langues manquantes : ${missing} torrent(s) ne sont plus dans qBittorrent (relecture impossible)`);
    }
    // 3. dernier recours : « FRENCH » → VFF, « MULTi » → MULTI.VFF (signalé comme supposé)
    for (const [torrentId, cur] of [...stillEmpty]) if (await apply(torrentId, cur.name, cur.nfo, true)) { st.done++; stillEmpty.delete(torrentId); }
    st.unknown = stillEmpty.size;
    await this.event(null, 'INFO', `Langues manquantes : ${st.fixed} trouvée(s) sur ${st.total} torrent(s) sans langue (dont ${st.assumed} supposée(s) : « FRENCH » → VFF, « MULTi » → MULTI.VFF), ${st.unknown} toujours inconnue(s)`);
  }

  async startInspect(id: string) {
    if (!(await this.prisma.importSource.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Source introuvable');
    const cur = this.inspections.get(id);
    if (cur?.status === 'running' && Date.now() - cur.startedAt < 180_000) return { started: true };
    this.inspections.set(id, { status: 'running', startedAt: Date.now() });
    const deadline = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('le test a dépassé 2 minutes : le FTP ou qBittorrent répond trop lentement')), 120_000));
    void Promise.race([this.inspectNow(id), deadline])
      .then((result) => this.inspections.set(id, { status: 'done', startedAt: Date.now(), result }))
      .catch((e: any) => this.inspections.set(id, { status: 'error', startedAt: Date.now(), error: String(e?.message ?? e) }));
    return { started: true };
  }

  getInspect(id: string) {
    return this.inspections.get(id) ?? { status: 'none' as const };
  }

  /** Ce que la source contient et si le NFO de chaque release est trouvable, sans rien envoyer ni télécharger de vidéo. */
  private async inspectNow(id: string) {
    const src = await this.prisma.importSource.findUnique({ where: { id } });
    if (!src) throw new NotFoundException('Source introuvable');
    const cfg = src.config as unknown as ImportConfig;
    const secrets = openSecrets(src.secrets);
    const q = new Qbit(cfg.qbit.url, cfg.qbit.username, secrets.qbitPassword);
    let list: QbitTorrent[];
    try {
      await q.login();
      list = await this.listCompleted(q, cfg);
    } catch (e: any) {
      throw new Error(String(e?.message ?? e)); // message clair dans l'interface (mot de passe, adresse...)
    }
    const known = new Map((await this.prisma.importItem.findMany({ where: { sourceId: id } })).map((i) => [i.key, i.status]));
    const shown = list.slice(0, 6);
    const labels = await this.feedLabels(q, cfg, shown);
    const out: any[] = [];
    let ftpError: string | null = null; // si le FTP est en panne, on ne le réessaie pas pour chaque release
    for (const t of shown) {
      let source: 'NFO' | 'VIDEO' | 'NONE' = 'NONE', nfo = '', note = '';
      if (!cfg.ftp) note = 'aucun FTP configuré : le NFO ne peut pas être lu';
      else if (ftpError) note = ftpError;
      else {
        try {
          const r = await probeFor(cfg, secrets, id, t); source = r.source; nfo = r.nfo ?? '';
          if (source === 'VIDEO') note = 'pas de .nfo : le MediaInfo sera calculé sur le début de la vidéo à l\'import';
          // Ni le nom ni le .nfo ne disent la langue : on calcule le MediaInfo maintenant pour montrer la langue lue dans les pistes audio (ce que fera l'import).
          if (!detectReleaseMeta(t.name, nfo).language) {
            try {
              const full = await nfoFor(cfg, secrets, id, t);
              if (hasNfo(full)) { nfo = full; note = source === 'VIDEO' ? 'pas de .nfo : MediaInfo calculé sur le début de la vidéo (langue lue dans les pistes audio)' : 'le .nfo ne donne pas la langue : MediaInfo de la vidéo lu en plus'; }
              else if (source === 'VIDEO') nfo = '';
            } catch (e: any) { note = `MediaInfo non calculé : ${String(e?.message ?? e).slice(0, 120)}`; }
          }
        }
        catch (e: any) { note = String(e?.message ?? e); if (e instanceof FtpConnectError) ftpError = note; }
      }
      const meta = detectReleaseMeta(t.name, nfo, { assumeLanguage: true });
      // Langue introuvable malgré un NFO / MediaInfo : on montre les lignes qui parlent de langue pour comprendre pourquoi.
      const nfoHint = !meta.language && nfo ? nfo.split(/\r?\n/).filter((l) => /langu|audio|fran[cç]ais|french|\bvf[fqib2]\b|\bvo(?:st)?f?\b|qu[eé]b|canad/i.test(l)).slice(0, 6).map((l) => l.trim().slice(0, 110)) : [];
      const chosen = await this.chooseCategory(cfg, t, labels.get(t.hash) ?? '');
      out.push({
        name: t.name, size: t.size, qbitCategory: t.category, savePath: t.save_path, alreadyDone: known.get(t.hash) ?? null,
        nfo: source === 'NFO' && hasNfo(nfo) ? 'FOUND' : source === 'VIDEO' ? 'MEDIAINFO' : 'MISSING', note,
        language: meta.language ?? null, languageAssumed: !!meta.languageAssumed, resolution: meta.resolution ?? null, nfoHint,
        category: chosen?.name ?? null, categoryHow: chosen?.how ?? null, feedLabel: labels.get(t.hash) ?? null,
        fiche: chosen?.meta ? `${chosen.meta.title}${chosen.meta.year ? ` (${chosen.meta.year})` : ''}` : null,
      });
    }
    return { total: list.length, shown: out, ftp: cfg.ftp ? (ftpError ? { ok: false, message: ftpError } : { ok: true }) : null };
  }
}

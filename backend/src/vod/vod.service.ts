import { TorrentsService } from '../torrents/torrents.service';
import { normalizeQuebec } from '../common/utils/quebec';
import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { MetadataService } from '../metadata/metadata.service';
import { SettingsService } from '../settings/settings.service';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { randomBytes, randomInt } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { AdultService } from '../adult/adult.service';
import { StreamService } from '../stream/stream.service';
import { RecommendationsService } from '../torrents/recommendations.service';
import { EventPicksService } from '../torrents/event-picks.service';
import { groupKeyOf, releaseTitle } from '../torrents/group-key';
import { trendingRanking } from '../torrents/trending-source';
import { episodeRefOf, matchingFile, pickAlternatives, type Alternative, type EpisodeRef } from '../common/utils/vod-switch';
import { isFinished, numOf, seriesTitleOf, pickRelease } from '../common/utils/watch-progress';
import { VodLiveService } from './vod-live.service';
import { VOD_GRACE_MS } from '../common/utils/vod-event';
import { startedDuringOpening, vodDecision, type VodDecision } from '../common/utils/vod-gate';
import { openingNotice } from '../common/utils/vod-notice';
import { bestPerEpisode, episodeLabel, nextEpisode, parseEpisode, pickRecommended, qualityLabel, rankOptions, resolutionHeight, sourcesByEpisode, videoFiles, isDiscCopy, vodHealth, isTemporaryAccess, MIN_VIDEO_BYTES, VOD_REASON_LABELS, VOD_RULE_TEXT, type EpisodeSource, type StreamContext, type VodReason, vodStatusLine } from '../common/utils/vod';
import { audioLanguageNames, subtitleNames } from '../common/utils/language-names';
import { EpisodeInfoService } from './episode-info.service';
import { VodAdultService } from './vod-adult.service';
import { adultTitle, NOT_WATCHABLE_SLUG } from '../common/utils/adult-vod';
import { cleanGenres, countGenres, genreKey, canonicalGenres, type GenreCount } from '../common/utils/genres';
import { createMemo } from '../common/utils/memo';
import { loadPerms } from '../common/utils/family-perms';
import { ageLabel, isKidRelease, KID_AGE_LIMIT, KID_BANNED_WRITINGS, KID_GENRE_WRITINGS } from '../common/utils/kids';
import { letterIndex } from '../common/utils/letter-index';
import { HEARD_NAMES, heardLanguage, keepLanguage, languageBreak } from '../common/utils/series-language';
import { vodPlays } from '../common/utils/vod-plays';
import { newTitlesFor } from '../favorites/favorite-news';

/** Qui regarde : le profil actif (famille) et le compte (ratio, positions de lecture, droits). */
export interface VodViewer { userId: string; accountId: string; username: string; role: string; fam: boolean; adultPass?: string | null }

/** Ce qu'une liste montre : tout le catalogue SANS les catégories adultes (jamais mélangées), ou la section XXX (elles seules, après le NIP). */
type Scope = { xxx: false; hidden: string[]; kids?: boolean } | { xxx: true; only: string[]; kids?: false };

type Kind = 'FILM' | 'SERIE';
const PAIR_TTL_MS = 5 * 60_000;
const TOKEN_DAYS = 60;
const DEVICE_TTL_MS = 10 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans les caractères qu'on confond (0/O, 1/I/L)

/** Une catégorie de film ou de série (une sous-catégorie sans type propre hérite de celui de sa catégorie parente). */
const lower = (list: string[]) => list.map((g) => g.toLowerCase());
/** Section « Enfants » (même règle que isKidRelease) : genre familial ou jeunesse, ni horreur ni thriller, cote demandée et de moins de 13 ans. */
const KIDS_SQL = [
  Prisma.sql`EXISTS (SELECT 1 FROM unnest(t.genres) g WHERE lower(g) = ANY(${lower(KID_GENRE_WRITINGS)}::text[]))`,
  Prisma.sql`NOT EXISTS (SELECT 1 FROM unnest(t.genres) g WHERE lower(g) = ANY(${lower(KID_BANNED_WRITINGS)}::text[]))`,
  Prisma.sql`CASE WHEN t.metadata->>'minAge' ~ '^-?[0-9]+$' THEN (t.metadata->>'minAge')::int < ${KID_AGE_LIMIT} ELSE false END`,
];
const KIDS_REFUSAL = "Ce titre n'est pas offert à ce profil.";

const kindsWhere = (kinds: Kind[]) => ({ OR: [{ contentKind: { in: kinds } }, { contentKind: null, parent: { contentKind: { in: kinds } } }] });

/** Nom de fichier vidéo, côté base de données (même liste que VIDEO_FILE). */
const VIDEO_NAME_SQL = '\\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|wmv|flv|mpg|mpeg)$';
/** Copies de disque (ISO, BDMV, VIDEO_TS), côté base de données : voir `isDiscCopy`. */
const BDMV_SQL = '(^|[/\\\\])BDMV[/\\\\]';
const DISC_SQL = '\\.iso$|(^|[/\\\\])(BDMV|VIDEO_TS)[/\\\\]';
/** Indice rapide sur la liste entière : les fichiers ne sont examinés un à un que si elle évoque un disque. */
const DISC_HINT_SQL = '\\.iso"|BDMV|VIDEO_TS';
const DISC_REFUSAL = "Ce titre est une copie de disque (ISO ou BDMV) : il ne se lit pas dans l'application. Télécharge-le depuis le site.";

const CARD_SELECT = {
  id: true, name: true, coverImage: true, year: true, resolution: true, language: true, seeders: true, season: true, episode: true, size: true, createdAt: true,
  metaSource: true, metaExternalId: true, metadata: true,
  category: { select: { slug: true, contentKind: true, parent: { select: { contentKind: true } } } },
} as const;

const DETAIL_SELECT = { ...CARD_SELECT, fileList: true, subtitles: true, hdr: true, audio: true, containerFormat: true, genres: true, categoryId: true, source: true, codec: true, releaseGroup: true, durationMinutes: true } as const;
/** Les releases d'un contenu sans leurs métadonnées complètes (lourdes) : seul le titre affiché les porte. */
const DETAIL_ROWS = { ...DETAIL_SELECT, metadata: false } as const;

/** Titre trié sans article (« Le », « The »...), pour l'ordre alphabétique et A–Z. */
const SORT_NAME = Prisma.sql`regexp_replace(lower(COALESCE(g.mtitle, regexp_replace(g.name, '[._]+', ' ', 'g'))), '^(le |la |les |l''|the |un |une |des |a |an )', '')`;
const letterSql = (e: Prisma.Sql) => Prisma.sql`translate(upper(left(${e}, 1)), 'ÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ', 'AAAEEEEIIOOUUUC')`;
const ORDERS: Record<string, Prisma.Sql> = {
  new: Prisma.sql`x.newest DESC`,
  seeders: Prisma.sql`x.seeders DESC, x.newest DESC`,
  name: Prisma.sql`x.sname ASC, x.id ASC`, // l'id départage : la bande A–Z compte sur le même ordre d'une page à l'autre
  year: Prisma.sql`x.year DESC NULLS LAST, x.seeders DESC`,
  year_asc: Prisma.sql`x.year ASC NULLS LAST, x.name ASC`,
  rating: Prisma.sql`x.rating DESC NULLS LAST, x.seeders DESC`,
};

interface CardRow {
  id: string; name: string; cover: string | null; year: number | null; resolution: string | null; seeders: number; createdAt: Date; genres: string[] | null; st: string | null;
  kind: string; mtitle: string | null; overview: string | null; backdrop: string | null; rating: number | null; cid: string | null; cname: string | null; grp: string; versions: number; newest: Date; sname: string;
}
type BrowseQuery = { kind?: string; genre?: string; sort?: string; letter?: string; q?: string; quebec?: string; studio?: string; page?: string | number; size?: string | number };
interface CardOpts { studio?: string; kinds?: Kind[]; sort?: string; genre?: string; q?: string; letter?: string; saga?: string; ids?: string[]; limit?: number; offset?: number }

export interface VodRail {
  id: string;
  title: string;
  items: VodItem[];
  /** « Tout voir » : les critères de la liste complète. */
  more?: { kind?: string; genre?: string; sort?: string; sagas?: boolean };
  /** « top10 » : rangée numérotée de 1 à 10, façon palmarès. */
  style?: 'top10';
}

const shortText = (s: string | null | undefined, max = 220) => { const t = (s ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t || undefined; };

export interface VodItem {
  id: string;
  /** « saga » : une collection de films (l'id est celui de la collection) ; sinon un film ou une série. */
  type?: 'title' | 'saga';
  genres?: string[];
  synopsis?: string;
  title: string;
  subtitle?: string;
  year?: number | null;
  kind?: 'film' | 'serie';
  cover: string | null;
  seeders?: number;
  health?: string;
  quality?: string | null;
  versions?: number;
  percent?: number | null;
  /** Section XXX. */
  adult?: boolean;
  /** Lecture directe (« Reprendre », « Épisode suivant ») : sinon, on ouvre la fiche. */
  play?: { torrentId: string; fileIndex: number };
  /** « Reprendre la lecture » : image large, repère d'épisode (S1:E3) et minutes restantes. */
  backdrop?: string | null;
  epLabel?: string | null;
  remainingMin?: number | null;
  /** Déjà vu (jusqu'au bout) par ce profil : l'application met un crochet sur l'affiche. */
  seen?: boolean;
}

/** Comment un nom de release se réduit à son contenu (sans l'année ni le numéro d'épisode), quand le titre n'a pas de fiche : même règle que le regroupement du catalogue. */
const GROUP_NAME_RE = '([._ ](19|20)[0-9]{2}|[._ ]s[0-9]{1,2}(e[0-9]{1,3})?)([._ ].*)?$';

/** Vu jusqu'au bout : 90 % de la durée (générique compris) ou dans les 30 dernières secondes. */
export const watchedThrough = (p: { positionSeconds: number; durationSeconds: number | null }): boolean =>
  !!p.durationSeconds && p.durationSeconds > 0 && (p.positionSeconds >= p.durationSeconds - 30 || p.positionSeconds / p.durationSeconds >= 0.9);

/**
 * Une série est « vue » quand chacun des épisodes que le catalogue connaît (`all`, clés « saison x épisode ») a été vu jusqu'au bout (`done`).
 * Un torrent sans numéro d'épisode (pack) ne permet pas de le dire (`unknown`) : pas de coche.
 */
export const seriesSeen = (all: Set<string>, unknown: boolean, done: Set<string>): boolean => !unknown && all.size > 0 && [...all].every((k) => done.has(k));

const kindOf = (row: any): 'film' | 'serie' => ((row.category?.contentKind ?? row.category?.parent?.contentKind) === 'SERIE' ? 'serie' : 'film');
const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const metaOf = (row: any) => (row.metadata && typeof row.metadata === 'object' ? (row.metadata as any) : {});
const titleOf = (row: any): string => {
  const main = metaOf(row)?.titles?.[0]?.title;
  if (typeof main === 'string' && main.trim()) return main.trim();
  return kindOf(row) === 'serie' ? seriesTitleOf(row.name) || releaseTitle(row.name) : releaseTitle(row.name);
};
/** « enfants », « enfants-film », « enfants-serie » : l'onglet Enfants et ses listes. */
const kidsKind = (kind?: string): { kids: boolean; type: string } => {
  const m = /^enfants(?:-(film|serie))?$/.exec(String(kind ?? ''));
  return m ? { kids: true, type: m[1] ?? '' } : { kids: false, type: String(kind ?? '') };
};
const percentOf = (pos: number, dur: number | null) => (dur && dur > 0 ? Math.min(99, Math.round((pos / dur) * 100)) : null);
const remainingOf = (pos: number, dur: number | null) => (dur && dur > 0 ? Math.max(1, Math.round((dur - pos) / 60)) : null);

/**
 * « Seeduction TV » : le catalogue de l'application Android (accueil en rails, recherche, fiche, lecture). Réservé aux donateurs, fondateurs et uploaders (voir common/utils/vod.ts).
 * Le catalogue est celui du site : films et séries approuvés qui ont au moins un seeder. Rien n'est « maison » : la disponibilité d'un titre est son nombre de seeders.
 */
@Injectable()
export class VodService {
  private pairings = new Map<string, { viewer: VodViewer; expiresAt: number }>();
  /** Connexion d'une télé ou d'une box : la télé affiche un code, le membre le saisit sur le site ; la télé le découvre en interrogeant le serveur. */
  private devices = new Map<string, { userCode: string; expiresAt: number; viewer?: VodViewer }>();

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private adult: AdultService,
    private streams: StreamService,
    private recommendations: RecommendationsService,
    private live: VodLiveService,
    private episodeInfo: EpisodeInfoService,
    private metadata: MetadataService,
    private gate: VodAdultService,
    private settings: SettingsService,
    private torrents: TorrentsService, private eventPicks: EventPicksService) {}

  private genreMemo = createMemo(60_000, 12);

  /** Le compte a-t-il (encore) droit au catalogue, et pourquoi (ou pourquoi pas) ? Vérifié à chaque appel : un don qui expire coupe l'accès. */
  private async decision(accountId: string): Promise<VodDecision> {
    const u = await this.prisma.user.findUnique({ where: { id: accountId }, select: { id: true, role: true, founderAt: true, donorUntil: true, status: true, deletedAt: true, uploaded: true, downloaded: true, minRatio: true } });
    if (!u || u.status === 'BANNED' || u.deletedAt) return { reason: null, blocked: null, phase: 'closed', opening: null };
    return vodDecision(this.prisma, u);
  }

  async access(accountId: string): Promise<VodReason | null> {
    return (await this.decision(accountId)).reason;
  }

  private refusal(d: VodDecision): string {
    return d.blocked ? `Seeduction TV est ouvert à tous (${d.opening?.name}), mais pas à ton compte pour le moment : ${d.blocked}` : VOD_RULE_TEXT;
  }

  async assertAccess(accountId: string): Promise<VodReason> {
    const d = await this.decision(accountId);
    if (!d.reason) throw new ForbiddenException(this.refusal(d));
    return d.reason;
  }

  /** Fin prévue de ce qui donne accès temporairement : la fin de l'ouverture, ou du délai pour finir. */
  private openingUntil(d: VodDecision): Date | null {
    if (!d.opening) return null;
    if (d.phase === 'grace') return new Date(Date.parse((d.opening.closedAt ?? d.opening.until)!) + VOD_GRACE_MS);
    return d.opening.until ? new Date(d.opening.until) : null;
  }

  async status(accountId: string) {
    const d = await this.decision(accountId);
    const reason = d.reason;
    const label = !reason ? null : isTemporaryAccess(reason) ? `${VOD_REASON_LABELS[reason]} : ${d.opening!.name}` : VOD_REASON_LABELS[reason];
    return { eligible: !!reason, reason, label, rule: d.blocked ? this.refusal(d) : VOD_RULE_TEXT, blocked: d.blocked, until: isTemporaryAccess(reason) ? this.openingUntil(d) : null, appUsed: reason ? await this.appUsed(accountId) : null, promo: await this.promo().catch(() => null) };
  }

  /** Ce compte (ou un de ses profils) s'est-il déjà servi de l'application Android ? Un appareil connecté ou une lecture faite depuis l'application. Sert au bandeau qui invite à l'essayer. */
  private async appUsed(accountId: string): Promise<boolean> {
    try {
      const profiles = await this.prisma.user.findMany({ where: { parentId: accountId }, select: { id: true } });
      const ids = [accountId, ...profiles.map((p) => p.id)];
      const [device, use] = await Promise.all([
        this.prisma.vodDevice.findFirst({ where: { userId: accountId }, select: { id: true } }),
        this.prisma.playerUse.findFirst({ where: { userId: { in: ids }, platform: 'ANDROID' }, select: { id: true } }),
      ]);
      return !!(device || use);
    } catch { return true; } // dans le doute, on n'insiste pas
  }

  /** Ce que l'application demande, même sans droit au catalogue, pour prévenir quand il s'ouvre à tous. */
  async openingFor(accountId: string) {
    const d = await this.decision(accountId);
    const state = await this.settings.freeleechState().catch(() => null);
    return openingNotice(d, state?.upcoming?.[0]?.startsAt ?? null);
  }

  private promoCache: { at: number; value: { movies: number; series: number; fresh: number; hoursWeek: number; covers: string[] } } | null = null;

  /** Les chiffres de la promo (visibles aussi des membres qui n'ont pas encore accès) : titres disponibles, nouveautés de la semaine, heures regardées, une mosaïque d'affiches. Gardés 10 minutes. */
  async promo() {
    if (!this.promoCache || Date.now() - this.promoCache.at > 10 * 60_000) {
      const [counts, covers, hoursWeek] = await Promise.all([
        this.prisma.$queryRaw<{ kind: string; n: number; fresh: number }[]>(Prisma.sql`
          SELECT kind, COUNT(DISTINCT grp)::int AS n, (COUNT(DISTINCT grp) FILTER (WHERE fresh))::int AS fresh FROM (
            SELECT COALESCE(c."contentKind", pc."contentKind")::text AS kind,
              COALESCE(NULLIF(t."metaSource", '') || ':' || NULLIF(t."metaExternalId", ''), regexp_replace(lower(t.name), '([._ ](19|20)[0-9]{2}|[._ ]s[0-9]{1,2}(e[0-9]{1,3})?)([._ ].*)?$', '')) AS grp,
              t."createdAt" > now() - interval '7 days' AS fresh
            FROM "Torrent" t JOIN "Category" c ON c.id = t."categoryId" LEFT JOIN "Category" pc ON pc.id = c."parentId"
            WHERE t.status = 'APPROVED' AND t.seeders >= 1 AND COALESCE(c."contentKind", pc."contentKind")::text IN ('FILM', 'SERIE') AND c.adult = false AND COALESCE(pc.adult, false) = false
          ) z GROUP BY kind`),
        this.prisma.$queryRaw<{ cover: string }[]>(Prisma.sql`
          SELECT t."coverImage" AS cover FROM "Torrent" t JOIN "Category" c ON c.id = t."categoryId" LEFT JOIN "Category" pc ON pc.id = c."parentId"
          WHERE t.status = 'APPROVED' AND t.seeders >= 2 AND t."coverImage" IS NOT NULL AND COALESCE(c."contentKind", pc."contentKind")::text IN ('FILM', 'SERIE') AND c.adult = false AND COALESCE(pc.adult, false) = false
          ORDER BY t.seeders DESC, t."createdAt" DESC LIMIT 90`),
        this.live.hoursThisWeek(),
      ]);
      const n = (k: string) => counts.find((c) => c.kind === k);
      this.promoCache = { at: Date.now(), value: { movies: n('FILM')?.n ?? 0, series: n('SERIE')?.n ?? 0, fresh: (n('FILM')?.fresh ?? 0) + (n('SERIE')?.fresh ?? 0), hoursWeek, covers: [...new Set(covers.map((c) => c.cover))].slice(0, 36) } };
    }
    return { ...this.promoCache.value, watchingNow: this.live.watchingNow() };
  }

  /** La session de l'application pour le compte connecté (60 jours) : sert après une connexion par identifiant et mot de passe. */
  session(viewer: VodViewer) {
    return this.issueToken(viewer);
  }

  /** Code d'association (5 minutes, une seule fois) affiché sur le site : l'application l'échange contre sa propre session, sans jamais demander le mot de passe. */
  async pair(viewer: VodViewer) {
    await this.assertAccess(viewer.accountId);
    const now = Date.now();
    for (const [k, v] of this.pairings) if (v.expiresAt < now) this.pairings.delete(k);
    if (this.pairings.size > 2000) this.pairings.clear();
    let code = '';
    do { code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(''); } while (this.pairings.has(code));
    this.pairings.set(code, { viewer, expiresAt: now + PAIR_TTL_MS });
    return { code, link: `seeduction://vod/${code}`, expiresInSeconds: PAIR_TTL_MS / 1000 };
  }

  async exchange(rawCode: string) {
    const code = String(rawCode ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const hit = this.pairings.get(code);
    if (!hit || hit.expiresAt < Date.now()) throw new UnauthorizedException("Code d'association invalide ou expiré : génère-en un nouveau sur le site (page Lecteur).");
    this.pairings.delete(code);
    return this.issueToken(hit.viewer);
  }

  /** La session de l'application pour ce profil (60 jours). L'accès est revérifié ici et à chaque appel. */
  private async issueToken(v: VodViewer) {
    await this.assertAccess(v.accountId);
    const payload = { sub: v.userId, username: v.username, role: v.role, ...(v.accountId !== v.userId ? { acct: v.accountId } : {}), ...(v.fam ? { fam: true } : {}) };
    const accessToken = this.jwt.sign(payload, { expiresIn: `${TOKEN_DAYS}d` });
    return { accessToken, username: v.username, expiresAt: new Date(Date.now() + TOKEN_DAYS * 86_400_000).toISOString() };
  }

  /** Une télé ou une box demande un code à afficher (le membre n'a rien à saisir sur la télécommande). Public : le code secret `deviceCode` ne quitte pas l'appareil. */
  deviceStart() {
    const now = Date.now();
    for (const [k, v] of this.devices) if (v.expiresAt < now) this.devices.delete(k);
    if (this.devices.size > 2000) this.devices.clear();
    const taken = new Set([...this.devices.values()].map((d) => d.userCode));
    let userCode = '';
    do { userCode = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(''); } while (taken.has(userCode));
    const deviceCode = randomBytes(24).toString('hex');
    this.devices.set(deviceCode, { userCode, expiresAt: now + DEVICE_TTL_MS });
    return { deviceCode, userCode, expiresInSeconds: DEVICE_TTL_MS / 1000, intervalSeconds: 3 };
  }

  /** Le membre (connecté au site) saisit le code affiché sur la télé : cet appareil reçoit sa session au prochain appel. */
  async deviceApprove(viewer: VodViewer, rawCode: string) {
    await this.assertAccess(viewer.accountId);
    const code = String(rawCode ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const hit = [...this.devices.entries()].find(([, d]) => d.userCode === code && d.expiresAt > Date.now());
    if (!code || !hit) throw new NotFoundException("Code inconnu ou expiré : vérifie celui qui s'affiche sur la télé (il change toutes les 10 minutes).");
    hit[1].viewer = viewer;
    return { ok: true };
  }

  /** La télé demande si le code a été saisi : « pending » tant que non, puis la session (une seule fois). */
  async devicePoll(deviceCode: string) {
    const d = this.devices.get(String(deviceCode ?? ''));
    if (!d || d.expiresAt < Date.now()) { if (d) this.devices.delete(String(deviceCode)); throw new GoneException('Code expiré : relance la connexion sur la télé.'); }
    if (!d.viewer) return { status: 'pending' };
    this.devices.delete(String(deviceCode));
    return { status: 'approved', ...(await this.issueToken(d.viewer)) };
  }

  /** Le catalogue ordinaire : les catégories adultes n'y apparaissent JAMAIS, même pour qui a activé le contenu adulte (elles ont leur section). */
  private async publicScope(kids = false): Promise<Scope> {
    return { xxx: false, hidden: await this.adult.adultCategoryIds(), ...(kids ? { kids: true } : {}) };
  }

  /** Profil famille « contenu pour enfants seulement » (réglé sur le site par le profil principal). */
  private async isKid(viewer: VodViewer): Promise<boolean> {
    return viewer.userId !== viewer.accountId && (await loadPerms(this.prisma, viewer.userId)).kids;
  }

  /** Le catalogue tel que ce profil le voit ; `wantKids` : l'onglet Enfants, pour n'importe qui. */
  private async scopeFor(viewer: VodViewer, wantKids = false): Promise<Scope> {
    return this.publicScope(wantKids || (await this.isKid(viewer)));
  }

  /** La section XXX : seulement si le membre l'a activée sur le site et que l'appareil a passé le NIP. */
  private async xxxScope(viewer: VodViewer): Promise<Scope> {
    if (await this.isKid(viewer)) throw new NotFoundException(KIDS_REFUSAL); // jamais 401 ni 403 : l'application se déconnecterait
    await this.gate.assertOpen(viewer.userId, viewer.adultPass);
    return { xxx: true, only: await this.adult.adultCategoryIds() };
  }

  // ------------------------------------------------------------------ catalogue (requêtes groupées par contenu)

  /**
   * Une ligne par contenu (même fiche de métadonnées, sinon même titre) : la release la mieux seedée le représente, `versions` compte les releases disponibles.
   * Écrit en SQL pour ne pas charger les métadonnées complètes (distribution, galerie...) de centaines de torrents à chaque écran.
   */
  private baseSql(scope: Scope, kinds: Kind[], baseExtra: Prisma.Sql[] = []) {
    const conds: Prisma.Sql[] = [Prisma.sql`t.status = 'APPROVED'`, Prisma.sql`t.seeders >= 1`, ...baseExtra];
    const files = Prisma.sql`jsonb_array_elements(CASE WHEN jsonb_typeof(t."fileList") = 'array' THEN t."fileList" ELSE '[]'::jsonb END) f`;
    // Un fichier vidéo qui se lit : ni un échantillon trop petit, ni un morceau de Blu-ray (BDMV).
    const readable = Prisma.sql`EXISTS (SELECT 1 FROM ${files}
        WHERE COALESCE(f->>'path', f->>'name') ~* ${VIDEO_NAME_SQL} AND COALESCE(f->>'path', f->>'name') !~* ${BDMV_SQL} AND (CASE WHEN f->>'size' ~ '^[0-9]+$' THEN (f->>'size')::numeric ELSE ${MIN_VIDEO_BYTES} END) >= ${MIN_VIDEO_BYTES})`;
    if (scope.xxx) {
      // Seulement ce qui se regarde : les images, jeux et livres adultes restent sur le site.
      conds.push(Prisma.sql`t."categoryId" = ANY(${scope.only}::text[])`);
      conds.push(Prisma.sql`NOT (lower(c.slug) ~ ${NOT_WATCHABLE_SLUG})`);
      conds.push(readable);
    } else {
      conds.push(Prisma.sql`COALESCE(c."contentKind", pc."contentKind")::text IN (${Prisma.join(kinds)})`);
      // Les copies de disque (ISO, BDMV) restent sur le site : l'application ne peut pas les lire.
      conds.push(Prisma.sql`(CASE WHEN t."fileList"::text ~* ${DISC_HINT_SQL} THEN NOT EXISTS (SELECT 1 FROM ${files} WHERE COALESCE(f->>'path', f->>'name') ~* ${DISC_SQL}) OR ${readable} ELSE TRUE END)`);
      if (scope.hidden.length) conds.push(Prisma.sql`NOT (t."categoryId" = ANY(${scope.hidden}::text[]))`);
      if (scope.kids) conds.push(...KIDS_SQL);
    }
    // Une vidéo adulte sans fiche reste seule : regrouper sur le nom fondrait des scènes différentes d'un même studio.
    const sameContent = scope.xxx ? Prisma.sql`t.id` : Prisma.sql`regexp_replace(lower(t.name), '([._ ](19|20)[0-9]{2}|[._ ]s[0-9]{1,2}(e[0-9]{1,3})?)([._ ].*)?$', '')`;
    return Prisma.sql`
      SELECT t.id, t.name, t."coverImage" AS cover, t.year, t.resolution, t.seeders, t."createdAt", t.genres, t."searchTitles" AS st,
        ${scope.xxx ? Prisma.sql`'FILM'::text` : Prisma.sql`COALESCE(c."contentKind", pc."contentKind")::text`} AS kind,
        t.metadata->'titles'->0->>'title' AS mtitle, t.metadata->>'overview' AS overview, t.metadata->>'backdrop' AS backdrop,
        CASE WHEN t.metadata->>'rating' ~ '^[0-9]+(\\.[0-9]+)?$' THEN (t.metadata->>'rating')::numeric END AS rating,
        t.metadata->'collection'->>'id' AS cid, t.metadata->'collection'->>'name' AS cname,
        COALESCE(NULLIF(t."metaSource", '') || ':' || NULLIF(t."metaExternalId", ''), ${sameContent}) AS grp
      FROM "Torrent" t JOIN "Category" c ON c.id = t."categoryId" LEFT JOIN "Category" pc ON pc.id = c."parentId"
      WHERE ${Prisma.join(conds, ' AND ')}`;
  }

  private groupedSql(scope: Scope, kinds: Kind[], extra: Prisma.Sql[] = [], baseExtra: Prisma.Sql[] = []) {
    const base = this.baseSql(scope, kinds, baseExtra);
    const grouped = Prisma.sql`
      SELECT g.*, ${SORT_NAME} AS sname FROM (
        SELECT DISTINCT ON (b.grp) b.*, COUNT(*) OVER (PARTITION BY b.grp)::int AS versions, MAX(b."createdAt") OVER (PARTITION BY b.grp) AS newest
        FROM (${base}) b ORDER BY b.grp, b.seeders DESC, b."createdAt" DESC
      ) g`;
    return extra.length ? Prisma.sql`SELECT * FROM (${grouped}) h WHERE ${Prisma.join(extra, ' AND ')}` : grouped;
  }

  private async rows(sql: Prisma.Sql, order: Prisma.Sql, limit: number, offset = 0): Promise<CardRow[]> {
    return this.prisma.$queryRaw<CardRow[]>(Prisma.sql`SELECT * FROM (${sql}) x ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`);
  }

  private card(r: CardRow, xxx = false): VodItem {
    const kind = r.kind === 'SERIE' ? 'serie' : 'film';
    const title = r.mtitle?.trim() || (xxx ? adultTitle(r.name) : kind === 'serie' ? seriesTitleOf(r.name) || releaseTitle(r.name) : releaseTitle(r.name));
    return {
      id: r.id, title, year: r.year ?? null, kind, cover: r.cover ?? null, seeders: r.seeders, health: vodHealth(r.seeders), quality: r.resolution ?? null,
      versions: r.versions, genres: cleanGenres(r.genres, 3), backdrop: r.backdrop ?? null, synopsis: shortText(r.overview), ...(xxx ? { adult: true } : {}),
    };
  }

  /**
   * « Déjà vu » : met `seen` sur les titres que ce profil a terminés. Film : une de ses versions vue jusqu'au bout. Série : tous ses épisodes connus (voir seriesSeen).
   * Une erreur ici ne casse jamais la liste : rien n'est coché.
   */
  async markSeen(viewer: VodViewer, lists: VodItem[][], xxx = false): Promise<void> {
    try {
      const items = lists.flat().filter((i) => i && i.type !== 'saga' && !i.play && i.id);
      if (!items.length) return;
      const positions = await this.prisma.playbackPosition.findMany({ where: { userId: viewer.userId, positionSeconds: { gt: 60 } }, select: { torrentId: true, positionSeconds: true, durationSeconds: true } });
      const done = positions.filter(watchedThrough);
      if (!done.length) return;
      const grp = xxx ? Prisma.sql`t.id` : Prisma.sql`COALESCE(NULLIF(t."metaSource", '') || ':' || NULLIF(t."metaExternalId", ''), regexp_replace(lower(t.name), ${GROUP_NAME_RE}, ''))`;
      const ids = [...new Set([...items.map((i) => i.id), ...done.map((p) => p.torrentId)])];
      const rows = await this.prisma.$queryRaw<{ id: string; grp: string; season: string | null; episode: string | null; name: string }[]>(Prisma.sql`
        SELECT t.id, ${grp} AS grp, t.season, t.episode, t.name FROM "Torrent" t WHERE t.id = ANY(${ids}::text[])`);
      const info = new Map(rows.map((r) => [r.id, r]));
      const doneGroups = new Set(done.map((p) => info.get(p.torrentId)?.grp).filter((g): g is string => !!g));
      const candidates = items.filter((i) => { const g = info.get(i.id)?.grp; return !!g && doneGroups.has(g); });
      if (!candidates.length) return;
      const keyOf = (r: { season: string | null; episode: string | null; name: string }): string | null => {
        const sn = numOf(r.season), ep = numOf(r.episode);
        const e = sn != null && ep != null ? { season: sn, episode: ep } : parseEpisode(r.name);
        return e ? `${e.season}x${e.episode}` : null;
      };
      const seriesGroups = [...new Set(candidates.filter((i) => i.kind === 'serie').map((i) => info.get(i.id)!.grp))];
      const episodes = new Map<string, { all: Set<string>; unknown: boolean }>();
      if (seriesGroups.length) {
        const eps = await this.prisma.$queryRaw<{ grp: string; season: string | null; episode: string | null; name: string }[]>(Prisma.sql`
          SELECT z.grp, z.season, z.episode, z.name FROM (SELECT t.season, t.episode, t.name, ${grp} AS grp FROM "Torrent" t WHERE t.status = 'APPROVED' AND t.seeders >= 1) z WHERE z.grp = ANY(${seriesGroups}::text[])`);
        for (const r of eps) {
          const e = episodes.get(r.grp) ?? { all: new Set<string>(), unknown: false };
          const k = keyOf(r);
          if (k) e.all.add(k); else e.unknown = true;
          episodes.set(r.grp, e);
        }
      }
      const doneKeys = new Map<string, Set<string>>();
      for (const p of done) {
        const r = info.get(p.torrentId);
        const k = r ? keyOf(r) : null;
        if (!r || !k) continue;
        (doneKeys.get(r.grp) ?? doneKeys.set(r.grp, new Set()).get(r.grp)!).add(k);
      }
      for (const i of candidates) {
        const g = info.get(i.id)!.grp;
        if (i.kind === 'serie') { const e = episodes.get(g); if (e && seriesSeen(e.all, e.unknown, doneKeys.get(g) ?? new Set())) i.seen = true; }
        else i.seen = true;
      }
    } catch { /* la coche est un confort : jamais d'erreur pour elle */ }
  }

  private async cardsOf(scope: Scope, opts: CardOpts): Promise<{ rows: CardRow[]; items: VodItem[] }> {
    const kinds = opts.kinds ?? ['FILM', 'SERIE'];
    const order = ORDERS[opts.sort ?? 'new'] ?? ORDERS.new;
    const rows = await this.rows(await this.filteredSql(scope, kinds, opts), order, opts.limit ?? 20, opts.offset ?? 0);
    return { rows, items: rows.map((r) => this.card(r, scope.xxx)) };
  }

  /** La liste (une ligne par titre) après tous les filtres : la même pour les pages et pour la bande A–Z. */
  private async filteredSql(scope: Scope, kinds: Kind[], opts: CardOpts) {
    const base: Prisma.Sql[] = [];
    if (opts.ids) base.push(Prisma.sql`t.id = ANY(${opts.ids}::text[])`);
    if (opts.saga) base.push(Prisma.sql`t.metadata->'collection'->>'id' = ${opts.saga}`);
    if (opts.studio) base.push(Prisma.sql`EXISTS (SELECT 1 FROM "TorrentEntity" te JOIN "Entity" e ON e.id = te."entityId" WHERE te."torrentId" = t.id AND te.role = 'STUDIO' AND lower(e.name) = lower(${opts.studio}))`);
    const post: Prisma.Sql[] = [];
    if (opts.genre) {
      // Un contenu appartient à un genre dès qu'une de ses releases le porte, quelle qu'en soit l'écriture : la liste contient exactement ce que le menu compte.
      const wanted = canonicalGenres(opts.genre).map(genreKey);
      const variants = (await this.genreIndex(scope, kinds)).filter((g) => wanted.includes(genreKey(g.name))).flatMap((g) => g.variants);
      post.push(Prisma.sql`h.grp IN (SELECT z.grp FROM (${this.baseSql(scope, kinds)}) z WHERE z.genres && ${variants.length ? variants : [opts.genre]}::text[])`);
    }
    if (opts.letter) post.push(opts.letter === '#' ? Prisma.sql`NOT (${letterSql(Prisma.sql`h.sname`)} ~ '^[A-Z]$')` : Prisma.sql`${letterSql(Prisma.sql`h.sname`)} = ${opts.letter.toUpperCase().slice(0, 1)}`);
    if (opts.q) {
      const like = '%' + opts.q.replace(/[\\%_]/g, (c) => '\\' + c) + '%', dotted = '%' + opts.q.replace(/[\\%_]/g, (c) => '\\' + c).replace(/\s+/g, '.') + '%';
      post.push(Prisma.sql`(h.name ILIKE ${like} OR h.name ILIKE ${dotted} OR h.mtitle ILIKE ${like} OR h.st ILIKE ${like})`);
    }
    return this.groupedSql(scope, kinds, post, base);
  }

  /** Les genres unifiés et leur nombre de contenus (calcul gardé une minute : le menu et la liste d'un genre s'en servent). */
  private genreIndex(scope: Scope, kinds: Kind[], quebecIds?: string[]): Promise<GenreCount[]> {
    const only = quebecIds ? [Prisma.sql`t.id = ANY(${quebecIds}::text[])`] : [];
    return this.genreMemo.get(`${scope.xxx}:${!!scope.kids}:${kinds.join(',')}${quebecIds ? ':qc' : ''}`, async () => countGenres(await this.prisma.$queryRaw<{ grp: string; genres: string[] | null }[]>(Prisma.sql`
      SELECT z.grp, z.genres FROM (${this.baseSql(scope, kinds, only)}) z WHERE cardinality(z.genres) > 0`)));
  }

  /** Les genres disponibles (au moins un seeder), avec le nombre de contenus. */
  async genres(viewer: VodViewer, kind?: string, quebec?: string) {
    await this.assertAccess(viewer.accountId);
    const { kids, type } = kidsKind(kind);
    const scope = kind === 'xxx' ? await this.xxxScope(viewer) : await this.scopeFor(viewer, kids);
    const kinds: Kind[] = type === 'film' ? ['FILM'] : type === 'serie' ? ['SERIE'] : ['FILM', 'SERIE'];
    const only = normalizeQuebec(quebec) && kind !== 'xxx' ? await this.torrents.quebecProductionIds() : undefined;
    return { genres: (await this.genreIndex(scope, kinds, only)).slice(0, 60).map(({ name, n }) => ({ name, n })) };
  }

  /** Les studios de la section XXX (après le NIP), avec leur nombre de titres qu'on peut regarder ; un même nom venu de deux sources ne compte qu'une fois. */
  async studios(viewer: VodViewer) {
    await this.assertAccess(viewer.accountId);
    const scope = await this.xxxScope(viewer);
    const studios = await this.prisma.$queryRaw<{ name: string; n: number }[]>(Prisma.sql`
      SELECT MIN(e.name) AS name, COUNT(DISTINCT s.grp)::int AS n
      FROM (${this.baseSql(scope, ['FILM', 'SERIE'])}) s
      JOIN "TorrentEntity" te ON te."torrentId" = s.id AND te.role = 'STUDIO'
      JOIN "Entity" e ON e.id = te."entityId"
      GROUP BY lower(e.name) ORDER BY lower(e.name) LIMIT 500`);
    return { studios };
  }

  private async sagaItems(scope: Scope, limit = 40): Promise<VodItem[]> {
    const grouped = this.groupedSql(scope, ['FILM'], [Prisma.sql`h.cid IS NOT NULL`]);
    const rows = await this.prisma.$queryRaw<{ cid: string; cname: string; n: number; cover: string | null; seeders: number }[]>(Prisma.sql`
      SELECT cid, MIN(cname) AS cname, COUNT(*)::int AS n, (array_agg(cover ORDER BY year ASC NULLS LAST))[1] AS cover, MAX(seeders)::int AS seeders
      FROM (${grouped}) s GROUP BY cid HAVING COUNT(*) >= 2 ORDER BY MAX(seeders) DESC, COUNT(*) DESC LIMIT ${limit}`);
    return rows.map((r) => ({ id: r.cid, type: 'saga' as const, title: String(r.cname).replace(/\s*[-–:]?\s*(saga|collection)\s*$/i, '') || r.cname, subtitle: `${r.n} films`, cover: r.cover, seeders: r.seeders, health: vodHealth(r.seeders), versions: r.n }));
  }

  async sagas(viewer: VodViewer) {
    await this.assertAccess(viewer.accountId);
    return { items: await this.sagaItems(await this.scopeFor(viewer), 80) };
  }

  /** Les films d'une saga disponibles sur le site, dans l'ordre de sortie. */
  async saga(viewer: VodViewer, id: string) {
    await this.assertAccess(viewer.accountId);
    const { rows, items } = await this.cardsOf(await this.scopeFor(viewer), { kinds: ['FILM'], saga: String(id), sort: 'year_asc', limit: 40 });
    if (rows.length === 0) throw new NotFoundException('Saga introuvable');
    await this.markSeen(viewer, [items]);
    return { id: String(id), name: String(rows[0].cname ?? '').replace(/\s*[-–:]?\s*(saga|collection)\s*$/i, '') || rows[0].cname, items };
  }

  /** Liste paginée pour « Tout voir », les onglets Films / Séries, les genres, A–Z et la recherche. */
  async browse(viewer: VodViewer, q: BrowseQuery) {
    const page = Math.max(1, Math.floor(Number(q.page) || 1));
    const size = Math.max(6, Math.min(60, Math.floor(Number(q.size) || 30)));
    const found = await this.browseFilters(viewer, q);
    if (!found) return { items: [] as VodItem[], page, hasMore: false };
    const { items } = await this.cardsOf(found.scope, { ...found.opts, limit: size + 1, offset: (page - 1) * size });
    const shown = items.slice(0, size);
    await this.markSeen(viewer, [shown], q.kind === 'xxx');
    return { items: shown, page, hasMore: items.length > size };
  }

  /** Trié par nom : combien de titres, et à quelle position commence chaque lettre (la bande à droite de l'application). */
  async letters(viewer: VodViewer, q: BrowseQuery) {
    const found = await this.browseFilters(viewer, q);
    if (!found) return letterIndex([]);
    const sql = await this.filteredSql(found.scope, found.opts.kinds!, found.opts);
    const rows = await this.prisma.$queryRaw<{ l: string; start: number; count: number }[]>(Prisma.sql`
      SELECT y.l, (MIN(y.n) - 1)::int AS start, COUNT(*)::int AS count FROM (
        SELECT ${letterSql(Prisma.sql`x.sname`)} AS l, ROW_NUMBER() OVER (ORDER BY ${ORDERS.name}) AS n FROM (${sql}) x
      ) y GROUP BY y.l`);
    return letterIndex(rows);
  }

  /** Les filtres d'une liste, tels que demandés par l'application ; `null` : rien à montrer (recherche trop courte, fête finie). */
  private async browseFilters(viewer: VodViewer, q: BrowseQuery): Promise<{ scope: Scope; opts: CardOpts } | null> {
    await this.assertAccess(viewer.accountId);
    const { kids, type } = kidsKind(q.kind);
    const scope = q.kind === 'xxx' ? await this.xxxScope(viewer) : await this.scopeFor(viewer, kids);
    const kinds: Kind[] = type === 'film' ? ['FILM'] : type === 'serie' ? ['SERIE'] : ['FILM', 'SERIE'];
    const term = String(q.q ?? '').trim().slice(0, 80);
    if (q.q !== undefined && term.length < 2) return null;
    // « Québec Only » : les productions d'ici, les mêmes que sur le site.
    let only = normalizeQuebec(q.quebec) && q.kind !== 'xxx' ? await this.torrents.quebecProductionIds() : undefined;
    // « fete:noel » à la place d'un genre : tout ce que le catalogue a pour cette fête (rien quand elle est finie)
    const fete = q.kind !== 'xxx' && String(q.genre ?? '').startsWith('fete:') ? String(q.genre).slice(5) : null;
    if (fete !== null) {
      const ids = (await this.eventPicks.rows()).find((r) => r.key === fete)?.ids ?? [];
      const wanted = only && new Set(only);
      only = wanted ? ids.filter((id) => wanted.has(id)) : ids;
      if (!only.length) return null;
    }
    return { scope, opts: {
      ids: only, studio: q.kind === 'xxx' && q.studio ? String(q.studio).slice(0, 120) : undefined, kinds, sort: q.sort, genre: q.genre && fete === null ? String(q.genre).slice(0, 40) : undefined, letter: q.letter ? String(q.letter).slice(0, 1) : undefined, q: term || undefined,
    } };
  }

  /** Les fêtes en cours qui ont au moins un titre dans cette liste (films, séries...). */
  async fetes(viewer: VodViewer, kind?: string) {
    await this.assertAccess(viewer.accountId);
    const { kids, type } = kidsKind(kind);
    const scope = await this.scopeFor(viewer, kids);
    const kinds: Kind[] = type === 'film' ? ['FILM'] : type === 'serie' ? ['SERIE'] : ['FILM', 'SERIE'];
    const rows = await this.eventPicks.rows().catch(() => []);
    const found = await Promise.all(rows.map(async (r) => ((await this.cardsOf(scope, { ids: r.ids, kinds, limit: 1 })).items.length ? { key: r.key, name: r.name, icon: r.icon } : null)));
    return { fetes: found.filter(Boolean) };
  }

  async search(viewer: VodViewer, q: string) {
    const r = await this.browse(viewer, { q: String(q ?? ''), sort: 'seeders', size: 40 });
    return { items: r.items };
  }

  /** « Reprendre la lecture » : seulement ce qui relève de la section affichée (jamais un titre adulte à l'accueil). */
  private async resumeRail(viewer: VodViewer, xxx: boolean, kids = false): Promise<VodItem[]> {
    const cont: any = await this.streams.continueWatching(viewer.accountId, viewer.userId).catch(() => ({ resume: [], next: [] }));
    const all = [...(cont.resume ?? []), ...(cont.next ?? [])];
    if (all.length === 0) return [];
    const [adultIds, rows] = await Promise.all([
      this.adult.adultCategoryIds(),
      this.prisma.torrent.findMany({ where: { id: { in: all.map((r: any) => r.torrentId) } }, select: { id: true, categoryId: true, name: true, metadata: true, genres: true, seeders: true, fileList: true, category: { select: { contentKind: true, parent: { select: { contentKind: true } } } } } }),
    ]);
    const rowOf = new Map(rows.map((r) => [r.id, r]));
    const keep = (r: any) => { const row = rowOf.get(r.torrentId); return !!row && !isDiscCopy(row.fileList) && adultIds.includes(row.categoryId as string) === xxx && (!kids || isKidRelease(row.genres, row.metadata)); };
    // Image large du titre (la fiche) pour des cartes en largeur, avec ce qu'il reste à voir.
    const backdropOf = (id: string) => { const m: any = rowOf.get(id)?.metadata; return typeof m?.backdrop === 'string' ? (m.backdrop as string) : null; };
    // Le titre du catalogue (celui de la fiche) : jamais le nom de la release, que le lecteur afficherait à la reprise.
    const titleFor = (r: any) => { const row = rowOf.get(r.torrentId); return xxx && !metaOf(row ?? {})?.titles?.[0]?.title ? adultTitle(row?.name ?? r.title) : row ? titleOf(row) : r.title; };
    return [
      ...(cont.resume ?? []).filter(keep).map((r: any) => ({
        id: r.torrentId, title: titleFor(r), subtitle: [r.season != null && r.episode != null ? 'Continuer · ' + episodeLabel(r.season, r.episode) : '', r.percent != null ? `${r.percent} %` : ''].filter(Boolean).join(' · ') || undefined,
        cover: r.cover ?? null, percent: r.percent ?? null,
        // Plus personne ne partage cette version : la carte ouvre la fiche, qui propose les autres à la même position.
        ...(rowOf.get(r.torrentId)?.seeders === 0 ? {} : { play: { torrentId: r.torrentId, fileIndex: r.fileIndex ?? 0 } }), ...(r.season != null && r.episode != null ? { kind: 'serie' as const } : {}),
        backdrop: backdropOf(r.torrentId),
        epLabel: r.season != null && r.episode != null ? `S${r.season}:E${r.episode}` : null,
        remainingMin: r.durationSeconds && r.positionSeconds != null ? Math.max(1, Math.round((r.durationSeconds - r.positionSeconds) / 60)) : null,
        ...(xxx ? { adult: true } : {}),
      })),
      ...(cont.next ?? []).filter(keep).map((n: any) => ({
        id: n.torrentId, title: titleFor(n), subtitle: `Continuer · ${episodeLabel(n.season, n.episode)}`, cover: n.cover ?? null, percent: null, play: { torrentId: n.torrentId, fileIndex: 0 }, kind: 'serie' as const,
        backdrop: backdropOf(n.torrentId), ...(xxx ? { adult: true } : {}),
      })),
    ];
  }

  /**
   * « Marquer comme vu » : la position passe à la fin, pour ce fichier et pour les autres versions du même film ou épisode que le membre avait commencées.
   * `seen` faux (« non vu », « effacer ma progression », « retirer ») : ces mêmes positions sont effacées.
   * La date est reculée de quelques secondes : une position toute fraîche passerait pour une lecture en cours.
   */
  async setSeen(viewer: VodViewer, torrentId: unknown, fileIndex?: unknown, seen = true) {
    const t = await this.prisma.torrent.findUnique({
      where: { id: String(torrentId ?? '') },
      select: { id: true, status: true, metaSource: true, metaExternalId: true, season: true, episode: true, category: { select: { contentKind: true, parent: { select: { contentKind: true } } } } },
    });
    if (!t || t.status !== 'APPROVED') throw new NotFoundException('Titre introuvable');
    const film = (t.category?.contentKind ?? t.category?.parent?.contentKind) === 'FILM';
    // Un pack de saisons n'a pas « un » épisode : on ne touche alors que le fichier choisi.
    const same = t.metaSource && t.metaExternalId && (film || (t.season && t.episode))
      ? { metaSource: t.metaSource, metaExternalId: t.metaExternalId, ...(film ? {} : { season: t.season, episode: t.episode }) }
      : { id: t.id };
    const mine = await this.prisma.playbackPosition.findMany({ where: { userId: viewer.userId, torrent: same }, orderBy: { updatedAt: 'desc' }, select: { torrentId: true, fileIndex: true, durationSeconds: true } });
    const asked = typeof fileIndex === 'number' && Number.isInteger(fileIndex) && fileIndex >= 0 && fileIndex < 100_000 ? fileIndex : null;
    const index = asked ?? mine.find((p) => p.torrentId === t.id)?.fileIndex ?? 0;
    const chosen = { torrentId: t.id, fileIndex: index, durationSeconds: mine.find((p) => p.torrentId === t.id && p.fileIndex === index)?.durationSeconds ?? null };
    const targets = [...mine.filter((x) => x.torrentId !== t.id), chosen];
    if (!seen) {
      await this.prisma.playbackPosition.deleteMany({ where: { userId: viewer.userId, OR: targets.map((p) => ({ torrentId: p.torrentId, fileIndex: p.fileIndex })) } });
      return { ok: true };
    }
    const now = Date.now();
    // Le fichier choisi en dernier : c'est lui le plus récent, et donc lui qui décide de l'épisode suivant.
    for (const [i, p] of targets.entries()) {
      const duration = p.durationSeconds && p.durationSeconds > 0 ? p.durationSeconds : 3600;
      const data = { positionSeconds: duration, durationSeconds: duration, updatedAt: new Date(now - 30_000 + i) };
      await this.prisma.playbackPosition.upsert({
        where: { userId_torrentId_fileIndex: { userId: viewer.userId, torrentId: p.torrentId, fileIndex: p.fileIndex } },
        create: { userId: viewer.userId, torrentId: p.torrentId, fileIndex: p.fileIndex, ...data },
        update: data,
      });
    }
    return { ok: true };
  }

  /** « Ma liste » : les favoris du membre (les mêmes que sur le site), les derniers ajoutés d'abord. */
  private async myList(viewer: VodViewer, scope: Scope): Promise<VodItem[]> {
    const favs = await this.prisma.favorite.findMany({ where: { userId: viewer.userId }, orderBy: { createdAt: 'desc' }, take: 200, select: { torrentId: true } });
    return this.idsRail(scope, favs.map((f) => f.torrentId), 40);
  }

  /** Nouvel épisode d'une série gardée, ou film d'une saga de « Ma liste », arrivé depuis la mise en favori. */
  private async newsRail(viewer: VodViewer, scope: Scope): Promise<VodItem[]> {
    try { return await this.idsRail(scope, await newTitlesFor(this.prisma, viewer.userId), 20); } catch { return []; }
  }

  /** « ★ Mes épisodes » : les épisodes de séries gardés par le profil, le dernier ajouté d'abord. */
  private async keptEpisodesRail(viewer: VodViewer, scope: Scope): Promise<VodItem[]> {
    try {
      const rows = await this.prisma.vodEpisodeFavorite.findMany({ where: { userId: viewer.userId }, orderBy: { createdAt: 'desc' }, take: 40 });
      if (!rows.length) return [];
      // La portée (sans adulte, ou enfants seulement) s'applique ici comme aux autres rangées.
      const hidden = scope.xxx ? [] : scope.hidden;
      const found = await this.prisma.torrent.findMany({
        where: { id: { in: rows.map((r) => r.torrentId) }, status: 'APPROVED', ...(hidden.length ? { categoryId: { notIn: hidden } } : {}) },
        select: { id: true, genres: true, metadata: true },
      });
      const allowed = new Set(found.filter((t) => !(scope as { kids?: boolean }).kids || isKidRelease(t.genres, t.metadata)).map((t) => t.id));
      return rows.filter((r) => allowed.has(r.torrentId)).map((r) => ({
        id: r.torrentId, title: r.title, subtitle: episodeLabel(r.season, r.episode) || 'Épisode', cover: r.cover ?? null, percent: null,
        play: { torrentId: r.torrentId, fileIndex: r.fileIndex }, kind: 'serie' as const,
      })) as VodItem[];
    } catch { return []; }
  }

  /** Garder un épisode précis d'une série (ou le retirer). « Ma liste », elle, garde la série entière. */
  async setEpisodeFavorite(viewer: VodViewer, body: { torrentId?: unknown; fileIndex?: unknown; season?: unknown; episode?: unknown; on?: unknown }) {
    await this.assertAccess(viewer.accountId);
    const torrentId = String(body?.torrentId ?? '');
    const fileIndex = Math.max(0, Math.floor(Number(body?.fileIndex) || 0));
    const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) > 9999 ? null : Number(v));
    const season = num(body?.season), episode = num(body?.episode);
    const numbered = season !== null && episode !== null;
    if (body?.on === false && !numbered) {
      await this.prisma.vodEpisodeFavorite.deleteMany({ where: { userId: viewer.userId, torrentId, fileIndex } });
      return { favorite: false };
    }
    const { t, key } = await this.loadGroup(viewer, torrentId);
    const where = { userId: viewer.userId, series: key.slice(0, 200), slot: numbered ? `${season}x${episode}` : `f${torrentId}:${fileIndex}` };
    if (body?.on === false) await this.prisma.vodEpisodeFavorite.deleteMany({ where });
    else {
      const data = { torrentId, fileIndex, season, episode, title: titleOf(t).slice(0, 160), cover: t.coverImage ?? null };
      await this.prisma.vodEpisodeFavorite.upsert({ where: { userId_series_slot: where }, create: { ...where, ...data }, update: data });
    }
    return { favorite: body?.on !== false };
  }

  /** « Tendances du moment » : ce que les membres regardent ces derniers jours (voir `rankTrends`). Le classement est calculé pour tout le monde (cinq minutes en mémoire), puis filtré par la portée de l'accueil (adulte et enfants). */
  private async trendingRail(scope: Scope, limit = 12): Promise<VodItem[]> {
    const ranked = await trendingRanking(this.prisma);
    // La portée (sans adulte, ou enfants seulement) retire ce qui n'a pas sa place ; on garde l'ordre du classement.
    return (await this.idsRail(scope, ranked.map((x) => x.torrentId), 60)).slice(0, limit);
  }

  /** Des titres précis, dans l'ordre demandé. */
  private async idsRail(scope: Scope, ids: string[], limit = 24): Promise<VodItem[]> {
    if (!ids.length) return [];
    const at = (id: string) => ids.indexOf(id);
    return (await this.cardsOf(scope, { ids, sort: 'seeders', limit })).items.sort((a, b) => at(a.id) - at(b.id));
  }

  /** Les rangées des fêtes en cours (Noël...), dans ce que cet accueil a le droit de montrer. Une panne ici ne casse jamais l'accueil. */
  private async holidayRails(scope: Scope): Promise<VodRail[]> {
    try {
      const rows = await this.eventPicks.rows();
      // Section Enfants : on cherche dans TOUTE la sélection (les 60 premiers, tous âges confondus, n'en laisseraient que quelques-uns)
      // « Voir tout » : la liste complète passe par le filtre « fete:… » de la navigation (les applications déjà installées le suivent aussi)
      return await Promise.all(rows.map(async (r) => ({ id: `fete-${r.key}`, title: r.title, items: await this.idsRail(scope, scope.kids ? r.ids : r.ids.slice(0, 60), 40), more: { kind: scope.kids ? 'enfants' : undefined, genre: `fete:${r.key}`, sort: 'new' } })));
    } catch { return []; }
  }

  /** Les affiches qui défilent en haut d'un accueil : des titres récents avec image et, de préférence, un synopsis ; la première change chaque jour. */
  private heroesOf(rows: CardRow[], xxx: boolean) {
    const withText = rows.filter((r) => (r.cover || r.backdrop) && r.overview);
    const pool = withText.length ? withText : rows.filter((r) => r.cover || r.backdrop);
    if (!pool.length) return [];
    const day = Math.floor(Date.now() / 86_400_000);
    return Array.from({ length: Math.min(6, pool.length) }, (_, i) => pool[(day + i) % Math.min(10, pool.length)])
      .filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i)
      .map((r) => ({ ...this.card(r, xxx), synopsis: shortText(r.overview, 240) ?? '' }));
  }

  /** Pour le haut de l'application : le nom et l'avatar du membre (ou du profil), et le statut du COMPTE qui donne accès. */
  async me(userId: string, accountId: string) {
    const [u, account, d] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { username: true, avatarUrl: true, profileName: true } }),
      this.prisma.user.findUnique({ where: { id: accountId }, select: { donorUntil: true, familyEnabled: true, username: true } }),
      this.decision(accountId),
    ]);
    return {
      username: u?.username ?? null, avatarUrl: u?.avatarUrl ?? null, status: vodStatusLine(d.reason, account?.donorUntil ?? null, d.opening?.name ?? null, new Date(), this.openingUntil(d)),
      // Compte famille : l'application demande « Qui regarde ? » à son ouverture.
      family: !!account?.familyEnabled, master: userId === accountId, profileId: userId, profileName: u?.profileName ?? account?.username ?? null, kids: userId !== accountId && (await loadPerms(this.prisma, userId)).kids,
    };
  }

  /** « Parce que tu as regardé… » : d'après le dernier titre regardé, dans ce que cet accueil a le droit de montrer. */
  private async watchedRail(viewer: VodViewer, scope: Scope): Promise<{ basedId: string; rail: VodRail } | null> {
    const found = await this.recommendations.afterWatching(viewer.userId).catch(() => null);
    if (!found?.based) return null;
    // Côté enfants, le titre de départ doit lui-même être pour enfants : son nom est affiché.
    if (scope.kids && (await this.idsRail(scope, [found.based.id])).length === 0) return null;
    const items = await this.idsRail(scope, found.items.map((x: any) => x.id).filter(Boolean));
    return items.length ? { basedId: found.based.id, rail: { id: 'watched', title: `Parce que tu as regardé ${found.based.title}`, items } } : null;
  }

  /** L'accueil « Enfants » : l'onglet de tout le monde, et tout l'accueil d'un profil pour enfants. */
  async kidsHome(viewer: VodViewer) {
    await this.assertAccess(viewer.accountId);
    const scope = await this.publicScope(true);
    const get = (o: CardOpts) => this.cardsOf(scope, o);
    const holidays = await this.holidayRails(scope);
    const [news, kept] = await Promise.all([this.newsRail(viewer, scope), this.keptEpisodesRail(viewer, scope)]);
    const [resume, mine, fresh, top, films, series, genres, sagas, watched, foryou, hot] = await Promise.all([
      this.resumeRail(viewer, false, true),
      this.myList(viewer, scope),
      get({ sort: 'new', limit: 24 }),
      get({ sort: 'seeders', limit: 24 }),
      get({ kinds: ['FILM'], sort: 'new', limit: 20 }),
      get({ kinds: ['SERIE'], sort: 'new', limit: 20 }),
      this.genreIndex(scope, ['FILM', 'SERIE']),
      this.sagaItems(scope, 14),
      this.watchedRail(viewer, scope),
      this.recommendations.forUser(viewer.userId, { limit: 40 }).catch(() => [] as any[]),
      this.trendingRail(scope).catch(() => [] as VodItem[]),
    ]);
    const suggested = await this.idsRail(scope, (foryou as any[]).map((x) => x.id).filter(Boolean));
    // « Familial » et « Jeunesse » couvrent tout ici : les autres genres départagent.
    const picked = genres.filter((g) => g.n >= 4 && g.name !== 'Familial' && g.name !== 'Jeunesse').slice(0, 3);
    const genreRails = await Promise.all(picked.map(async (g) => ({ id: `genre-${g.name}`, title: g.name, items: (await get({ genre: g.name, sort: 'seeders', limit: 20 })).items, more: { kind: 'enfants', genre: g.name, sort: 'seeders' } })));
    const heroes = this.heroesOf(fresh.rows, false);
    const rails: VodRail[] = [
      { id: 'continue', title: 'Continuer à regarder', items: resume },
      { id: 'news', title: '🔔 Nouveau dans tes favoris', items: news },
      ...holidays,
      { id: 'mylist', title: 'Ma liste', items: mine },
      { id: 'keptepisodes', title: '★ Mes épisodes', items: kept },
      ...(watched ? [watched.rail] : []),
      { id: 'foryou', title: 'Recommandé pour toi', items: suggested },
      { id: 'hot', title: 'Tendances du moment', items: hot },
      { id: 'new', title: 'Nouveautés', items: fresh.items, more: { kind: 'enfants', sort: 'new' } },
      { id: 'trending', title: 'Les préférés du moment', items: top.items.slice(0, 10), more: { kind: 'enfants', sort: 'seeders' } },
      { id: 'films-new', title: 'Films', items: films.items, more: { kind: 'enfants-film', sort: 'new' } },
      { id: 'series-new', title: 'Séries', items: series.items, more: { kind: 'enfants-serie', sort: 'new' } },
      { id: 'sagas', title: 'Sagas', items: sagas },
      ...genreRails,
    ].filter((r) => r.items.length > 0);
    await this.markSeen(viewer, rails.map((r) => r.items));
    return { hero: heroes[0] ?? null, heroes, rails, adult: { enabled: false } };
  }

  async home(viewer: VodViewer) {
    await this.assertAccess(viewer.accountId);
    if (await this.isKid(viewer)) return this.kidsHome(viewer);
    const scope = await this.publicScope();
    const get = (o: CardOpts) => this.cardsOf(scope, o);
    const idsRail = (ids: string[]) => this.idsRail(scope, ids);

    const holidays = await this.holidayRails(scope);
    const [news, kept] = await Promise.all([this.newsRail(viewer, scope), this.keptEpisodesRail(viewer, scope)]);
    const [resumeItems, fresh, trending, seriesNew, filmsNew, genreList, sagaList, foryou, because, liked, mine, adultOn, watched, hot] = await Promise.all([
      this.resumeRail(viewer, false),
      get({ sort: 'new', limit: 24 }),
      get({ sort: 'seeders', limit: 24 }),
      get({ kinds: ['SERIE'], sort: 'new', limit: 20 }),
      get({ kinds: ['FILM'], sort: 'new', limit: 20 }),
      this.genres(viewer),
      this.sagaItems(scope, 14),
      this.recommendations.forUser(viewer.userId, { limit: 40 }).catch(() => [] as any[]),
      this.recommendations.because(viewer.userId).catch(() => ({ based: null, items: [] as any[] })),
      this.live.topRated(14).catch(() => []),
      this.myList(viewer, scope),
      this.gate.enabled(viewer.userId).catch(() => false),
      this.watchedRail(viewer, scope),
      this.trendingRail(scope).catch(() => [] as VodItem[]),
    ]);

    // « Parce que tu as aimé… » : jamais à partir d'un titre adulte (son nom serait affiché à l'accueil).
    const basedId = (because as any).based?.id as string | undefined;
    const basedRow = basedId ? await this.prisma.torrent.findUnique({ where: { id: basedId }, select: { categoryId: true } }) : null;
    const showBecause = !!basedRow && !scope.xxx && !scope.hidden.includes(basedRow.categoryId as string) && basedId !== watched?.basedId;

    const heroes = this.heroesOf(fresh.rows, false);
    const hero = heroes[0] ?? null;

    const topGenres = genreList.genres.slice(0, 8);
    const day = Math.floor(Date.now() / 86_400_000);
    const pickedGenres = topGenres.length ? [0, 1, 2].map((i) => topGenres[(day + i * 3) % topGenres.length]).filter((g, i, a) => a.findIndex((x) => x.name === g.name) === i) : [];
    const genreRails = await Promise.all(pickedGenres.map(async (g) => ({ id: `genre-${g.name}`, title: g.name, items: (await get({ genre: g.name, sort: 'seeders', limit: 20 })).items, more: { genre: g.name, sort: 'seeders' } })));

    const rails: VodRail[] = [
      { id: 'continue', title: 'Continuer à regarder', items: resumeItems },
      { id: 'news', title: '🔔 Nouveau dans tes favoris', items: news },
      ...holidays,
      { id: 'mylist', title: 'Ma liste', items: mine },
      { id: 'keptepisodes', title: '★ Mes épisodes', items: kept },
      ...(watched ? [watched.rail] : []),
      { id: 'foryou', title: 'Recommandé pour toi', items: await idsRail((foryou as any[]).map((x) => x.id).filter(Boolean)) },
      ...(showBecause && because.based ? [{ id: 'because', title: `Parce que tu as aimé ${because.based.title}`, items: await idsRail((because.items as any[]).map((x) => x.id).filter(Boolean)) }] : []),
      { id: 'hot', title: 'Tendances du moment', items: hot },
      { id: 'new', title: 'Nouveautés', items: fresh.items, more: { sort: 'new' } },
      { id: 'trending', title: "Top 10 en ce moment", items: trending.items.slice(0, 10), more: { sort: 'seeders' }, style: 'top10' as const },
      { id: 'liked', title: 'Aimés par les membres', items: await idsRail(liked.map((x) => x.tid)) },
      { id: 'sagas', title: 'Sagas', items: sagaList, more: { sagas: true } },
      { id: 'films-new', title: 'Films récents', items: filmsNew.items, more: { kind: 'film', sort: 'new' } },
      { id: 'series-new', title: 'Séries à découvrir', items: seriesNew.items, more: { kind: 'serie', sort: 'new' } },
      ...genreRails,
    ].filter((r) => r.items.length > 0);
    await this.markSeen(viewer, rails.map((r) => r.items));
    return { hero, heroes, rails, adult: { enabled: adultOn } };
  }

  /** L'accueil de la section XXX : même forme que l'accueil du catalogue, mais seulement le contenu adulte (après le NIP). */
  async adultHome(viewer: VodViewer) {
    await this.assertAccess(viewer.accountId);
    const scope = await this.xxxScope(viewer);
    const get = (o: CardOpts) => this.cardsOf(scope, o);
    const [resume, mine, fresh, top, genres] = await Promise.all([
      this.resumeRail(viewer, true),
      this.myList(viewer, scope),
      get({ sort: 'new', limit: 30 }),
      get({ sort: 'seeders', limit: 24 }),
      this.genreIndex(scope, ['FILM', 'SERIE']),
    ]);
    const genreRails = await Promise.all(genres.filter((g) => g.n >= 4).slice(0, 4).map(async (g) => ({ id: `genre-${g.name}`, title: g.name, items: (await get({ genre: g.name, sort: 'seeders', limit: 20 })).items, more: { kind: 'xxx', genre: g.name, sort: 'seeders' } })));
    const heroes = this.heroesOf(fresh.rows, true);
    const rails: VodRail[] = [
      { id: 'continue', title: 'Continuer à regarder', items: resume },
      { id: 'mylist', title: 'Ma liste', items: mine },
      { id: 'new', title: 'Nouveautés', items: fresh.items, more: { kind: 'xxx', sort: 'new' } },
      { id: 'trending', title: 'Top 10 en ce moment', items: top.items.slice(0, 10), more: { kind: 'xxx', sort: 'seeders' }, style: 'top10' as const },
      ...genreRails,
    ].filter((r) => r.items.length > 0);
    await this.markSeen(viewer, rails.map((r) => r.items), true);
    return { hero: heroes[0] ?? null, heroes, rails, adult: { enabled: true } };
  }

  /** Ajouter ou retirer un titre de « Ma liste » (les favoris du site) : toutes les versions du même contenu comptent pour une. */
  async setList(viewer: VodViewer, torrentId: string, on: boolean) {
    await this.assertAccess(viewer.accountId);
    const { t, rows } = await this.loadGroup(viewer, String(torrentId ?? ''));
    const ids = [...new Set<string>([t.id, ...rows.map((r) => r.id as string)])];
    if (on) await this.prisma.favorite.upsert({ where: { userId_torrentId: { userId: viewer.userId, torrentId: t.id } }, update: {}, create: { userId: viewer.userId, torrentId: t.id } });
    else await this.prisma.favorite.deleteMany({ where: { userId: viewer.userId, torrentId: { in: ids } } });
    return { inList: on };
  }

  /** Un contenu et toutes ses versions disponibles (même fiche, ou même titre) : la version demandée, la clé du contenu, les versions avec au moins un seeder. */
  /** Pour « Où regarder » : la fiche et la sorte d'un titre que ce profil peut ouvrir. Rien pour la section XXX ni pour un profil enfant (pas de sortie vers des plateformes). */
  async watchRef(viewer: VodViewer, id: string) {
    await this.assertAccess(viewer.accountId);
    if (await this.isKid(viewer)) return null;
    const { t, xxx } = await this.loadGroup(viewer, String(id ?? ''));
    if (xxx) return null;
    const imdbId = metaOf(t).imdbId;
    return { metaSource: t.metaSource as string | null, metaExternalId: t.metaExternalId as string | null, imdbId: typeof imdbId === 'string' ? imdbId : null, kind: (t.category?.contentKind ?? t.category?.parent?.contentKind ?? null) as string | null };
  }

  private async loadGroup(viewer: VodViewer, id: string, anyStatus = false) {
    const adultIds = await this.adult.adultCategoryIds();
    // `anyStatus` : retrouver les autres versions d'une release retirée (elle-même n'est jamais proposée à la lecture).
    const t: any = await this.prisma.torrent.findFirst({ where: { id, ...(anyStatus ? {} : { status: 'APPROVED' as const }) }, select: DETAIL_SELECT });
    if (!t) throw new NotFoundException('Titre introuvable');
    const xxx = adultIds.includes(t.categoryId);
    const kid = await this.isKid(viewer);
    if (xxx && kid) throw new NotFoundException(KIDS_REFUSAL);
    if (xxx) await this.gate.assertOpen(viewer.userId, viewer.adultPass);
    else if (!['FILM', 'SERIE'].includes(t.category?.contentKind ?? t.category?.parent?.contentKind ?? '')) throw new NotFoundException('Titre introuvable');
    const scope: Scope = xxx ? { xxx: true, only: adultIds } : { xxx: false, hidden: adultIds, ...(kid ? { kids: true } : {}) };
    // Les autres versions viennent du même côté : le catalogue et la section XXX ne se mélangent jamais.
    const sameSide = xxx ? { categoryId: { in: adultIds } } : adultIds.length ? { categoryId: { notIn: adultIds } } : {};

    const key = groupKeyOf({ name: t.name, metaSource: t.metaSource, metaExternalId: t.metaExternalId, category: { slug: t.category?.slug } });
    let rows: any[];
    if (t.metaSource && t.metaExternalId) {
      rows = await this.prisma.torrent.findMany({ where: { status: 'APPROVED', metaSource: t.metaSource, metaExternalId: t.metaExternalId, ...sameSide }, take: 400, select: DETAIL_ROWS });
    } else if (xxx) {
      rows = [t];
    } else {
      const dotted = releaseTitle(t.name).split(/\s+/).join('.');
      rows = (await this.prisma.torrent.findMany({
        where: { status: 'APPROVED', name: { contains: dotted, mode: 'insensitive' }, category: kindsWhere(['FILM', 'SERIE']), ...sameSide }, take: 200, select: DETAIL_ROWS,
      })).filter((r: any) => groupKeyOf({ name: r.name, metaSource: r.metaSource, metaExternalId: r.metaExternalId, category: { slug: r.category?.slug } }) === key);
      if (!rows.some((r) => r.id === t.id)) rows.push(t);
    }
    // Les copies de disque (ISO, BDMV) ne sont jamais proposées ; si le contenu n'existe qu'ainsi, il n'a pas de fiche ici.
    const disc = isDiscCopy(t.fileList);
    rows = rows.filter((r) => !isDiscCopy(r.fileList));
    rows = rows.filter((r) => r.seeders >= 1).sort((a, b) => b.seeders - a.seeders || b.createdAt.getTime() - a.createdAt.getTime());
    if (rows.length === 0) {
      if (disc) throw new NotFoundException(DISC_REFUSAL);
      rows = [t];
    }
    if (kid) {
      // Un profil pour enfants ne voit que les versions qui lui sont permises ; aucune : le titre n'existe pas pour lui.
      const marks = await this.prisma.torrent.findMany({ where: { id: { in: rows.map((r) => r.id as string) } }, select: { id: true, genres: true, metadata: true } });
      const ok = new Set(marks.filter((m) => isKidRelease(m.genres, m.metadata)).map((m) => m.id));
      rows = rows.filter((r) => ok.has(r.id));
      if (rows.length === 0) throw new NotFoundException(KIDS_REFUSAL);
      if (!ok.has(t.id)) return { scope, xxx, t: (await this.prisma.torrent.findFirst({ where: { id: rows[0].id }, select: DETAIL_SELECT })) as any, key, rows };
    }
    if (disc) return { scope, xxx, t: (await this.prisma.torrent.findFirst({ where: { id: rows[0].id }, select: DETAIL_SELECT })) as any, key, rows };
    return { scope, xxx, t, key, rows };
  }

  /** Fiche d'un contenu : synopsis, versions (qualité, langue, seeders) ou, pour une série, un épisode par ligne avec la release la mieux seedée. */
  async title(viewer: VodViewer, id: string, prefs: { mbps?: number | null; lang?: string | null } = {}) {
    await this.assertAccess(viewer.accountId);
    const { scope, xxx, t, key, rows } = await this.loadGroup(viewer, id);

    const positions = await this.prisma.playbackPosition.findMany({
      where: { userId: viewer.userId, torrentId: { in: rows.map((r) => r.id) } }, // chaque profil a ses positions
      select: { torrentId: true, fileIndex: true, positionSeconds: true, durationSeconds: true },
    });
    const progress = new Map<string, { positionSeconds: number; durationSeconds: number | null }>(positions.map((p) => [`${p.torrentId}:${p.fileIndex}`, p]));
    await this.carryPositions(viewer.userId, t, rows, progress);
    // Même règle de « terminé » que « Continuer à regarder » (générique connu, sinon 95 % ou 30 s) : un épisode fini n'est plus proposé en « Reprendre » (percent 99).
    const creditsAt = await this.streams.creditsStarts(positions.map((p) => ({ torrentId: p.torrentId, fileIndex: p.fileIndex, durationSeconds: p.durationSeconds, torrent: (rows.find((r: any) => r.id === p.torrentId) ?? {}) as any }))).catch(() => new Map<string, number>());
    const progressOf = (torrentId: string, fileIndex: number) => {
      const p = progress.get(`${torrentId}:${fileIndex}`);
      return p ? { percent: isFinished(p, creditsAt.get(`${torrentId}:${fileIndex}`)) ? 99 : percentOf(p.positionSeconds, p.durationSeconds), remainingMin: remainingOf(p.positionSeconds, p.durationSeconds), positionSeconds: p.positionSeconds } : { percent: null, remainingMin: null, positionSeconds: 0 };
    };

    const kind: 'film' | 'serie' = xxx ? 'film' : kindOf(t);
    const m = metaOf(t);
    const myTitle: string = xxx && !m?.titles?.[0]?.title ? adultTitle(t.name) : titleOf(t);
    // Ce qui arrive vraiment sur l'écran : langues en toutes lettres (le MediaInfo donne les autres pistes), détails qui distinguent deux releases, estimation pour CET appareil.
    const nfoRows = await this.prisma.torrent.findMany({ where: { id: { in: rows.slice(0, 60).map((r) => r.id) } }, select: { id: true, nfo: true } });
    const nfoOf = new Map(nfoRows.map((r) => [r.id, r.nfo]));
    const detailOf = new Map(rows.map((r) => [r.id, {
      audioLanguages: audioLanguageNames(r.language, nfoOf.get(r.id)),
      subtitleNames: subtitleNames(r.subtitles),
      tech: [r.source, r.codec, r.hdr ? 'HDR' : null, r.audio, r.releaseGroup].filter((x) => typeof x === 'string' ? x.trim() : x).join(' · ') || null,
    }]));
    const minutes = Number(t.durationMinutes) || Number(m.runtime) || (kind === 'serie' ? 45 : 110);
    const ctx: StreamContext = { mbps: prefs.mbps ?? null, lang: prefs.lang ?? null, minutes };
    /** Estimation d'une release dans son groupe : fluidité, délai de démarrage, recommandée, la plus rapide. */
    const judge = <T extends { resolution: string | null; seeders: number; size: number; language?: string | null }>(list: T[]) => {
      const rk = rankOptions(list, ctx);
      const recStart = rk.rec ? rk.est.get(rk.rec)!.startSeconds ?? Infinity : Infinity;
      return (o: T) => {
        const e = rk.est.get(o)!;
        return { fit: e.fit, startSeconds: e.startSeconds, bitrateMbps: e.bitrateMbps, recommended: o === rk.rec, fastest: o === rk.fastest && o !== rk.rec && (e.startSeconds ?? Infinity) < recStart };
      };
    };

    const versionList = rows.slice(0, 40).map((r) => {
      const files = videoFiles(r.fileList);
      const main = files.length ? files.reduce((a, b) => (b.size > a.size ? b : a)) : null;
      const fileIndex = main?.index ?? 0;
      return {
        id: r.id, name: r.name, size: Number(r.size), fileSize: main?.size ?? Number(r.size), seeders: r.seeders, health: vodHealth(r.seeders), resolution: r.resolution ?? null, language: r.language ?? null,
        quality: qualityLabel(r.resolution), hdr: !!r.hdr,
        label: [r.resolution, r.language, r.hdr ? 'HDR' : null, r.containerFormat].filter(Boolean).join(' · ') || 'Version',
        subtitles: r.subtitles ?? [], audio: r.audio ?? null, fileIndex, ...detailOf.get(r.id), ...progressOf(r.id, fileIndex),
      };
    });
    // Les plus belles qualités d'abord ; « recommandée » : la plus belle qui démarre vite et se lit sans coupure pour cet appareil.
    const rankInput = versionList.map((v) => ({ ...v, size: v.fileSize }));
    const rkV = rankOptions(rankInput, ctx);
    const recV = rkV.rec ? rkV.rec.id : null;
    const fastV = rkV.fastest ? rkV.fastest.id : null;
    const recStartV = rkV.rec ? rkV.est.get(rkV.rec)!.startSeconds ?? Infinity : Infinity;
    const versionsOut = rankInput.map((o, i) => {
      const e = rkV.est.get(o)!;
      const v = versionList[i];
      return { ...v, fit: e.fit, startSeconds: e.startSeconds, bitrateMbps: e.bitrateMbps, recommended: o.id === recV, fastest: o.id === fastV && o.id !== recV && (e.startSeconds ?? Infinity) < recStartV };
    }).sort((a, b) => resolutionHeight(b.resolution) - resolutionHeight(a.resolution) || b.seeders - a.seeders);

    let episodes: any[] | undefined;
    if (kind === 'serie') {
      const sources: EpisodeSource[] = [];
      for (const r of rows) {
        const files = videoFiles(r.fileList);
        const list = files.length ? files : [{ index: 0, path: r.name, size: Number(r.size) }];
        for (const f of list) {
          let ep = parseEpisode(f.path);
          if (!ep && list.length === 1) {
            const s = numOf(r.season), e = numOf(r.episode);
            ep = s != null && e != null ? { season: s, episode: e } : parseEpisode(r.name);
          }
          sources.push({ torrentId: r.id, fileIndex: f.index, season: ep?.season ?? null, episode: ep?.episode ?? null, size: f.size, seeders: r.seeders, resolution: r.resolution ?? null, language: r.language ?? null, label: baseName(f.path), tech: detailOf.get(r.id)?.tech ?? null });
        }
      }
      const groups = sourcesByEpisode(sources);
      // Toutes les releases d'un épisode sont proposées avant la lecture ; celle qui est lue par défaut est la recommandée.
      const optionsOf = (s: EpisodeSource) => {
        const group = (groups.get(`${s.season}:${s.episode}`) ?? [s]).slice(0, 8);
        const j = judge(group);
        return group.map((o) => ({
          torrentId: o.torrentId, fileIndex: o.fileIndex, size: o.size, seeders: o.seeders, health: vodHealth(o.seeders), resolution: o.resolution, quality: qualityLabel(o.resolution),
          language: o.language, audioLanguages: detailOf.get(o.torrentId)?.audioLanguages ?? [], subtitleNames: detailOf.get(o.torrentId)?.subtitleNames ?? [], tech: o.tech ?? null,
          ...j(o), ...progressOf(o.torrentId, o.fileIndex),
        }));
      };
      episodes = bestPerEpisode(sources, ctx).slice(0, 600).map((s) => {
        const options = s.season != null && s.episode != null ? optionsOf(s) : [];
        const rec = options.find((o) => o.recommended) ?? options[0];
        return {
          season: s.season, episode: s.episode, label: episodeLabel(s.season, s.episode) || 'Épisode', torrentId: s.torrentId, fileIndex: s.fileIndex,
          size: s.size, seeders: s.seeders, health: vodHealth(s.seeders), resolution: s.resolution, quality: qualityLabel(s.resolution), language: s.language,
          audioLanguages: detailOf.get(s.torrentId)?.audioLanguages ?? [], fit: rec?.fit ?? null, startSeconds: rec?.startSeconds ?? null, ...progressOf(s.torrentId, s.fileIndex),
          options,
        };
      });
    }

    // Image d'aperçu, titre et résumé de chaque épisode (TMDB, puis TVmaze, puis TheTVDB) : copiés sur Seeduction ; au plus 2,5 s d'attente à la première ouverture.
    // Quand aucun fournisseur n'a d'image pour un épisode (fréquent pour les séries d'ici), la grande image de la série sert d'aperçu : toutes les lignes en ont une.
    if (episodes) {
      const seasons = [...new Set(episodes.map((e) => e.season).filter((n): n is number => typeof n === 'number'))];
      const info = t.metaSource && t.metaExternalId
        ? await this.episodeInfo.lookup({ source: t.metaSource, externalId: t.metaExternalId, imdbId: typeof m.imdbId === 'string' ? m.imdbId : null, title: titleOf(t), year: t.year ?? null }, seasons).catch(() => new Map())
        : new Map();
      const fallback = typeof m.backdrop === 'string' && m.backdrop ? m.backdrop : t.coverImage ?? null;
      episodes = episodes.map((e) => {
        const i = info.get(`${e.season}:${e.episode}`);
        return i ? { ...e, name: i.title, overview: i.overview, still: i.image ?? fallback, airDate: i.airDate, runtime: i.runtime } : { ...e, still: fallback };
      });
    }

    if (episodes) {
      const mine = await this.prisma.vodEpisodeFavorite.findMany({ where: { userId: viewer.userId, series: key.slice(0, 200) }, select: { slot: true } }).catch(() => [] as { slot: string }[]);
      const slots = new Set(mine.map((r) => r.slot));
      if (slots.size) episodes = episodes.map((e) => ({ ...e, favorite: slots.has(e.season != null && e.episode != null ? `${e.season}x${e.episode}` : `f${e.torrentId}:${e.fileIndex}`) }));
    }

    // Dans la même saga, et des titres du même genre (même catégorie de contenu).
    const cid = !xxx && m.collection?.id != null ? String(m.collection.id) : null;
    const genres = cleanGenres(t.genres, 6);
    const [sagaCards, similarCards] = await Promise.all([
      cid ? this.cardsOf(scope, { kinds: ['FILM'], saga: cid, sort: 'year_asc', limit: 20 }) : Promise.resolve(null),
      genres.length || xxx ? this.cardsOf(scope, { kinds: [kind === 'serie' ? 'SERIE' : 'FILM'], genre: genres[0], sort: 'seeders', limit: 18 }) : Promise.resolve(null),
    ]);
    const saga = sagaCards && sagaCards.items.length >= 2 ? { id: cid, name: String(m.collection?.name ?? '').replace(/\s*[-–:]?\s*(saga|collection)\s*$/i, '') || m.collection?.name, items: sagaCards.items } : null;
    const similar = (similarCards?.items ?? []).filter((i) => i.title !== myTitle && !rows.some((r) => r.id === i.id)).slice(0, 14);
    const inList = (await this.prisma.favorite.count({ where: { userId: viewer.userId, torrentId: { in: [t.id, ...rows.map((r) => r.id)] } } })) > 0;
    // Un pack de plusieurs vidéos (section XXX) : chacune se choisit, sinon seule la plus grosse serait jouable.
    const mainFiles = xxx ? videoFiles(t.fileList) : [];
    const clips = mainFiles.length > 1 ? mainFiles.slice(0, 200).map((f) => ({ torrentId: t.id as string, fileIndex: f.index, name: adultTitle(baseName(f.path)), size: f.size, ...progressOf(t.id, f.index) })) : undefined;

    const rating = Number(m.rating);

    // Le résumé : celui de la fiche, sinon celui d'une autre version du même titre, sinon une recherche chez le fournisseur (4 s au plus).
    let synopsis = typeof m.overview === 'string' ? m.overview.trim() : '';
    if (!synopsis && !xxx) {
      const sibs = await this.prisma.torrent.findMany({ where: { id: { in: rows.slice(0, 12).map((r: any) => r.id) } }, select: { metadata: true } }).catch(() => []);
      synopsis = String(sibs.map((s) => (s.metadata as any)?.overview).find((o) => typeof o === 'string' && o.trim()) ?? '').trim();
    }
    if (!synopsis && !xxx && t.metaSource && t.metaExternalId) {
      const found = this.episodeInfo.showOverview({ source: t.metaSource, externalId: t.metaExternalId }, kind === 'serie' ? 'tv' : 'movie').catch(() => null);
      synopsis = (await Promise.race([found, new Promise<null>((r) => setTimeout(() => r(null), 4000))])) ?? '';
    }

    // Distribution, équipe et studios de la fiche (les mêmes que sur le site) ; si cette version n'a pas de fiche complète, celle d'une autre version du même contenu.
    const ents = await this.prisma.torrentEntity.findMany({
      where: { torrentId: { in: [t.id, ...rows.slice(0, 8).map((r) => r.id)] }, role: { in: ['ACTOR', 'DIRECTOR', 'WRITER', 'PRODUCER', 'CREATOR', 'STUDIO', 'NETWORK'] } },
      orderBy: { position: 'asc' }, select: { torrentId: true, role: true, detail: true, entity: { select: { id: true, name: true, imageUrl: true } } },
    });
    const perTorrent = new Map<string, typeof ents>();
    for (const e of ents) perTorrent.set(e.torrentId, [...(perTorrent.get(e.torrentId) ?? []), e]);
    const crew = perTorrent.get(t.id)?.length ? perTorrent.get(t.id)! : [...perTorrent.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    const people = (...roles: string[]) => crew.filter((e) => roles.includes(e.role)).map((e) => ({ id: e.entity.id, name: e.entity.name, photo: e.entity.imageUrl ?? null, character: e.detail ?? null }));
    const community = await this.live.ratingOf(viewer.userId, key);
    const strs = (v: unknown, n: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x).slice(0, n) : []);
    // Bande-annonce : celle de cette version, sinon celle d'une autre version du même titre, sinon une recherche tout de suite (TMDB, toutes langues) : l'application en propose toujours une quand elle existe
    const okTrailer = (x: any): { key: string; name: string | null } | null => (typeof x?.key === 'string' && /^[\w-]{6,20}$/.test(x.key) ? { key: x.key, name: typeof x.name === 'string' ? x.name.slice(0, 120) : null } : null);
    let found = xxx ? null : okTrailer(m.trailer);
    if (!found && !xxx) {
      const sibs = await this.prisma.torrent.findMany({ where: { id: { in: rows.slice(0, 12).map((r: any) => r.id) } }, select: { metadata: true } }).catch(() => []);
      for (const s of sibs) { found = okTrailer((s.metadata as any)?.trailer); if (found) break; }
    }
    if (!found && !xxx) found = okTrailer(await Promise.race([this.metadata.ensureTrailer(t.id).catch(() => null), new Promise((r) => setTimeout(() => r(null), 4000))]));
    const trailerKey = found?.key ?? null;
    return {
      id: t.id, title: myTitle, year: t.year ?? null, kind, cover: t.coverImage ?? null, inList, ...(xxx ? { adult: true } : {}), ...(clips ? { clips } : {}),
      tagline: typeof m.tagline === 'string' && m.tagline.trim() ? m.tagline.trim() : null,
      trailer: trailerKey ? { key: trailerKey, name: found?.name ?? null } : null,
      released: typeof m.releaseDate === 'string' ? m.releaseDate : null,
      countries: strs(m.countries, 4), languages: strs(m.languages, 4), status: typeof m.status === 'string' ? m.status : null,
      imdbId: typeof m.imdbId === 'string' ? m.imdbId : null, seasons: Number(m.seasons) || null, episodesCount: Number(m.episodes) || null,
      gallery: strs(m.gallery, 8),
      cast: people('ACTOR').slice(0, 16), directors: people('DIRECTOR', 'CREATOR').slice(0, 4), writers: people('WRITER').slice(0, 4), producers: people('PRODUCER').slice(0, 4),
      studios: crew.filter((e) => e.role === 'STUDIO' || e.role === 'NETWORK').map((e) => e.entity.name).slice(0, 5),
      // La chaîne ou la plateforme d'origine, à part (l'application la retire alors de la ligne « Studios »).
      networks: crew.filter((e) => e.role === 'NETWORK').map((e) => e.entity.name).slice(0, 3),
      community,
      backdrop: typeof m.backdrop === 'string' ? m.backdrop : null,
      synopsis: synopsis || null,
      rating: Number.isFinite(rating) && rating > 0 ? Math.round(rating * 10) / 10 : null,
      runtime: Number(m.runtime) || null,
      ageRating: xxx ? null : ageLabel(m),
      genres,
      versions: versionsOut, ...(episodes ? { episodes } : {}), saga, similar,
      connection: { mbps: prefs.mbps ?? null, minutes },
    };
  }

  /** Les autres releases offertes qui contiennent le même film ou le même épisode. */
  private sameContentOptions(rows: any[], ref: EpisodeRef | null): Alternative[] {
    return rows.filter((r) => r.seeders >= 1).flatMap((r) => {
      const file = matchingFile({ name: r.name, season: r.season, episode: r.episode, fileList: r.fileList, size: Number(r.size) }, ref);
      return file ? [{ torrentId: r.id as string, fileIndex: file.fileIndex, size: file.size, seeders: r.seeders as number, resolution: r.resolution ?? null, language: r.language ?? null }] : [];
    });
  }

  /** Une position prise sur une version qui n'est plus offerte (plus de seeder, retirée) passe à la version offerte la plus proche : « Reprendre » reste proposé. */
  private async carryPositions(userId: string, t: any, rows: any[], progress: Map<string, { positionSeconds: number; durationSeconds: number | null }>) {
    if (!t.metaSource || !t.metaExternalId) return;
    const offered = rows.filter((r) => r.seeders >= 1);
    if (!offered.length) return;
    const left = await this.prisma.playbackPosition.findMany({
      where: { userId, torrentId: { notIn: offered.map((r) => r.id as string) }, torrent: { metaSource: t.metaSource, metaExternalId: t.metaExternalId } },
      orderBy: { updatedAt: 'desc' }, take: 40,
      select: { fileIndex: true, positionSeconds: true, durationSeconds: true, torrent: { select: { id: true, name: true, season: true, episode: true, fileList: true, size: true, resolution: true, language: true } } },
    });
    for (const p of left) {
      const options = this.sameContentOptions(offered, episodeRefOf(p.torrent, p.fileIndex));
      if (options.some((o) => progress.has(`${o.torrentId}:${o.fileIndex}`))) continue; // une version offerte a déjà sa position
      const { best } = pickAlternatives({ torrentId: p.torrent.id, size: Number(p.torrent.size), resolution: p.torrent.resolution, language: p.torrent.language }, options);
      if (best) progress.set(`${best.torrentId}:${best.fileIndex}`, p);
    }
  }

  /**
   * La lecture d'une version bloque : combien la partagent encore, ce qu'elle demande comme débit, et quoi proposer à la place (même film ou même épisode).
   * Demandé par l'application seulement quand ça bloque, une fois.
   */
  async alternatives(viewer: VodViewer, torrentId: string, fileIndexRaw: unknown) {
    await this.assertAccess(viewer.accountId);
    const id = String(torrentId ?? '');
    const current = await this.prisma.torrent.findUnique({ where: { id }, select: { name: true, season: true, episode: true, fileList: true, size: true, seeders: true, status: true, resolution: true, language: true, durationMinutes: true, metadata: true } });
    const none = { removed: true, seeders: 0, bitrateMbps: null as number | null, best: null, lighter: null };
    if (!current) return none;
    const removed = current.status !== 'APPROVED';
    // Un titre qui n'est pas offert à ce profil (ou qui n'est pas une vidéo) : rien à proposer. Le NIP manquant (423) remonte tel quel.
    const group = await this.loadGroup(viewer, id, true).catch((e) => { if (e instanceof NotFoundException) return null; throw e; });
    if (!group) return { ...none, removed };
    const fileIndex = Math.max(0, Math.floor(Number(fileIndexRaw)) || 0);
    const ref = episodeRefOf(current, fileIndex);
    const size = matchingFile({ ...current, size: Number(current.size) }, ref)?.size ?? Number(current.size);
    const minutes = Number(current.durationMinutes) || Number(metaOf(current).runtime) || (ref ? 45 : 110);
    const { best, lighter } = pickAlternatives({ torrentId: id, size, resolution: current.resolution, language: current.language }, this.sameContentOptions(group.rows, ref));
    const out = (o: Alternative | null) => (o ? { torrentId: o.torrentId, fileIndex: o.fileIndex, size: o.size, seeders: o.seeders, quality: qualityLabel(o.resolution), language: o.language } : null);
    return { removed, seeders: removed ? 0 : current.seeders, bitrateMbps: Math.round((size * 8) / (minutes * 60) / 1e5) / 10, best: out(best), lighter: out(lighter) };
  }

  /**
   * « Et maintenant ? » à la fin d'un film : quelques titres proches de celui qu'on vient de regarder, chacun avec sa raison (« Même saga que… », « Réalisé par… »).
   * Seulement ce que ce profil a le droit de voir ; rien pour la section XXX (le titre ne s'affiche pas hors de sa section). Liste vide quand rien ne ressemble vraiment.
   */
  async after(viewer: VodViewer, torrentId: string) {
    await this.assertAccess(viewer.accountId);
    const id = String(torrentId ?? '');
    const group = await this.loadGroup(viewer, id, true).catch((e) => { if (e instanceof NotFoundException) return null; throw e; });
    if (!group || group.xxx) return { items: [] as (VodItem & { reason: string })[] };
    const found = (await this.recommendations.forUser(viewer.userId, { basedOn: id, limit: 16 }).catch(() => [] as any[])) as any[];
    const picks = found.filter((x) => x?.id && x.reason && x.reason !== 'Populaire en ce moment' && !group.rows.some((r: any) => r.id === x.id));
    const cards = await this.idsRail(group.scope, picks.map((x) => x.id), 16);
    const reasons = new Map<string, string>(picks.map((x) => [x.id as string, String(x.reason)]));
    // Il faut une image pour faire de l'effet : celles qui en ont une d'abord, quatre au plus.
    const shown = [...cards.filter((c) => c.backdrop || c.cover), ...cards.filter((c) => !c.backdrop && !c.cover)].slice(0, 4);
    return { items: shown.map((c) => ({ ...c, reason: reasons.get(c.id) ?? '' })) };
  }

  /** Les épisodes disponibles de la série à laquelle appartient ce torrent, avec la taille des saisons d'après la fiche. */
  private async seriesState(viewer: VodViewer, torrentId: string) {
    const { t, rows, xxx } = await this.loadGroup(viewer, torrentId);
    if (xxx || kindOf(t) !== 'serie') throw new NotFoundException("Ce titre n'est pas une série");
    const sources: EpisodeSource[] = [];
    for (const r of rows) {
      const files = videoFiles(r.fileList);
      const list = files.length ? files : [{ index: 0, path: r.name, size: Number(r.size) }];
      for (const f of list) {
        let ep = parseEpisode(f.path);
        if (!ep && list.length === 1) { const s = numOf(r.season), e = numOf(r.episode); ep = s != null && e != null ? { season: s, episode: e } : parseEpisode(r.name); }
        sources.push({ torrentId: r.id, fileIndex: f.index, season: ep?.season ?? null, episode: ep?.episode ?? null, size: f.size, seeders: r.seeders, resolution: r.resolution ?? null, language: r.language ?? null, label: baseName(f.path) });
      }
    }
    const best = bestPerEpisode(sources).filter((e) => e.season != null && e.episode != null);
    const sizes: Record<number, number> = {};
    const list = metaOf(t).seasonList;
    if (Array.isArray(list)) for (const x of list) if (Number.isInteger(x?.number) && Number(x?.episodeCount) > 0) sizes[x.number] = Number(x.episodeCount);
    return { t, best, sources, sizes, title: titleOf(t), cover: t.coverImage ?? null, categoryId: t.categoryId as string | null };
  }

  private async requestState(accountId: string, show: string, ep: { season: number; episode: number }) {
    const code = episodeLabel(ep.season, ep.episode);
    const hit = await this.prisma.torrentRequest.findFirst({
      where: { filledById: null, title: { contains: code, mode: 'insensitive' }, AND: [{ title: { contains: show.slice(0, 40), mode: 'insensitive' } }] },
      orderBy: { createdAt: 'asc' }, select: { requestedById: true, createdAt: true },
    });
    return hit ? { state: hit.requestedById === accountId ? ('mine' as const) : ('others' as const), at: hit.createdAt } : null;
  }

  /**
   * Après (ou pendant) un épisode : le bon épisode suivant, sans en sauter un. S'il manque (mais qu'un plus tardif existe, ou que rien ne suit), la réponse le dit, avec l'état de la demande
   * déjà faite sur le site (par le membre ou par un autre), pour que l'application propose d'en faire une.
   */
  async next(viewer: VodViewer, torrentId: string, fileIndexRaw: unknown, lang: string | null = null) {
    await this.assertAccess(viewer.accountId);
    const st = await this.seriesState(viewer, String(torrentId ?? ''));
    const cur = st.best.find((e) => e.torrentId === String(torrentId) && e.fileIndex === (Math.floor(Number(fileIndexRaw)) || 0))
      ?? (() => { const r = st.best.find((e) => e.torrentId === String(torrentId)); return r; })();
    // Un épisode qui n'est plus la meilleure version (une autre release l'a remplacé) : on retrouve son numéro dans le torrent lui-même.
    let curRef = cur && cur.season != null && cur.episode != null ? { season: cur.season, episode: cur.episode } : null;
    if (!curRef) {
      const tr = await this.prisma.torrent.findUnique({ where: { id: String(torrentId) }, select: { name: true, season: true, episode: true, fileList: true } });
      const f = tr ? videoFiles(tr.fileList)[Math.max(0, Math.floor(Number(fileIndexRaw)) || 0)] : null;
      const e = (f && parseEpisode(f.path)) || (tr && numOf(tr.season) != null && numOf(tr.episode) != null ? { season: numOf(tr.season)!, episode: numOf(tr.episode)! } : null) || (tr ? parseEpisode(tr.name) : null);
      curRef = e;
    }
    if (!curRef) return { status: 'end' as const, missing: [], show: st.title };
    const r = nextEpisode(st.best.map((e) => ({ season: e.season!, episode: e.episode! })), curRef, st.sizes);
    let nextSrc = r.next ? st.best.find((e) => e.season === r.next!.season && e.episode === r.next!.episode) : null;
    // Parmi les versions de cet épisode : celle qui garde la langue qu'on écoute, sinon la langue préférée.
    if (nextSrc) {
      const versions = st.sources.filter((s) => s.season === r.next!.season && s.episode === r.next!.episode);
      nextSrc = pickRecommended(keepLanguage(versions, st.t.language, lang), { lang }) ?? nextSrc;
    }
    const missing = await Promise.all(r.missing.map(async (m) => ({ ...m, label: episodeLabel(m.season, m.episode), request: await this.requestState(viewer.accountId, st.title, m) })));
    // Image d'aperçu, titre et résumé de l'épisode suivant (copiés sur Seeduction : la carte « épisode suivant » du lecteur les montre).
    let info: { title?: string | null; overview?: string | null; image?: string | null; runtime?: number | null } | null = null;
    if (nextSrc && st.t.metaSource && st.t.metaExternalId) {
      const m = metaOf(st.t);
      const found = await this.episodeInfo.lookup({ source: st.t.metaSource, externalId: st.t.metaExternalId, imdbId: typeof m.imdbId === 'string' ? m.imdbId : null, title: titleOf(st.t), year: st.t.year ?? null }, [nextSrc.season as number]).catch(() => new Map());
      info = found.get(`${nextSrc.season}:${nextSrc.episode}`) ?? null;
    }
    return {
      status: r.status, show: st.title, cover: st.cover, current: { ...curRef, label: episodeLabel(curRef.season, curRef.episode) },
      next: nextSrc ? { season: nextSrc.season, episode: nextSrc.episode, label: episodeLabel(nextSrc.season, nextSrc.episode), torrentId: nextSrc.torrentId, fileIndex: nextSrc.fileIndex, health: vodHealth(nextSrc.seeders), name: info?.title ?? null, overview: info?.overview ?? null, still: info?.image ?? null, runtime: info?.runtime ?? null } : null,
      missing,
    };
  }

  /**
   * Au lancement d'un épisode : est-il dans une autre langue que les épisodes déjà regardés de cette série ? Si oui, et s'il existe une version
   * de cet épisode dans la langue d'avant, elle est proposée. Rien pour un épisode déjà commencé (le choix est fait).
   */
  async languageCheck(viewer: VodViewer, torrentId: string, fileIndexRaw: unknown, lang: string | null = null) {
    await this.assertAccess(viewer.accountId);
    const none = { warning: null };
    const t = await this.prisma.torrent.findUnique({ where: { id: String(torrentId ?? '') }, select: { id: true, name: true, language: true, resolution: true, metaSource: true, metaExternalId: true, season: true, episode: true } });
    if (!t?.metaSource || !t.metaExternalId || !(t.season || t.episode || parseEpisode(t.name))) return none;
    const fileIndex = Math.max(0, Math.floor(Number(fileIndexRaw)) || 0);
    const same = { metaSource: t.metaSource, metaExternalId: t.metaExternalId };
    const seen = await this.prisma.playbackPosition.findMany({
      where: { userId: viewer.userId, positionSeconds: { gt: 60 }, torrent: same }, orderBy: { updatedAt: 'desc' }, take: 200,
      select: { torrentId: true, fileIndex: true, torrent: { select: { language: true, season: true, episode: true } } },
    });
    if (seen.some((p) => p.torrentId === t.id && p.fileIndex === fileIndex)) return none;
    // les autres épisodes seulement : une autre version de celui-ci ne compte pas
    const others = seen.filter((p) => !(t.season && t.episode && p.torrent.season === t.season && p.torrent.episode === t.episode));
    const current = heardLanguage(t.language, lang);
    const before = languageBreak(current, others.map((p) => heardLanguage(p.torrent.language, lang)));
    if (!current || !before) return none;
    let other: { torrentId: string; fileIndex: number } | null = null;
    if (t.season && t.episode) {
      const hidden = await this.adult.adultCategoryIds();
      const versions = await this.prisma.torrent.findMany({
        where: { ...same, status: 'APPROVED', seeders: { gte: 1 }, id: { not: t.id }, season: t.season, episode: t.episode, ...(hidden.length ? { categoryId: { notIn: hidden } } : {}) },
        take: 20, select: { id: true, language: true, resolution: true, seeders: true, fileList: true },
      });
      const best = pickRelease(versions.filter((v) => heardLanguage(v.language, lang) === before), t);
      if (best) other = { torrentId: best.id, fileIndex: videoFiles(best.fileList)[0]?.index ?? 0 };
    }
    return { warning: { previous: HEARD_NAMES[before], current: HEARD_NAMES[current], other } };
  }

  /** Demande automatique, sur le site, d'un épisode qui manque. Une demande déjà faite (par ce membre ou un autre) n'est pas dupliquée : on le dit. */
  async requestEpisode(viewer: VodViewer, torrentId: string, seasonRaw: unknown, episodeRaw: unknown) {
    await this.assertAccess(viewer.accountId);
    const season = Math.floor(Number(seasonRaw)), episode = Math.floor(Number(episodeRaw));
    if (!(season >= 0 && season < 200 && episode >= 1 && episode < 2000)) throw new BadRequestException('Épisode invalide');
    const st = await this.seriesState(viewer, String(torrentId ?? ''));
    if (st.best.some((e) => e.season === season && e.episode === episode)) throw new ConflictException('Cet épisode est déjà disponible : réessaie de le lire.');
    const label = episodeLabel(season, episode);
    const existing = await this.requestState(viewer.accountId, st.title, { season, episode });
    if (existing) return { status: existing.state === 'mine' ? 'already-mine' : 'already-others', label, at: existing.at };
    await this.prisma.torrentRequest.create({
      data: {
        title: `${st.title} ${label}`.slice(0, 200), description: "Demande automatique depuis Seeduction TV : cet épisode manquait au catalogue.",
        requestedById: viewer.accountId, categoryId: st.categoryId, // sans langue ni qualité : n'importe quelle release de l'épisode la comble
      },
    });
    return { status: 'created', label, at: new Date() };
  }

  /** Note interne de 1 à 5 étoiles (0 : retirer ma note) ; rend la moyenne des membres. */
  async rate(viewer: VodViewer, torrentId: string, scoreRaw: unknown) {
    await this.assertAccess(viewer.accountId);
    const score = Math.max(0, Math.min(5, Math.round(Number(scoreRaw) || 0)));
    const { t, key } = await this.loadGroup(viewer, String(torrentId ?? ''));
    await this.live.setRating(viewer.userId, { key, torrentId: t.id, title: titleOf(t), cover: t.coverImage ?? null, kind: kindOf(t) }, score);
    await this.live.setSiteRating(viewer.userId, t.id, score); // la même note sur le site
    return this.live.ratingOf(viewer.userId, key);
  }

  /** « As-tu aimé cet épisode ? » : un pouce (like true/false, absent pour le retirer). Compte aussi pour la note de la série tant qu'elle n'est pas notée en étoiles. */
  async voteEpisode(viewer: VodViewer, torrentId: string, fileIndexRaw: unknown, like: unknown) {
    await this.assertAccess(viewer.accountId);
    const { t, key } = await this.loadGroup(viewer, String(torrentId ?? ''));
    const fileIndex = Math.max(0, Math.floor(Number(fileIndexRaw) || 0));
    await this.live.voteEpisode(viewer.userId, { key, torrentId: t.id, fileIndex, title: titleOf(t), cover: t.coverImage ?? null }, typeof like === 'boolean' ? like : null);
    return this.live.feeling(viewer.userId, key, t.id, fileIndex);
  }

  /** Ce qu'il reste à demander à la fin d'un épisode, d'un film ou d'une série : mon pouce pour ce fichier et ma note en étoiles du titre. */
  async feeling(viewer: VodViewer, torrentId: string, fileIndexRaw: unknown) {
    await this.assertAccess(viewer.accountId);
    const { t, key } = await this.loadGroup(viewer, String(torrentId ?? ''));
    return this.live.feeling(viewer.userId, key, t.id, Math.max(0, Math.floor(Number(fileIndexRaw) || 0)));
  }

  /**
   * Bande-annonce d'une affiche sur laquelle le membre s'arrête (aperçu au survol, comme YouTube) : seulement la clé de la vidéo, jamais pour la section adulte.
   * Sans bande-annonce connue, une recherche tout de suite (limitée à une par heure et par titre) ; sinon `key` est nul et l'affiche reste telle quelle.
   */
  async previewTrailer(viewer: VodViewer, id: string): Promise<{ key: string | null }> {
    await this.assertAccess(viewer.accountId);
    const t = await this.prisma.torrent.findFirst({ where: { id: String(id ?? ''), status: 'APPROVED' }, select: { categoryId: true, metadata: true } });
    if (!t || (await this.adult.adultCategoryIds()).includes(t.categoryId as string)) return { key: null };
    const keyOf = (x: any): string | null => (typeof x?.key === 'string' && /^[\w-]{6,20}$/.test(x.key) ? x.key : null);
    const found = keyOf((t.metadata as any)?.trailer) ?? keyOf(await Promise.race([this.metadata.ensureTrailer(String(id)).catch(() => null), new Promise((r) => setTimeout(() => r(null), 3000))]));
    return { key: found };
  }

  /** Une personne de la distribution : sa photo et ses films et séries disponibles. */
  async person(viewer: VodViewer, id: string) {
    await this.assertAccess(viewer.accountId);
    const ent = await this.prisma.entity.findFirst({ where: { id: String(id ?? ''), type: 'PERSON' }, select: { id: true, name: true, imageUrl: true } });
    if (!ent) throw new NotFoundException('Personne introuvable');
    const links = await this.prisma.torrentEntity.findMany({ where: { entityId: ent.id, role: { in: ['ACTOR', 'DIRECTOR', 'WRITER', 'CREATOR', 'PRODUCER'] } }, select: { torrentId: true, role: true }, take: 600 });
    const { items } = links.length ? await this.cardsOf(await this.scopeFor(viewer), { ids: links.map((l) => l.torrentId), sort: 'year', limit: 60 }) : { items: [] as VodItem[] };
    return { id: ent.id, name: ent.name, photo: ent.imageUrl ?? null, roles: [...new Set(links.map((l) => l.role))], items };
  }

  /**
   * Parmi ces torrents, ceux qui ne sont plus offerts : supprimés du site ou rejetés. Un torrent sans seeder ou remis en attente reste en place
   * (l'appareil qui le garde peut justement le faire revivre).
   */
  async goneTorrents(raw: unknown): Promise<{ gone: string[] }> {
    const ids = Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64))].slice(0, 500) : [];
    if (!ids.length) return { gone: [] };
    const rows = await this.prisma.torrent.findMany({ where: { id: { in: ids }, status: { not: 'REJECTED' } }, select: { id: true } });
    const there = new Set(rows.map((r) => r.id));
    return { gone: ids.filter((id) => !there.has(id)) };
  }

  /** Jeton de lecture pour l'application : elle l'ouvre comme un lien seeduction://stream/<jeton> ; le .torrent remis porte `vod=1` (téléchargement non compté pour le spectateur). */
  async play(viewer: VodViewer, torrentId: string, fileIndexRaw: unknown) {
    const d = await this.decision(viewer.accountId);
    if (!d.reason) throw new ForbiddenException(this.refusal(d));
    const t = await this.prisma.torrent.findUnique({ where: { id: String(torrentId ?? '') }, select: { status: true, seeders: true, categoryId: true, fileList: true, genres: true, metadata: true } });
    if (!t || t.status !== 'APPROVED') throw new NotFoundException('Titre introuvable');
    // Profil pour enfants : la lecture elle-même est refusée (un lien, une carte ou une commande envoyée à l'appareil ne passent pas).
    if ((await this.isKid(viewer)) && ((await this.adult.adultCategoryIds()).includes(t.categoryId as string) || !isKidRelease(t.genres, t.metadata))) throw new NotFoundException(KIDS_REFUSAL);
    // Contenu adulte : activé dans le compte ET NIP saisi sur l'appareil (423, jamais 403 : l'application ne doit pas se déconnecter).
    if ((await this.adult.adultCategoryIds()).includes(t.categoryId as string)) await this.gate.assertOpen(viewer.userId, viewer.adultPass);
    if (isDiscCopy(t.fileList)) throw new ConflictException(DISC_REFUSAL);
    if (t.seeders < 1) throw new ConflictException('Plus aucun seeder pour cette version : réessaie plus tard ou choisis-en une autre.');
    const n = Array.isArray(t.fileList) ? t.fileList.length : 1;
    const fileIndex = Math.max(0, Math.min(Math.floor(Number(fileIndexRaw) || 0), Math.max(0, n - 1)));
    // Fin de l'ouverture à tous : on finit ce qui était commencé, sans lancer de nouveau titre (409, jamais 403 : l'application reste connectée).
    if (d.reason === 'grace' && !(await startedDuringOpening(this.prisma, viewer.accountId, String(torrentId), d.opening!.since, fileIndex))) {
      throw new ConflictException("L'accès libre est terminé : tu peux finir ce que tu avais commencé, mais plus lancer de nouveau titre.");
    }
    const token = this.streams.createPlaySession(viewer.accountId, String(torrentId), fileIndex, viewer.userId, true);
    vodPlays.mark(viewer.accountId, String(torrentId)); // le tracker ne tient pour « non compté » que ce que l'application vient de lancer
    return { token };
  }
}

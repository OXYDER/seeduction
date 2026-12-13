import { Injectable, BadRequestException, ForbiddenException, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FACETS, facetKeysFor, normalizeAttrs } from '../common/utils/facet-schema';
import { detectAttrs } from '../common/utils/attr-detect';
import { TeamsService } from '../teams/teams.service';
import { AdultService } from '../adult/adult.service';
import { PrismaService } from '../common/prisma.service';
import { parseTorrentFile, rewriteTorrentForUser, sanitizeTorrentForUpload } from '../common/utils/torrent-file';
import { MetadataService } from '../metadata/metadata.service';
import { parseCoverage } from '../common/utils/coverage';
import { languageAtoms, normalizeLanguage, storedValuesFor } from '../common/utils/language';
import { dubbedWhere, quebecCandidateWhere, quebecVerdict } from '../common/utils/quebec';
import { audioLanguageNames } from '../common/utils/language-names';
import { torznabTopOf } from '../torznab/torznab-core';
import { extractInstallNotes } from '../common/utils/install-notes';
import { audioOf } from '../importer/audio-codec';
import { subtitlesOf } from '../common/utils/subtitles';
import { containerOf } from '../common/utils/container-format';
import { isWellFormedName, suggestReleaseNames } from '../common/utils/release-names';
import { groupKeyOf } from './group-key';
import { RELEASE_EXTENSION_SQL, stripReleaseExtension } from '../common/utils/release-name';
import { Cron } from '@nestjs/schedule';
import * as fs from 'fs/promises';
import * as path from 'path';
import { parsePeerClient } from '../common/utils/peer-client';
import { stripNul } from '../common/utils/strip-nul';
import { contentMismatch } from '../common/utils/content-check';
import { chargeUploaderFreeleech, refundUploaderFreeleech } from '../common/utils/freeleech-cost';

const STORAGE_DIR = process.env.TORRENT_STORAGE_DIR ?? './storage/torrents';
const ANNOUNCE_BASE_URL = process.env.ANNOUNCE_BASE_URL ?? 'https://tracker.example.com/tracker';

export interface TorrentFilters {
    /** Filtres propres à la catégorie : { clé: [valeurs acceptées] } (OU entre les valeurs d'une clé, ET entre les clés). */
    attrFilters?: Record<string, string[]>;
    /** Section adulte : un studio, par son nom. */
    studio?: string;
    categoryId?: string; search?: string; uploaderId?: string; page?: number; pageSize?: number;
    sort?: string;
    order?: 'asc' | 'desc';
    minSize?: number; maxSize?: number; minSeeders?: number; maxSeeders?: number;
    year?: number; language?: string; resolution?: string; codec?: string;
    hdr?: boolean; audio?: string; source?: string; containerFormat?: string; origin?: string; genre?: string;
    entityId?: string; role?: string; hideAnonymous?: boolean; viewerId?: string;
    /** Torznab (Prowlarr, Sonarr, Radarr...) : plusieurs catégories d'un coup, mots de recherche indépendants de la ponctuation, saison / épisode, fiche TMDB, gratuits seulement. */
    categoryIds?: string[]; searchTokens?: string[]; season?: number; episode?: number; tmdbId?: string; freeleechOnly?: boolean;
    /** all = torrents actifs (défaut) ; noseeders = approuvés sans seeder ; dead = retirés des listes après une longue inactivité. */
    state?: 'noseeders' | 'dead';
    /** Ajoutés dans les dernières 24h / 7 jours / 30 jours (Accueil : Derniers torrents / Les plus populaires). */
    period?: 'day' | 'week' | 'month';
    /** Section « Québec Only » : films, séries et émissions du Québec (production) et/ou en version québécoise (VFQ), repérés d'après l'origine, la langue et la fiche. */
    quebec?: boolean;
    /** Filtre « Doublage québécois » : version VFQ d'une œuvre d'ailleurs. */
    dubbing?: boolean;
  }

/** Inclusions communes à toutes les listes de torrents (Parcourir, favoris, collections, recommandations...). */
export const LIST_INCLUDE = {
  // parent.contentKind : nécessaire pour savoir si une sous-catégorie sans contentKind propre (héritée du
  // parent) est de la vidéo, afin d'afficher ou non le bouton "Visionner" dans la liste.
  category: { include: { parent: { select: { slug: true, name: true, contentKind: true } } } },
  uploader: { select: { id: true, username: true } },
  _count: { select: { comments: true } }, // nombre de commentaires affiché dans les listes
} as const;

/**
 * Ce que charge une liste de torrents : toutes les colonnes SAUF les plus lourdes (description, NFO, liste complète des fichiers, chemin du .torrent, titres de recherche,
 * fiche de métadonnées complète), qui peuvent peser des dizaines de ko par torrent et ne servent que sur la fiche. Le nombre de fichiers et les quelques champs de la fiche
 * utilisés par les listes (synopsis, image de fond, titre, durée) sont lus à part, en une seule petite requête (voir `attachListExtras`).
 * Les colonnes sont déduites du schéma : un champ ajouté plus tard apparaît tout seul dans les listes.
 */
const LIST_SKIP = new Set(['description', 'nfo', 'fileList', 'filePath', 'searchTitles', 'metadata']);
export const LIST_SELECT: any = {
  ...Object.fromEntries(Object.values(Prisma.TorrentScalarFieldEnum).filter((k) => !LIST_SKIP.has(k)).map((k) => [k, true])),
  ...LIST_INCLUDE,
};

/** Complète des lignes lues avec `LIST_SELECT` : `fileCount` et une version légère de `metadata` (ce que `toListRow` en extrait), sans transférer les JSON complets. */
export async function attachListExtras<T extends { id: string }>(prisma: PrismaService, rows: T[]): Promise<(T & { metadata: any; fileCount: number })[]> {
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.map((r) => r.id))];
  const extra = await prisma.$queryRaw<{ id: string; fileCount: number; overview: string | null; backdrop: string | null; title: string | null; runtime: string | null; kind: string | null; rating: string | null }[]>`
    SELECT id,
      CASE WHEN jsonb_typeof("fileList") = 'array' THEN jsonb_array_length("fileList") ELSE 0 END AS "fileCount",
      left(metadata->>'overview', 1000) AS overview, metadata->>'backdrop' AS backdrop, metadata#>>'{titles,0,title}' AS title, metadata->>'runtime' AS runtime, metadata->>'kind' AS kind, metadata->>'rating' AS rating
    FROM "Torrent" WHERE id = ANY(${ids}::text[])`;
  const byId = new Map(extra.map((e) => [e.id, e]));
  return rows.map((r) => {
    const e = byId.get(r.id);
    const metadata = e ? { overview: e.overview ?? undefined, backdrop: e.backdrop ?? undefined, titles: e.title ? [{ title: e.title }] : undefined, runtime: e.runtime ?? undefined, kind: e.kind ?? undefined, rating: e.rating ?? undefined } : null;
    return { ...r, metadata, fileCount: Number(e?.fileCount ?? 0) };
  });
}

/** Extrait du synopsis (infobulle, vue « détails ») + grande image de fond ; le JSON complet reste sur la fiche. */
export function toListRow({ metadata, ...t }: any) {
  const overview = (metadata as any)?.overview;
  const synopsis = typeof overview === 'string' && overview.trim() ? overview.trim().replace(/\s+/g, ' ') : null;
  const backdrop = (metadata as any)?.backdrop;
  const mainTitle = (metadata as any)?.titles?.[0]?.title;
  const runtime = Number((metadata as any)?.runtime) || t.durationMinutes || null;
  const rawRating = Number((metadata as any)?.rating);
  // Note de la fiche (TMDB : sur 10 ; jeux et autres bases : sur 5), pour la vue « Confortable »
  const rating = Number.isFinite(rawRating) && rawRating > 0 ? rawRating : null;
  return { ...t, metaKind: (metadata as any)?.kind ?? null, runtime, rating, ratingMax: rating !== null ? (t.metaSource === 'tmdb' ? 10 : 5) : null, displayTitle: typeof mainTitle === 'string' && mainTitle.trim() ? mainTitle.trim() : null, backdrop: typeof backdrop === 'string' ? backdrop : null, synopsis: synopsis && synopsis.length > 320 ? `${synopsis.slice(0, 317).trimEnd()}…` : synopsis };
}

@Injectable()
export class TorrentsService implements OnModuleInit {
  private readonly log = new Logger(TorrentsService.name);

  constructor(private prisma: PrismaService, private metadata: MetadataService, private adult: AdultService, private teams: TeamsService) {}

  /** Garde-fou : les fichiers du torrent doivent convenir à la catégorie choisie (une vidéo ne va pas dans les livres, même si son titre dit « Livre »). */
  private async assertContentFits(categoryId: string, name: string, files: { path: string; size: number }[]) {
    const cat = await this.prisma.category.findUnique({ where: { id: categoryId }, select: { contentKind: true, parent: { select: { contentKind: true } } } });
    const why = contentMismatch(cat?.contentKind ?? cat?.parent?.contentKind, name, files);
    if (why) throw new BadRequestException(why);
  }

  /** Une catégorie principale qui a des sous-catégories n'est pas sélectionnable : il faut choisir une sous-catégorie. */
  private async assertSelectableCategory(categoryId: string) {
    const cat = await this.prisma.category.findUnique({ where: { id: categoryId }, select: { id: true, _count: { select: { children: true } } } });
    if (!cat) throw new BadRequestException('Catégorie introuvable');
    if (cat._count.children > 0) throw new BadRequestException('Choisissez une sous-catégorie (les catégories principales ne sont pas sélectionnables)');
  }

  async upload(params: {
    userId: string;
    fileBuffer: Buffer;
    name: string;
    description?: string;
    categoryId: string;
    tags: string[];
    anonymous: boolean;
    coverImage?: string;
    metaKind?: string;
    metaId?: string;
    year?: number;
    language?: string;
    resolution?: string;
    codec?: string;
    hdr?: boolean;
    audio?: string;
    source?: string;
    containerFormat?: string;
    origin?: string;
    fps?: number;
    durationMinutes?: number;
    season?: string;
    episode?: string;
    genres?: string[];
    videoType?: string;
    nfo?: string;
    /** Filtres de la catégorie choisis ou confirmés par le membre ; complétés par la détection automatique. */
    attrs?: unknown;
    /** Import automatique : un nom mal formé (espaces, résolution en majuscule, team isolée...) est remplacé par le nom standard proposé d'après les fichiers et le NFO. */
    standardizeName?: boolean;
    /** Torrent en freeleech : au choix de l'envoyeur, contre des points bonus (le personnel ne paie pas). */
    freeleech?: boolean;
  }) {
    // PostgreSQL refuse l'octet 0x00 : un NFO binaire ou un nom mal formé ferait échouer l'enregistrement.
    params = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'string' ? stripNul(v) : Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? stripNul(x) : x)) : v])) as typeof params;

    // On stocke (et on calcule l'info_hash sur) la version nettoyée : trackers
    // externes retirés, flag private forcé — voir sanitizeTorrentForUpload.
    let cleanBuffer: Buffer;
    let parsed: ReturnType<typeof parseTorrentFile>;
    try {
      cleanBuffer = sanitizeTorrentForUpload(params.fileBuffer);
      parsed = parseTorrentFile(cleanBuffer);
    } catch {
      throw new BadRequestException('Fichier .torrent invalide ou illisible');
    }

    const existing = await this.prisma.torrent.findUnique({ where: { infoHash: parsed.infoHash } });
    if (existing) throw new BadRequestException('Ce torrent existe déjà sur le tracker (dupe)');

    await fs.mkdir(STORAGE_DIR, { recursive: true });
    await this.assertSelectableCategory(params.categoryId);
    await this.assertContentFits(params.categoryId, params.name || parsed.name, parsed.files);
    const storedPath = path.join(STORAGE_DIR, `${parsed.infoHash}.torrent`);
    await fs.writeFile(storedPath, cleanBuffer);

    let rawName = params.name || parsed.name;
    if (params.standardizeName && !isWellFormedName(stripReleaseExtension(rawName))) {
      const best = suggestReleaseNames({ name: rawName, files: parsed.files, nfo: params.nfo }).suggestions[0];
      if (best) rawName = best.name;
    }
    const releaseName = stripReleaseExtension(rawName); // jamais d'extension de fichier (.mkv...) dans le titre
    const attrs = await this.resolveAttrs(params.categoryId, rawName, parsed.files, params.nfo, params.genres ?? [], params.attrs);
    const releaseGroup = await this.teams.noteRelease(releaseName); // team détectée dans le nom (créée automatiquement si elle est nouvelle)
    // Le freeleech d'envoyeur se paie en points bonus : débité juste avant l'enregistrement, rendu si l'enregistrement échoue.
    const paid = params.freeleech ? await chargeUploaderFreeleech(this.prisma, params.userId) : 0;
    let torrent: Awaited<ReturnType<typeof this.prisma.torrent.create>>;
    try {
    torrent = await this.prisma.torrent.create({
      data: {
        infoHash: parsed.infoHash,
        releaseGroup,
        name: releaseName,
        description: params.description,
        filePath: storedPath,
        size: BigInt(parsed.totalSize),
        fileList: parsed.files,
        categoryId: params.categoryId,
        uploaderId: params.userId,
        anonymousUpload: params.anonymous || !!(await this.prisma.user.findUnique({ where: { id: params.userId }, select: { anonymousUploads: true } }))?.anonymousUploads,
        coverImage: params.coverImage || null,
        freeleech: !!params.freeleech,
        tags: params.tags,
        year: params.year,
        language: normalizeLanguage(params.language),
        resolution: params.resolution,
        codec: params.codec,
        hdr: params.hdr ?? false,
        audio: params.audio,
        subtitles: subtitlesOf(releaseName, params.nfo ?? '', parsed.files),
        source: params.source,
        containerFormat: params.containerFormat || containerOf(parsed.files) || undefined,
        origin: params.origin,
        fps: params.fps,
        durationMinutes: params.durationMinutes,
        season: params.season,
        episode: params.episode,
        genres: params.genres ?? [],
        videoType: params.videoType,
        attrs: attrs as any,
        ...(params.nfo ? { nfoFile: { create: { content: params.nfo } } } : {}),
      },
    });
    } catch (e) {
      await refundUploaderFreeleech(this.prisma, params.userId, paid);
      throw e;
    }

    // Fiche complète (acteurs, studios, genres...) : ne doit jamais faire échouer l'upload.
    if (params.metaKind && params.metaId) {
      try {
        await this.metadata.attach(torrent.id, params.metaKind, params.metaId);
      } catch {
        // La fiche pourra être rattachée plus tard ; le torrent lui-même est déjà enregistré.
      }
    }

    return torrent;
  }

  /**
   * Génère à la volée le .torrent avec l'announce URL personnalisée (passkey) de l'utilisateur qui télécharge.
   * `viaStream` marque l'announce comme venant du lecteur Seeduction (navigateur ou desktop) et non d'un vrai
   * téléchargement : le membre ne pourra jamais continuer à seeder une fois la vidéo fermée, donc le tracker n'en
   * tire aucune obligation « hit & run » (voir tracker.service.ts).
   */
  async getDownloadFile(torrentId: string, userId: string, opts?: { viaStream?: boolean; vod?: boolean; viewerId?: string }): Promise<Buffer> {
    const torrent = await this.prisma.torrent.findUnique({ where: { id: torrentId } });
    if (!torrent) throw new NotFoundException('Torrent introuvable');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Utilisateur introuvable');
    // Le staff ne garde l'accès que pour modérer (torrent pas encore approuvé) : un torrent adulte publié reste fermé à qui n'a pas activé l'option, même par lien direct.
    // (sauf pour l'uploader lui-même : le robot de l'import remet en seed ses propres envois, même adultes)
    if (torrent.uploaderId !== userId && (torrent.status !== 'APPROVED' ? !['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(user.role) : true) && (await this.adult.hiddenFor(opts?.viewerId ?? userId)).includes(torrent.categoryId)) {
      throw new ForbiddenException('Ce contenu est réservé aux adultes : active-le dans ton profil.');
    }

    const original = await fs.readFile(torrent.filePath);
    const announceUrl = `${ANNOUNCE_BASE_URL}/${user.passkey}/announce${opts?.viaStream ? (opts.vod ? '?stream=1&vod=1' : '?stream=1') : ''}`;
    return rewriteTorrentForUser(original, announceUrl);
  }

  /** Résumé minimal (titre + pochette) pour l'affichage côté lecteur desktop (fenêtre Téléchargements). */
  async getSummary(torrentId: string) {
    return this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { id: true, name: true, coverImage: true } });
  }

  /** Torrents déjà présents qui ressemblent à celui qu'on s'apprête à envoyer (même fiche de métadonnées, ou même nom). */
  async findDuplicates(metaId?: string, name?: string, viewerId?: string) {
    const hiddenCategories = await this.adult.hiddenFor(viewerId);
    const or: any[] = [];
    if (metaId) or.push({ metaExternalId: metaId });
    if (name && name.trim().length >= 4) or.push({ name: { equals: name.trim(), mode: 'insensitive' } });
    if (or.length === 0) return [];
    return this.prisma.torrent.findMany({
      where: { status: { in: ['APPROVED', 'PENDING'] }, OR: or, ...(hiddenCategories.length ? { categoryId: { notIn: hiddenCategories } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: { id: true, name: true, size: true, year: true, resolution: true, language: true, seeders: true, status: true, coverImage: true },
    });
  }

  // ------------------------------------------------------------------ filtres propres à la catégorie (attrs)

  onModuleInit() {
    // Rattrapage : les torrents dont le titre se termine par une extension de fichier (.mkv...) la perdent (une seule fois, sans effet ensuite).
    setTimeout(() => {
      void this.prisma.$executeRaw`UPDATE "Torrent" SET name = regexp_replace(name, ${RELEASE_EXTENSION_SQL}, '', 'i') WHERE name ~* ${RELEASE_EXTENSION_SQL} AND length(regexp_replace(name, ${RELEASE_EXTENSION_SQL}, '', 'i')) >= 2`
        .then((n) => { if (n > 0) this.log.log(`${n} titre(s) de torrent sans extension de fichier`); })
        .catch((err) => this.log.warn(`Extensions des titres : ${err?.message}`));
    }, 5_000);
    // Les torrents déjà en base sont analysés en arrière-plan (nom, fichiers, NFO) pour que les filtres existent aussi pour eux.
    setTimeout(() => { void this.backfillAttrs().catch((err) => this.log.warn(`Analyse des filtres interrompue : ${err?.message}`)); }, 30_000);
  }

  /** Catégorie principale + sous-catégorie d'un torrent (ou de la catégorie choisie à l'envoi). */
  private async categoryPath(categoryId: string): Promise<{ top: string; leaf: string }> {
    const c = await this.prisma.category.findUnique({ where: { id: categoryId }, select: { name: true, parent: { select: { name: true } } } });
    return { top: c?.parent?.name ?? c?.name ?? '', leaf: c?.name ?? '' };
  }

  /** Valeurs fournies par le membre (validées contre le schéma) complétées par ce que la détection a trouvé. */
  private async resolveAttrs(categoryId: string, name: string, files: { path: string; size: number }[], nfo: string | undefined, genres: string[], provided: unknown) {
    const { top, leaf } = await this.categoryPath(categoryId);
    const allowed = facetKeysFor(top, leaf);
    const chosen = normalizeAttrs(provided, allowed);
    const detected = detectAttrs({ name, files, nfo, top, leaf, metaGenres: genres });
    return { ...detected, ...chosen };
  }

  /**
   * Noms de release proposés. Soit pour un envoi en cours (nom, fichiers, NFO et fiche fournis par le formulaire), soit pour un torrent existant
   * (`torrentId` : son envoyeur ou l'équipe ; les fichiers, le NFO et la fiche sont lus en base).
   */
  async releaseNames(user: { userId: string; role?: string }, input: { torrentId?: string; name?: string; files?: { path: string; size?: number }[]; nfo?: string; title?: string; year?: number }) {
    if (input.torrentId) {
      const t = await this.prisma.torrent.findUnique({ where: { id: input.torrentId }, select: { name: true, fileList: true, uploaderId: true, metadata: true, year: true, nfoFile: { select: { content: true } } } });
      if (!t) throw new NotFoundException('Torrent introuvable');
      const staff = ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(user.role ?? '');
      if (!staff && t.uploaderId !== user.userId) throw new ForbiddenException('Ce torrent ne t\'appartient pas');
      const meta = (t.metadata ?? {}) as any;
      const files = Array.isArray(t.fileList) ? (t.fileList as any[]).map((f) => ({ path: String(f?.path ?? ''), size: Number(f?.size) || 0 })) : [];
      return { current: t.name, ...suggestReleaseNames({ name: input.name || t.name, files, nfo: t.nfoFile?.content ?? undefined, title: meta.titles?.[0]?.title ?? meta.title ?? null, year: t.year }) };
    }
    const name = String(input.name ?? '').slice(0, 400);
    return { current: name, ...suggestReleaseNames({ name, files: input.files, nfo: input.nfo, title: input.title ?? null, year: input.year ?? null }) };
  }

  /** Aperçu pour le formulaire d'envoi : filtres de la catégorie et valeurs déjà trouvées (nom, fichiers, NFO, genres de la fiche). */
  async analyze(input: { categoryId: string; name: string; files: { path: string; size?: number }[]; nfo?: string; genres?: string[] }) {
    const { top, leaf } = await this.categoryPath(input.categoryId);
    const keys = facetKeysFor(top, leaf);
    return {
      facets: keys.map((k) => FACETS[k]),
      detected: detectAttrs({ name: input.name ?? '', files: input.files ?? [], nfo: input.nfo, top, leaf, metaGenres: input.genres }),
    };
  }

  /** Analyse (par lots) les torrents qui n'ont pas encore leurs filtres ; ceux où rien n'est trouvé reçoivent {} pour ne pas être relus. */
  async backfillAttrs() {
    let total = 0;
    for (;;) {
      const batch = await this.prisma.torrent.findMany({
        where: { attrs: { equals: Prisma.DbNull } },
        take: 100,
        select: { id: true, name: true, fileList: true, genres: true, category: { select: { name: true, parent: { select: { name: true } } } }, nfoFile: { select: { content: true } } },
      });
      if (batch.length === 0) break;
      for (const t of batch) {
        const files = Array.isArray(t.fileList) ? (t.fileList as any[]).map((f) => ({ path: String(f?.path ?? ''), size: Number(f?.size) || 0 })) : [];
        const attrs = detectAttrs({ name: t.name, files, nfo: t.nfoFile?.content, top: t.category.parent?.name ?? t.category.name, leaf: t.category.name, metaGenres: t.genres });
        await this.prisma.torrent.update({ where: { id: t.id }, data: { attrs: attrs as any } });
      }
      total += batch.length;
    }
    if (total) this.log.log(`Filtres de catégorie : ${total} torrent(s) analysé(s)`);
    return total;
  }

  /** Filtre d'un torrent modifié à la main (staff / envoyeur) : seules les clés et valeurs du schéma sont acceptées. */
  async setAttrs(id: string, input: unknown) {
    const t = await this.prisma.torrent.findUnique({ where: { id }, select: { categoryId: true } });
    if (!t) throw new NotFoundException('Torrent introuvable');
    const { top, leaf } = await this.categoryPath(t.categoryId);
    const attrs = normalizeAttrs(input, facetKeysFor(top, leaf));
    await this.prisma.torrent.update({ where: { id }, data: { attrs: attrs as any } });
    return attrs;
  }

  private attrConditions(attrFilters?: Record<string, string[]>) {
    const out: any[] = [];
    for (const [key, values] of Object.entries(attrFilters ?? {})) {
      if (!FACETS[key] || values.length === 0) continue;
      out.push({ OR: values.map((v) => ({ attrs: { path: [key], array_contains: [v] } })) });
    }
    return out;
  }

  private mediaCats?: { at: number; ids: string[] };

  /** Catégories de films, de séries et d'émissions (adulte exclu), mises en cache une minute : la section Québec Only ne montre que ça. */
  private async mediaCategoryIds(): Promise<string[]> {
    if (this.mediaCats && Date.now() - this.mediaCats.at < 60_000) return this.mediaCats.ids;
    const cats = await this.prisma.category.findMany({ select: { id: true, name: true, parentId: true } });
    const name = new Map(cats.map((c) => [c.id, c.name]));
    const ids = cats.filter((c) => [2000, 5000].includes(torznabTopOf([...(c.parentId ? [name.get(c.parentId) ?? ''] : []), c.name]))).map((c) => c.id);
    this.mediaCats = { at: Date.now(), ids };
    return ids;
  }

  private quebecCache?: { at: number; ids: Promise<string[]> };
  private originBusy = false;
  private originFailed = new Map<string, number>();

  /** Les torrents produits au Québec (films, séries, émissions), gardés une minute. */
  quebecProductionIds(): Promise<string[]> {
    if (this.quebecCache && Date.now() - this.quebecCache.at < 60_000) return this.quebecCache.ids;
    const ids = this.loadQuebecProductionIds();
    this.quebecCache = { at: Date.now(), ids };
    ids.catch(() => { this.quebecCache = undefined; });
    return ids;
  }

  private async loadQuebecProductionIds(): Promise<string[]> {
    const media = await this.mediaCategoryIds();
    const rows = await this.prisma.torrent.findMany({ where: { AND: [quebecCandidateWhere(), { categoryId: { in: media } }] } as any, select: { id: true, origin: true, metadata: true, updatedAt: true } });
    const ids: string[] = [];
    const pending: typeof rows = [];
    for (const r of rows) {
      const verdict = quebecVerdict(r);
      if (verdict === 'yes') ids.push(r.id);
      else if (verdict === 'unknown') pending.push(r);
    }
    if (pending.length) void this.fillFicheOrigins(pending).catch(() => undefined);
    return ids;
  }

  /** Les anciennes fiches ne disent pas la langue originale : on la demande à TMDB en arrière-plan, sans toucher à la date de modification. */
  private async fillFicheOrigins(rows: { id: string; metadata: unknown; updatedAt: Date }[]) {
    if (this.originBusy) return;
    this.originBusy = true;
    try {
      const fiches = new Map<string, { type: 'movie' | 'tv'; id: string; rows: typeof rows }>();
      for (const row of rows) {
        const m = row.metadata as { kind?: string; tmdbId?: number | string } | null;
        if (!m?.tmdbId) continue;
        const type = m.kind === 'tv' ? 'tv' : 'movie';
        const key = `${type}:${m.tmdbId}`;
        if (Date.now() - (this.originFailed.get(key) ?? 0) < 3_600_000) continue;
        const fiche = fiches.get(key) ?? { type, id: String(m.tmdbId), rows: [] };
        fiche.rows.push(row);
        fiches.set(key, fiche);
      }
      let filled = 0;
      for (const [key, fiche] of [...fiches].slice(0, 100)) {
        const origin = await this.metadata.tmdbOrigin(fiche.type, fiche.id).catch(() => null);
        if (!origin) { this.originFailed.set(key, Date.now()); continue; }
        for (const row of fiche.rows) {
          await this.prisma.torrent.update({ where: { id: row.id }, data: { metadata: { ...(row.metadata as object), ...origin }, updatedAt: row.updatedAt } });
          filled++;
        }
      }
      if (filled) this.quebecCache = undefined;
    } finally {
      this.originBusy = false;
    }
  }

  /** La fiche d'un torrent l'annonce « Production québécoise » : même règle que la section Québec Only. */
  async isQuebecProduction(t: { id: string; categoryId: string; origin: string | null; metadata: unknown; updatedAt: Date }): Promise<boolean> {
    if (!(await this.mediaCategoryIds()).includes(t.categoryId)) return false;
    const verdict = quebecVerdict(t);
    if (verdict === 'unknown') void this.fillFicheOrigins([t]).catch(() => undefined);
    return verdict === 'yes';
  }

  async buildWhere(params: TorrentFilters) {
    const where: any = { status: params.state === 'dead' ? 'DEAD' : 'APPROVED' };
    if (params.state === 'noseeders') where.seeders = 0;
    // Catégories adultes : invisibles tant que le membre n'a pas activé l'option dans son compte.
    const hiddenCategories = await this.adult.hiddenFor(params.viewerId);
    if (hiddenCategories.length) where.AND = [...(where.AND ?? []), { categoryId: { notIn: hiddenCategories } }];
    if (params.categoryId) {
      // Choisir une catégorie parente inclut aussi ses sous-catégories.
      const ids = await this.prisma.category.findMany({
        where: { OR: [{ id: params.categoryId }, { parentId: params.categoryId }] },
        select: { id: true },
      });
      where.categoryId = { in: ids.map((c) => c.id) };
    }
    if (params.quebec) where.AND = [...(where.AND ?? []), { id: { in: await this.quebecProductionIds() } }];
    // Doublage québécois : une version VFQ, hors productions d'ici (elles ne sont pas doublées).
    if (params.dubbing) where.AND = [...(where.AND ?? []), dubbedWhere(), { id: { notIn: await this.quebecProductionIds() } }];
    if (params.search) {
      // Cherche dans le nom du torrent ET dans les titres du film / de la série en plusieurs langues (avec ou sans accents).
      const plain = params.search.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      where.OR = [
        { name: { contains: params.search, mode: 'insensitive' } },
        { searchTitles: { contains: params.search, mode: 'insensitive' } },
        ...(plain !== params.search ? [{ searchTitles: { contains: plain, mode: 'insensitive' } }, { name: { contains: plain, mode: 'insensitive' } }] : []),
        // ... et les torrents dont un acteur, un réalisateur, un producteur, un studio ou un genre porte ce nom.
        { entities: { some: { entity: { name: { contains: params.search, mode: 'insensitive' } } } } },
        ...(plain !== params.search ? [{ entities: { some: { entity: { name: { contains: plain, mode: 'insensitive' } } } } }] : []),
      ];
    }
    if (params.categoryIds) where.categoryId = { in: params.categoryIds };
    if (params.searchTokens?.length) {
      // Chaque mot doit se retrouver (dans le nom, avec ses points / tirets, ou dans les titres de la fiche) : « Mon Show » retrouve Mon.Show.S01E01.
      for (const token of params.searchTokens) where.AND = [...(where.AND ?? []), { OR: [{ name: { contains: token, mode: 'insensitive' } }, { searchTitles: { contains: token, mode: 'insensitive' } }] }];
    }
    if (params.season != null) where.AND = [...(where.AND ?? []), { season: { in: [String(params.season), String(params.season).padStart(2, '0')] } }];
    if (params.episode != null) where.AND = [...(where.AND ?? []), { OR: [{ episode: { in: [String(params.episode), String(params.episode).padStart(2, '0')] } }, { episode: null }] }]; // sans épisode : une saison complète
    if (params.tmdbId) { where.metaSource = 'tmdb'; where.metaExternalId = params.tmdbId; }
    if (params.freeleechOnly) where.freeleech = true;
    if (params.uploaderId) where.uploaderId = params.uploaderId;
    if (params.hideAnonymous) where.anonymousUpload = false;
    if (params.entityId) where.entities = { some: { entityId: params.entityId, ...(params.role ? { role: params.role } : {}) } };
    if (params.minSize != null || params.maxSize != null) {
      where.size = {};
      if (params.minSize != null) where.size.gte = BigInt(Math.round(params.minSize));
      if (params.maxSize != null) where.size.lte = BigInt(Math.round(params.maxSize));
    }
    if (params.minSeeders != null || params.maxSeeders != null) {
      where.seeders = {};
      if (params.minSeeders != null) where.seeders.gte = params.minSeeders;
      if (params.maxSeeders != null) where.seeders.lte = params.maxSeeders;
    }
    if (params.year != null) where.year = params.year;
    if (params.language) {
      // « VFQ » retrouve aussi MULTI.VFQ et MULTI.VF2 ; « MULTI » toutes les étiquettes MULTI.* (voir common/utils/language.ts).
      const values = storedValuesFor(params.language);
      where.language = values ? { in: values } : { equals: params.language, mode: 'insensitive' };
    }
    if (params.resolution) where.resolution = { equals: params.resolution, mode: 'insensitive' };
    if (params.codec) where.codec = { equals: params.codec, mode: 'insensitive' };
    if (params.hdr) where.hdr = true;
    if (params.audio) where.audio = { equals: params.audio, mode: 'insensitive' };
    if (params.source) where.source = { equals: params.source, mode: 'insensitive' };
    if (params.genre) where.genres = { has: params.genre };
    if (params.studio) where.AND = [...(where.AND ?? []), { entities: { some: { role: 'STUDIO', entity: { name: { equals: params.studio, mode: 'insensitive' } } } } }];
    if (params.containerFormat) where.containerFormat = { equals: params.containerFormat, mode: 'insensitive' };
    if (params.origin) where.origin = params.origin;
    const attrConds = this.attrConditions(params.attrFilters);
    if (attrConds.length) where.AND = [...(where.AND ?? []), ...attrConds];
    if (params.period) {
      const ms = { day: 86400_000, week: 7 * 86400_000, month: 30 * 86400_000 }[params.period];
      where.createdAt = { gte: new Date(Date.now() - ms) };
    }
    return where;
  }

  /**
   * Valeurs disponibles pour chaque filtre (avec le nombre de torrents) selon la liste affichée : chaque filtre est calculé
   * en ignorant sa propre sélection, pour qu'on puisse en changer sans repartir de zéro.
   */
  async facets(params: TorrentFilters) {
    const FIELDS = ['resolution', 'source', 'origin', 'language', 'codec', 'audio', 'containerFormat'] as const;
    const out: Record<string, { value: string; count: number }[]> = {};
    for (const field of FIELDS) {
      const where = await this.buildWhere({ ...params, [field]: undefined });
      const groups: any[] = await (this.prisma.torrent.groupBy as any)({ by: [field], where: { ...where, [field]: { not: null } }, _count: { _all: true } });
      if (field === 'language') {
        // Un torrent MULTI.VF2 compte pour MULTI, VF2, VFF et VFQ : on additionne par « atome » d'étiquette.
        const byAtom = new Map<string, number>();
        for (const g of groups) if (g.language) for (const a of languageAtoms(g.language)) byAtom.set(a, (byAtom.get(a) ?? 0) + (g._count._all as number));
        out[field] = [...byAtom].map(([value, count]) => ({ value, count })).sort((x, y) => y.count - x.count);
        continue;
      }
      out[field] = groups.map((g) => ({ value: g[field] as string, count: g._count._all as number })).filter((g) => g.value).sort((x, y) => y.count - x.count);
    }
    const genreWhere = await this.buildWhere({ ...params, genre: undefined });
    const gRows = await this.prisma.torrent.findMany({ where: { ...genreWhere, genres: { isEmpty: false } }, select: { genres: true }, take: 5000 });
    const counts = new Map<string, number>();
    for (const r of gRows) for (const g of r.genres) counts.set(g, (counts.get(g) ?? 0) + 1);
    out.genre = [...counts].map(([value, count]) => ({ value, count })).sort((x, y) => y.count - x.count);
    const hdrWhere = await this.buildWhere({ ...params, hdr: undefined });
    out.hdr = [{ value: 'HDR', count: await this.prisma.torrent.count({ where: { ...hdrWhere, hdr: true } }) }].filter((x) => x.count > 0);
    const dubbed = await this.prisma.torrent.count({ where: await this.buildWhere({ ...params, dubbing: true }) });
    out.doublage = dubbed > 0 ? [{ value: 'qc', count: dubbed }] : [];
    out.studio = await this.studioFacet(params);
    return { ...out, attrs: await this.attrFacets(params) };
  }

  /** Les studios des torrents affichés, seulement dans une catégorie adulte (par ordre alphabétique, un même nom venu de deux sources réuni). */
  private async studioFacet(params: TorrentFilters): Promise<{ value: string; count: number }[]> {
    if (!params.categoryId || !(await this.adult.adultCategoryIds()).includes(params.categoryId)) return [];
    const where = await this.buildWhere({ ...params, studio: undefined });
    const links = await this.prisma.torrentEntity.findMany({ where: { role: 'STUDIO', torrent: where }, select: { torrentId: true, entity: { select: { name: true } } }, take: 20000 });
    const byName = new Map<string, { value: string; ids: Set<string> }>();
    for (const l of links) {
      const key = l.entity.name.toLowerCase();
      const studio = byName.get(key) ?? { value: l.entity.name, ids: new Set<string>() };
      studio.ids.add(l.torrentId);
      byName.set(key, studio);
    }
    return [...byName.values()].map((s) => ({ value: s.value, count: s.ids.size })).sort((a, b) => a.value.localeCompare(b.value, 'fr'));
  }

  /**
   * Filtres de catégorie disponibles pour la liste affichée : seules les valeurs portées par au moins un résultat sont proposées,
   * chaque filtre étant compté sans tenir compte de sa propre sélection (comme pour les autres filtres).
   */
  private async attrFacets(params: TorrentFilters) {
    const baseWhere = await this.buildWhere({ ...params, attrFilters: undefined });
    const rows = await this.prisma.torrent.findMany({ where: { ...baseWhere, attrs: { not: Prisma.DbNull } }, select: { attrs: true }, take: 5000 });
    const selected = params.attrFilters ?? {};
    const out: { key: string; label: string; multi: boolean; values: { value: string; count: number }[] }[] = [];
    for (const def of Object.values(FACETS)) {
      const counts = new Map<string, number>();
      for (const row of rows) {
        const a = row.attrs as Record<string, string[]> | null;
        if (!a) continue;
        // La ligne doit respecter les AUTRES filtres sélectionnés.
        if (Object.entries(selected).some(([k, vals]) => k !== def.key && vals.length && !vals.some((v) => (a[k] ?? []).includes(v)))) continue;
        for (const v of a[def.key] ?? []) counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      for (const v of selected[def.key] ?? []) if (!counts.has(v)) counts.set(v, 0); // une sélection active reste visible
      if (counts.size === 0) continue;
      const rank = (v: string) => { const i = def.options.indexOf(v); return i === -1 ? 999 : i; };
      out.push({ key: def.key, label: def.label, multi: def.multi, values: [...counts].map(([value, count]) => ({ value, count })).sort((x, y) => rank(x.value) - rank(y.value)) });
    }
    return out;
  }

  /** Ce qu'il faut pour chercher où regarder un torrent : sa fiche et sa sorte (un torrent retiré ou sans fiche : rien). */
  async watchRef(id: string) {
    const t = await this.prisma.torrent.findFirst({
      where: { id, status: 'APPROVED' },
      select: { metaSource: true, metaExternalId: true, metadata: true, category: { select: { contentKind: true, parent: { select: { contentKind: true } } } } },
    });
    if (!t) return null;
    const imdbId = (t.metadata as any)?.imdbId;
    return { metaSource: t.metaSource, metaExternalId: t.metaExternalId, imdbId: typeof imdbId === 'string' ? imdbId : null, kind: t.category?.contentKind ?? t.category?.parent?.contentKind ?? null };
  }

  async list(params: TorrentFilters & { page: number; pageSize: number }) {
    const where = await this.buildWhere(params);

    // Champ de tri + sens par défaut (cliquer sur un titre de colonne inverse le sens).
    const SORTS: Record<string, { build: (dir: 'asc' | 'desc') => any; dir: 'asc' | 'desc' }> = {
      date: { build: (d) => ({ createdAt: d }), dir: 'desc' },
      taille: { build: (d) => ({ size: d }), dir: 'desc' },
      seeders: { build: (d) => ({ seeders: d }), dir: 'desc' },
      leechers: { build: (d) => ({ leechers: d }), dir: 'desc' },
      popularite: { build: (d) => ({ completedCount: d }), dir: 'desc' },
      activite: { build: (d) => ({ updatedAt: d }), dir: 'desc' },
      nom: { build: (d) => ({ name: d }), dir: 'asc' },
      categorie: { build: (d) => ({ category: { name: d } }), dir: 'asc' },
      uploader: { build: (d) => ({ uploader: { username: d } }), dir: 'asc' },
    };
    const sortDef = SORTS[params.sort ?? 'date'] ?? SORTS.date;
    const orderBy: any = sortDef.build(params.order ?? sortDef.dir);

    const [items, total, size, catalog] = await Promise.all([
      this.prisma.torrent.findMany({
        where,
        orderBy,
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        select: LIST_SELECT,
      }),
      this.prisma.torrent.count({ where }),
      this.prisma.torrent.aggregate({ where, _sum: { size: true } }),
      this.catalogStats(params.viewerId),
    ]);

    const rows = (await attachListExtras(this.prisma, items as any[])).map(toListRow);

    return { items: rows, total, totalSize: Number(size._sum.size ?? 0n), catalog, page: params.page, pageSize: params.pageSize };
  }

  private catalogCache = new Map<string, { at: number; value: { count: number; size: number } }>();

  /**
   * Le catalogue complet visible par ce membre : tous les torrents approuvés (sauf les catégories adultes qu'il n'a pas activées), avec leur taille totale.
   * Gardé une minute en mémoire : la liste se recharge à chaque clic, et ce total ne change pas à chaque seconde.
   */
  async catalogStats(viewerId?: string): Promise<{ count: number; size: number }> {
    const hidden = await this.adult.hiddenFor(viewerId);
    const key = [...hidden].sort().join(',');
    const hit = this.catalogCache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    const where: any = { status: 'APPROVED', ...(hidden.length ? { categoryId: { notIn: hidden } } : {}) };
    const [count, size] = await Promise.all([this.prisma.torrent.count({ where }), this.prisma.torrent.aggregate({ where, _sum: { size: true } })]);
    const value = { count, size: Number(size._sum.size ?? 0n) };
    if (this.catalogCache.size > 20) this.catalogCache.clear();
    this.catalogCache.set(key, { at: Date.now(), value });
    return value;
  }

  /**
   * Vue « Groupé » : la page contient N CONTENUS (séries, films...) et chacun avec TOUTES ses releases (tous ses épisodes, toutes ses versions) qui
   * correspondent aux filtres, au lieu de regrouper seulement ce qui tient dans la page. La pagination et le tri portent sur les contenus.
   */
  async listGrouped(params: TorrentFilters & { page: number; pageSize: number }) {
    const where = await this.buildWhere(params);
    const [rows, sizeAgg, catalog] = await Promise.all([this.prisma.torrent.findMany({
      where, take: 20_000,
      select: {
        id: true, name: true, metaSource: true, metaExternalId: true, createdAt: true, updatedAt: true, size: true, seeders: true, leechers: true, completedCount: true,
        category: { select: { slug: true, name: true } }, uploader: { select: { username: true } },
      },
    }), this.prisma.torrent.aggregate({ where, _sum: { size: true } }), this.catalogStats(params.viewerId)]);

    interface G { key: string; ids: string[]; title: string; created: number; updated: number; size: number; seeders: number; leechers: number; completed: number; category: string; uploader: string }
    const groups = new Map<string, G>();
    for (const r of rows) {
      const key = groupKeyOf(r);
      const g = groups.get(key) ?? { key, ids: [], title: r.name.toLowerCase(), created: 0, updated: 0, size: 0, seeders: 0, leechers: 0, completed: 0, category: r.category?.name ?? '', uploader: r.uploader?.username ?? '' };
      g.ids.push(r.id);
      g.created = Math.max(g.created, r.createdAt.getTime());
      g.updated = Math.max(g.updated, r.updatedAt.getTime());
      g.size = Math.max(g.size, Number(r.size));
      g.seeders = Math.max(g.seeders, r.seeders);
      g.leechers = Math.max(g.leechers, r.leechers);
      g.completed += r.completedCount;
      groups.set(key, g);
    }

    // Tri des contenus (même champs que la liste) : la valeur d'un contenu est celle de sa release la plus récente / la plus grosse / la mieux seedée...
    const SORTS: Record<string, { value: (g: G) => number | string; dir: 'asc' | 'desc' }> = {
      date: { value: (g) => g.created, dir: 'desc' }, taille: { value: (g) => g.size, dir: 'desc' }, seeders: { value: (g) => g.seeders, dir: 'desc' },
      leechers: { value: (g) => g.leechers, dir: 'desc' }, popularite: { value: (g) => g.completed, dir: 'desc' }, activite: { value: (g) => g.updated, dir: 'desc' },
      nom: { value: (g) => g.title, dir: 'asc' }, categorie: { value: (g) => g.category.toLowerCase(), dir: 'asc' }, uploader: { value: (g) => g.uploader.toLowerCase(), dir: 'asc' },
    };
    const def = SORTS[params.sort ?? 'date'] ?? SORTS.date;
    const dir = (params.order ?? def.dir) === 'asc' ? 1 : -1;
    const ordered = [...groups.values()].sort((a, b) => {
      const x = def.value(a), y = def.value(b);
      const c = typeof x === 'string' ? x.localeCompare(String(y), 'fr') : Number(x) - Number(y);
      return c !== 0 ? c * dir : b.created - a.created;
    });

    const pageGroups = ordered.slice((params.page - 1) * params.pageSize, params.page * params.pageSize);
    const ids = pageGroups.flatMap((g) => g.ids);
    const full = ids.length ? await attachListExtras(this.prisma, (await this.prisma.torrent.findMany({ where: { id: { in: ids } }, select: LIST_SELECT })) as any[]) : [];
    const byId = new Map(full.map((t) => [t.id, t]));
    const keyOf = new Map<string, string>();
    for (const g of pageGroups) for (const id of g.ids) keyOf.set(id, g.key);
    const items = ids.map((id) => byId.get(id)).filter((t): t is NonNullable<typeof t> => !!t).map((t) => ({ ...toListRow(t), groupKey: keyOf.get(t.id) }));
    return { items, total: groups.size, totalTorrents: rows.length, totalSize: Number(sizeAgg._sum.size ?? 0n), catalog, page: params.page, pageSize: params.pageSize, grouped: true };
  }

  /**
   * Autres versions du même contenu sur le site (même fiche TMDB / Deezer / etc., et même saison / épisode pour une série) :
   * qualité, source, codec, taille, uploader... La version affichée est incluse et marquée.
   */
  async versions(id: string, viewer?: { userId: string; role: string }) {
    const t = await this.prisma.torrent.findUnique({ where: { id }, select: { metaSource: true, metaExternalId: true, season: true, episode: true, categoryId: true, status: true } });
    if (!t || !t.metaSource || !t.metaExternalId) return [];
    if ((t.status !== 'APPROVED' ? !['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(viewer?.role ?? '') : true) && (await this.adult.hiddenFor(viewer?.userId)).includes(t.categoryId)) return [];
    const found = await this.prisma.torrent.findMany({
      where: { OR: [{ id }, { status: 'APPROVED', metaSource: t.metaSource, metaExternalId: t.metaExternalId }] },
      select: {
        id: true, name: true, size: true, resolution: true, source: true, codec: true, audio: true, subtitles: true, language: true, hdr: true, containerFormat: true, releaseDate: true,
        seeders: true, leechers: true, freeleech: true, createdAt: true, anonymousUpload: true, completedCount: true, season: true, episode: true, status: true, releaseGroup: true, _count: { select: { comments: true } }, uploader: { select: { id: true, username: true } },
      },
      take: 300,
    });
    // Une série : seules les releases du MÊME épisode (ou de la même saison complète) sont des versions ; les autres épisodes de la série ne le sont pas.
    // Comparaison sur les nombres (« S01E04 », « E04 », « 4 » : même épisode) ; une release sans numéro de saison compte pour la saison 1 (séries d'une seule saison, animés).
    const num = (v?: string | null) => { const m = /(\d+)/.exec(String(v ?? '')); return m ? parseInt(m[1], 10) : null; };
    const cs = num(t.season), ce = num(t.episode);
    const rows = (cs === null && ce === null ? found : found.filter((r) => {
      if (r.id === id) return true;
      const rs = num(r.season), re = num(r.episode);
      return re === ce && (cs ?? 1) === (rs ?? 1);
    })).slice(0, 60);
    const rank = (r?: string | null) => (r?.startsWith('4K') ? 4 : r === '1080p' ? 3 : r === '720p' ? 2 : r ? 1 : 0);
    return rows
      .sort((a, b) => rank(b.resolution) - rank(a.resolution) || Number(b.size) - Number(a.size))
      .map((r) => ({ ...r, uploader: r.anonymousUpload ? null : r.uploader, current: r.id === id }));
  }

  /**
   * Films de la même saga / saisons et épisodes de la même série, avec ce qui
   * est disponible sur Seeduction (torrents approuvés liés à la même fiche TMDB).
   */
  async related(id: string, viewer?: { userId: string; accountId?: string; role?: string }) {
    const t = await this.prisma.torrent.findUnique({ where: { id }, select: { metaSource: true, metaExternalId: true, metadata: true, categoryId: true } });
    if (!t || t.metaSource !== 'tmdb' || !t.metaExternalId) return { kind: null };
    // Les catégories adultes que ce profil ne doit pas voir restent cachées ici aussi (sinon « les autres films de la saga » les nommait).
    const hidden = await this.adult.hiddenFor(viewer?.userId);
    if (hidden.includes(t.categoryId)) return { kind: null };
    const visible = hidden.length ? { categoryId: { notIn: hidden } } : {};
    const info = (t.metadata ?? {}) as any;
    const card = { id: true, name: true, size: true, year: true, resolution: true, language: true, seeders: true, leechers: true, coverImage: true, source: true, codec: true, audio: true, subtitles: true, hdr: true, containerFormat: true, origin: true, season: true, episode: true, releaseDate: true, createdAt: true };

    if (info.kind === 'movie') {
      const parts: any[] = info.collection?.parts ?? [];
      const ids = parts.map((p) => String(p.tmdbId));
      const found = ids.length
        ? await this.prisma.torrent.findMany({
            where: { status: 'APPROVED', ...visible, metaSource: 'tmdb', metaExternalId: { in: ids }, metadata: { path: ['kind'], equals: 'movie' } },
            select: { ...card, metaExternalId: true },
            orderBy: { seeders: 'desc' },
          })
        : [];
      return {
        kind: 'movie',
        collection: info.collection ? { id: info.collection.id, name: info.collection.name } : null,
        currentTmdbId: t.metaExternalId,
        parts: parts.map((p) => ({ ...p, torrents: found.filter((f) => f.metaExternalId === String(p.tmdbId)) })),
      };
    }

    if (info.kind === 'tv') {
      const same = await this.prisma.torrent.findMany({
        where: { status: 'APPROVED', ...visible, metaSource: 'tmdb', metaExternalId: t.metaExternalId, metadata: { path: ['kind'], equals: 'tv' } },
        select: { ...card, fileList: true },
        orderBy: { createdAt: 'asc' },
      });
      return {
        kind: 'tv',
        tmdbId: t.metaExternalId,
        seasons: info.seasonList ?? [],
        torrents: same.map(({ fileList, ...rest }) => ({ ...rest, coverage: parseCoverage(rest.name, (fileList as any[]) ?? []) })),
      };
    }

    return { kind: null };
  }

  private readonly cardSelect = {
    id: true, name: true, coverImage: true, year: true, resolution: true, language: true, size: true,
    source: true, codec: true, audio: true, subtitles: true, hdr: true, containerFormat: true, origin: true, season: true, episode: true, releaseDate: true,
    seeders: true, leechers: true, freeleech: true, doubleUpload: true, createdAt: true, category: { select: { name: true, slug: true, parent: { select: { slug: true, name: true } } } },
  } as const;

  /** Nouveaux torrents (30 jours) liés à des acteurs, studios, genres... auxquels le membre est abonné. */
  async followedFeed(userId: string) {
    const [hidden, follows] = await Promise.all([
      this.adult.hiddenFor(userId),
      this.prisma.entityFollow.findMany({ where: { userId }, select: { entityId: true } }),
    ]);
    if (follows.length === 0) return [];
    return this.prisma.torrent.findMany({
      where: {
        status: 'APPROVED',
        createdAt: { gt: new Date(Date.now() - 30 * 86400_000) },
        entities: { some: { entityId: { in: follows.map((f) => f.entityId) } } },
        ...(hidden.length ? { categoryId: { notIn: hidden } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 16,
      select: this.cardSelect,
    });
  }

  /** Torrents que le membre télécharge ou seede en ce moment (d'après ses derniers announces), avec leur avancement. */
  async activeForUser(userId: string, viewerId?: string) {
    const hidden = await this.adult.hiddenFor(viewerId ?? userId);
    const peers = await this.prisma.peer.findMany({
      where: { userId, NOT: { vod: true, isSeeder: false }, torrent: { status: 'APPROVED', ...(hidden.length ? { categoryId: { notIn: hidden } } : {}) } },
      orderBy: { lastAnnounceAt: 'desc' },
      take: 40,
      include: { torrent: { select: { id: true, name: true, coverImage: true, size: true, categoryId: true, category: { select: { slug: true, name: true, parent: { select: { slug: true, name: true } } } } } } },
    });
    const adultIds = new Set(await this.adult.adultCategoryIds()); // sert à l'indicateur `adult` ; les catégories masquées par le membre sont déjà retirées de la liste plus haut
    const seen = new Set<string>();
    return peers
      .filter((p) => (seen.has(p.torrentId) ? false : (seen.add(p.torrentId), true)))
      .map((p) => {
        const size = Number(p.torrent.size) || 0;
        const left = Number(p.left) || 0;
        return {
          ...p.torrent,
          adult: adultIds.has(p.torrent.categoryId),
          coverImage: p.torrent.coverImage,
          isSeeder: p.isSeeder,
          progress: p.isSeeder || size === 0 ? 1 : Math.max(0, Math.min(1, 1 - left / size)),
          lastAnnounceAt: p.lastAnnounceAt,
        };
      });
  }

  /** Infos légères pour l'infobulle d'un torrent (pochette, détails de base, note, casting, extrait du synopsis). */
  async preview(id: string, viewer?: { userId: string; role: string }) {
    const t = await this.prisma.torrent.findUnique({
      where: { id },
      select: {
        id: true, name: true, coverImage: true, year: true, resolution: true, language: true, size: true, seeders: true, leechers: true,
        source: true, codec: true, audio: true, subtitles: true, hdr: true, containerFormat: true, origin: true, season: true, episode: true, releaseDate: true,
        createdAt: true, status: true, categoryId: true, genres: true,
        category: { select: { name: true, slug: true, parent: { select: { slug: true, name: true } } } }, metadata: true,
        entities: {
          where: { role: { in: ['ACTOR', 'DIRECTOR'] } },
          orderBy: [{ role: 'asc' }, { position: 'asc' }],
          take: 8,
          select: { role: true, entity: { select: { id: true, name: true } } },
        },
      },
    });
    const staff = ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(viewer?.role ?? '');
    if (!t || (t.status !== 'APPROVED' && !staff)) throw new NotFoundException('Torrent introuvable');
    if ((t.status !== 'APPROVED' ? !staff : true) && (await this.adult.hiddenFor(viewer?.userId)).includes(t.categoryId)) throw new ForbiddenException('Contenu masqué');

    const { metadata, categoryId, status, entities, ...rest } = t;
    const meta = (metadata as any) ?? {};
    const overview = meta.overview;
    const synopsis = typeof overview === 'string' && overview.trim() ? overview.trim().replace(/\s+/g, ' ') : null;
    return {
      ...rest,
      synopsis: synopsis && synopsis.length > 320 ? `${synopsis.slice(0, 317).trimEnd()}…` : synopsis,
      rating: typeof meta.rating === 'number' ? meta.rating : null,
      runtime: typeof meta.runtime === 'number' ? meta.runtime : null,
      backdrop: typeof meta.backdrop === 'string' ? meta.backdrop : null,
      director: entities.find((e) => e.role === 'DIRECTOR')?.entity.name ?? null,
      cast: entities.filter((e) => e.role === 'ACTOR').slice(0, 4).map((e) => e.entity.name),
    };
  }

  /** Pistes audio en toutes lettres (« Français (Québec) », « Anglais ») : l'étiquette de langue, précisée par le MediaInfo / NFO. */
  async audioTracks(torrentId: string, language: string | null, legacyNfo?: string | null): Promise<string[]> {
    if (!language) return []; // sans étiquette, le NFO seul tairait la piste française : mieux vaut ne rien dire
    const file = await this.prisma.torrentNfo.findUnique({ where: { torrentId }, select: { content: true } });
    return audioLanguageNames(language, file?.content ?? legacyNfo);
  }

  /** NFO d'un torrent (même visibilité que la fiche). */
  async getNfo(id: string, viewer?: { userId: string; role: string }) {
    await this.findOne(id, viewer);
    const nfo = await this.prisma.torrentNfo.findUnique({ where: { torrentId: id } });
    return { content: nfo?.content ?? null };
  }

  private audioCursor: Date | null = null;
  private audioDone = false;

  /**
   * Rattrapage : les torrents sans codec audio enregistré (envoyés avant la détection élargie : AC3, E-AC3 / DD+, Opus…) le reçoivent d'après leur nom,
   * sinon d'après les pistes audio de leur NFO / MediaInfo. 200 torrents toutes les 10 minutes ; la date de modification n'est pas touchée.
   */
  @Cron('*/10 * * * *')
  async backfillAudio() {
    if (this.audioDone) return;
    const rows = await this.prisma.torrent.findMany({
      where: { audio: null, ...(this.audioCursor ? { createdAt: { gt: this.audioCursor } } : {}) },
      orderBy: { createdAt: 'asc' }, take: 200,
      select: { id: true, name: true, createdAt: true, nfoFile: { select: { content: true } } },
    });
    for (const r of rows) {
      const a = audioOf(r.name, r.nfoFile?.content ?? '');
      if (a) await this.prisma.$executeRaw`UPDATE "Torrent" SET audio = ${a} WHERE id = ${r.id} AND audio IS NULL`;
    }
    if (rows.length < 200) this.audioDone = true;
    else this.audioCursor = rows[rows.length - 1].createdAt;
  }

  private containerCursor: Date | null = null;
  private containerDone = false;

  /**
   * Rattrapage : le format du fichier (MKV, MP4, AVI...) des torrents en ligne qui n'en ont pas est lu dans leur liste de fichiers (extension du plus gros fichier
   * vidéo). 300 torrents toutes les 10 minutes ; un format déjà renseigné n'est jamais remplacé et la date de modification n'est pas touchée.
   */
  @Cron('*/10 * * * *')
  async backfillContainer() {
    if (this.containerDone) return;
    const rows = await this.prisma.torrent.findMany({
      where: { containerFormat: null, ...(this.containerCursor ? { createdAt: { gt: this.containerCursor } } : {}) },
      orderBy: { createdAt: 'asc' }, take: 300,
      select: { id: true, createdAt: true, fileList: true },
    });
    for (const r of rows) {
      const format = containerOf(Array.isArray(r.fileList) ? (r.fileList as any[]) : []);
      if (format) await this.prisma.$executeRaw`UPDATE "Torrent" SET "containerFormat" = ${format} WHERE id = ${r.id} AND "containerFormat" IS NULL`;
    }
    if (rows.length < 300) this.containerDone = true;
    else this.containerCursor = rows[rows.length - 1].createdAt;
  }

  private subsCursor: Date | null = null;
  private subsDone = false;

  /**
   * Rattrapage : les langues de sous-titres des torrents déjà en ligne sont lues dans leur NFO / MediaInfo et dans leur nom. 200 torrents toutes les 10 minutes ;
   * la date de modification n'est pas touchée et une liste déjà renseignée n'est jamais remplacée.
   */
  @Cron('*/10 * * * *')
  async backfillSubtitles() {
    if (this.subsDone) return;
    const rows = await this.prisma.torrent.findMany({
      where: this.subsCursor ? { createdAt: { gt: this.subsCursor } } : {},
      orderBy: { createdAt: 'asc' }, take: 200,
      select: { id: true, name: true, createdAt: true, subtitles: true, fileList: true, nfoFile: { select: { content: true } } },
    });
    for (const r of rows) {
      if (r.subtitles.length > 0) continue;
      const subs = subtitlesOf(r.name, r.nfoFile?.content ?? '', Array.isArray(r.fileList) ? (r.fileList as any[]) : []);
      if (subs.length > 0) await this.prisma.$executeRaw`UPDATE "Torrent" SET subtitles = ${subs}::text[] WHERE id = ${r.id} AND cardinality(subtitles) = 0`;
    }
    if (rows.length < 200) this.subsDone = true;
    else this.subsCursor = rows[rows.length - 1].createdAt;
  }

  /** Instructions d'installation / d'utilisation trouvées dans le NFO (rubriques « INSTALL NOTES », « HOW TO »...), pour les logiciels et les jeux. */
  async installNotes(id: string, viewer?: { userId: string; role: string }) {
    const { content } = await this.getNfo(id, viewer);
    return { sections: content ? extractInstallNotes(content) : [] };
  }

  /**
   * Liste détaillée des peers d'un torrent (équipe seulement) : membre, adresse, client BitTorrent reconnu d'après le peer_id,
   * volumes cumulés sur CE torrent, progression et dernier contact. `sameIpUsers` signale une même adresse utilisée par plusieurs membres.
   */
  /**
   * Équipe : qui a terminé ce torrent et qui ne l'a pas terminé. « Terminé » : téléchargement complété (Snatch), avec le temps de seed et l'état hit & run.
   * « Non terminé » : un membre qui a téléchargé des morceaux (suivi quotidien des annonces) ou qui télécharge en ce moment, sans l'avoir terminé ; l'envoyeur n'en fait pas partie.
   */
  async completion(id: string) {
    const torrent = await this.prisma.torrent.findUnique({ where: { id }, select: { id: true, size: true, uploaderId: true } });
    if (!torrent) throw new NotFoundException('Torrent introuvable');
    const size = Number(torrent.size);
    const [snatches, peers, flows] = await Promise.all([
      this.prisma.snatch.findMany({ where: { torrentId: id }, orderBy: { completedAt: 'desc' }, take: 1000 }),
      this.prisma.peer.findMany({ where: { torrentId: id }, select: { userId: true, isSeeder: true, left: true, downloaded: true, lastAnnounceAt: true } }),
      this.prisma.userTorrentFlow.groupBy({ by: ['userId'], where: { torrentId: id }, _sum: { got: true, down: true, up: true }, _max: { day: true }, orderBy: { _max: { day: 'desc' } }, take: 1000 }),
    ]);
    const done = new Set(snatches.map((s) => s.userId));
    const ids = [...new Set([...snatches.map((s) => s.userId), ...peers.map((p) => p.userId), ...flows.map((f) => f.userId)])];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true, role: true, deletedAt: true } });
    const who = new Map(users.map((u) => [u.id, { id: u.id, username: u.username, role: u.role }]));
    const seedingNow = new Set(peers.filter((p) => p.isSeeder).map((p) => p.userId));

    const completed = [...new Map(snatches.map((s) => [s.userId, s])).values()].filter((s) => who.has(s.userId)).map((s) => ({
      user: who.get(s.userId)!, completedAt: s.completedAt, seedHours: Math.round((s.seedSeconds / 3600) * 10) / 10, satisfied: s.satisfied, hnr: s.hnr && !s.satisfied, seedingNow: seedingNow.has(s.userId),
    }));

    const leech = new Map(peers.filter((p) => !p.isSeeder).map((p) => [p.userId, p]));
    const flowBy = new Map(flows.map((f) => [f.userId, f]));
    const unfinished = ids.filter((uid) => !done.has(uid) && uid !== torrent.uploaderId && !seedingNow.has(uid) && who.has(uid) && (leech.has(uid) || Number(flowBy.get(uid)?._sum.got ?? 0) > 0 || Number(flowBy.get(uid)?._sum.down ?? 0) > 0)).map((uid) => {
      const p = leech.get(uid), f = flowBy.get(uid);
      const got = Number(f?._sum.got ?? 0) || Number(f?._sum.down ?? 0);
      const progress = p && size > 0 ? Math.max(0, Math.min(100, Math.round(((size - Number(p.left)) / size) * 1000) / 10)) : size > 0 ? Math.min(100, Math.round((got / size) * 1000) / 10) : 0;
      const last = p?.lastAnnounceAt ?? (f?._max.day ?? null);
      return { user: who.get(uid)!, downloadingNow: !!p && Date.now() - p.lastAnnounceAt.getTime() < 3_600_000, progress, received: got, lastSeenAt: last };
    }).sort((a, b) => Number(b.downloadingNow) - Number(a.downloadingNow) || (b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0) - (a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0));
    return { completed, unfinished };
  }

  async peers(id: string) {
    const torrent = await this.prisma.torrent.findUnique({ where: { id }, select: { id: true, size: true } });
    if (!torrent) throw new NotFoundException('Torrent introuvable');
    const rows = await this.prisma.peer.findMany({
      where: { torrentId: id },
      orderBy: [{ isSeeder: 'desc' }, { lastAnnounceAt: 'desc' }],
      take: 500,
      include: { user: { select: { id: true, username: true, role: true, uploaded: true, downloaded: true } } },
    });
    const usersByIp = new Map<string, Set<string>>();
    for (const p of rows) usersByIp.set(p.ip, (usersByIp.get(p.ip) ?? new Set()).add(p.userId));
    const size = Number(torrent.size);
    return rows.map((p) => {
      const c = parsePeerClient(p.peerId);
      const up = Number(p.user.uploaded), down = Number(p.user.downloaded);
      return {
        id: p.id,
        user: { id: p.user.id, username: p.user.username, role: p.user.role, ratio: down > 0 ? up / down : null },
        ip: p.ip, port: p.port, peerId: p.peerId, client: c.client, clientVersion: c.version, clientKnown: c.known,
        isSeeder: p.isSeeder, uploaded: Number(p.uploaded), downloaded: Number(p.downloaded), left: Number(p.left),
        progress: p.isSeeder || size <= 0 ? 100 : Math.max(0, Math.min(100, Math.round(((size - Number(p.left)) / size) * 1000) / 10)),
        lastEvent: p.lastEvent, lastAnnounceAt: p.lastAnnounceAt,
        sameIpUsers: usersByIp.get(p.ip)!.size,
      };
    });
  }

  async findOne(id: string, viewer?: { userId: string; role: string }) {
    const torrent = await this.prisma.torrent.findUnique({
      where: { id },
      include: {
        // Le parent est nécessaire pour déterminer le type de contenu (FILM/SERIE/XXX...) d'une sous-catégorie qui
        // n'a pas le sien propre — voir resolveContentKind() côté frontend (bouton « Ouvrir dans le lecteur »).
        category: { include: { parent: true } },
        uploader: { select: { id: true, username: true, avatarUrl: true } },
        entities: { include: { entity: true }, orderBy: [{ role: 'asc' }, { position: 'asc' }] },
      },
    });
    if (!torrent) throw new NotFoundException('Torrent introuvable');
    // Le staff ne garde l'accès que pour modérer (torrent pas encore approuvé) ; pour un torrent publié, tout le monde doit avoir activé le contenu adulte, même par lien direct.
    if (torrent.status === 'APPROVED' || !['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(viewer?.role ?? '')) {
      const hidden = await this.adult.hiddenFor(viewer?.userId);
      if (hidden.includes(torrent.categoryId)) {
        throw new ForbiddenException('Ce contenu est réservé aux adultes : active l\'affichage du contenu pour adultes dans ton profil pour y accéder.');
      }
    }
    return torrent;
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AdultService } from '../adult/adult.service';
import { MetadataService } from '../metadata/metadata.service';
import { TorrentsService } from './torrents.service';
import { normalizeEventConfig } from '../common/utils/event-themes';
import { activePicks, dailyOrder, matchesPick, withEpisodes, type EpisodeTorrent, type PickCandidate, type PickDef } from '../common/utils/event-picks';

/** `ids` : un torrent par titre (rangées, Seeduction TV). `all` : la liste complète du site, avec tous les épisodes des séries. */
export interface EventRow { key: string; title: string; name: string; icon: string; more: string; ids: string[]; all: string[] }

const ROWS_MS = 60 * 60_000;
const KEYWORDS_MS = 24 * 3600_000;
const MIN_ITEMS = 3;
/** Tout le catalogue de la fête (les rangées n'en montrent que le début). */
const MAX_ITEMS = 1000;
const MAX_ALL = 5000;

/** Les titres du catalogue à proposer pour les fêtes en cours (site et Seeduction TV). Gardés une heure ; les mots-clés TMDB, une journée. */
@Injectable()
export class EventPicksService {
  private readonly log = new Logger(EventPicksService.name);
  private cache?: { at: number; keys: string; rows: Promise<EventRow[]> };
  private tagged = new Map<string, { at: number; ids: Set<string> }>();

  constructor(private prisma: PrismaService, private settings: SettingsService, private adult: AdultService, private metadata: MetadataService, private torrents: TorrentsService) {}

  async rows(now = new Date()): Promise<EventRow[]> {
    const defs = activePicks(now, normalizeEventConfig(await this.settings.get('eventThemes')));
    if (!defs.length) return [];
    const keys = defs.map((d) => d.key).join();
    if (this.cache && this.cache.keys === keys && now.getTime() - this.cache.at < ROWS_MS) return this.cache.rows;
    const rows = this.build(defs, now);
    this.cache = { at: now.getTime(), keys, rows };
    rows.catch(() => { this.cache = undefined; });
    return rows;
  }

  /** Les fiches marquées d'un mot-clé de la fête. La recherche se fait à part : l'accueil ne l'attend jamais (au premier passage, seuls le texte et les genres comptent). */
  private taggedOf(def: PickDef, now: number): ReadonlySet<string> {
    const hit = this.tagged.get(def.key);
    if (def.keywords?.length && (!hit || now - hit.at > KEYWORDS_MS)) {
      const ids = hit?.ids ?? new Set<string>();
      this.tagged.set(def.key, { at: now, ids });
      void Promise.all((['movie', 'tv'] as const).map(async (type) => (await this.metadata.tmdbByKeywords(type, def.keywords!, type === 'movie' ? 15 : 5)).map((id) => `${type}:${id}`)))
        .then((found) => { this.tagged.set(def.key, { at: now, ids: new Set(found.flat()) }); this.cache = undefined; })
        .catch((e) => this.log.warn(`Mots-clés TMDB (${def.key}) : ${(e as Error).message}`));
    }
    return this.tagged.get(def.key)?.ids ?? new Set<string>();
  }

  private async build(defs: PickDef[], now: Date): Promise<EventRow[]> {
    const hidden = await this.adult.adultCategoryIds();
    const rows = await this.prisma.$queryRaw<(PickCandidate & { grp: string; type: string })[]>(Prisma.sql`
      SELECT DISTINCT ON (type, grp) * FROM (
        SELECT COALESCE(c."contentKind", pc."contentKind")::text AS type, t.id, t.genres, t.seeders, t."metaSource", t."metaExternalId", t.metadata->>'kind' AS kind, t.metadata->'titles'->0->>'title' AS title,
          t.metadata->>'originalTitle' AS "originalTitle", t.metadata->>'overview' AS overview,
          CASE WHEN jsonb_typeof(t.metadata->'originCountries') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(t.metadata->'originCountries')) END AS countries,
          COALESCE(NULLIF(t."metaSource", '') || ':' || NULLIF(t."metaExternalId", ''), lower(t.name)) AS grp
        FROM "Torrent" t JOIN "Category" c ON c.id = t."categoryId" LEFT JOIN "Category" pc ON pc.id = c."parentId"
        WHERE t.status = 'APPROVED' AND t.seeders >= 1 AND COALESCE(c."contentKind", pc."contentKind")::text IN ('FILM', 'SERIE')
          ${hidden.length ? Prisma.sql`AND NOT (t."categoryId" = ANY(${hidden}::text[]))` : Prisma.empty}
      ) x ORDER BY type, grp, seeders DESC`);
    const quebec = new Set(defs.some((d) => d.origin === 'QC') ? await this.torrents.quebecProductionIds() : []);
    const day = Math.floor(now.getTime() / 86_400_000);
    const picked = defs.map((def) => {
      const tagged = this.taggedOf(def, now.getTime());
      return { def, items: dailyOrder(rows.filter((c) => matchesPick(def, c, tagged, quebec)), day).slice(0, MAX_ITEMS) };
    }).filter((p) => p.items.length >= MIN_ITEMS);
    // La fiche commune aux épisodes d'une série ; un film garde la seule version retenue.
    const refOf = (c: PickCandidate & { type: string }) => (c.type === 'SERIE' && c.metaSource && c.metaExternalId ? `${c.metaSource}:${c.metaExternalId}` : null);
    const series = [...new Set(picked.flatMap((p) => p.items.map(refOf)).filter((r): r is string => !!r))];
    const episodes = series.length ? await this.prisma.$queryRaw<EpisodeTorrent[]>(Prisma.sql`
      SELECT t.id, t."metaSource" || ':' || t."metaExternalId" AS ref, t.name, t.season, t.episode, t.seeders
      FROM "Torrent" t JOIN "Category" c ON c.id = t."categoryId" LEFT JOIN "Category" pc ON pc.id = c."parentId"
      WHERE t.status = 'APPROVED' AND COALESCE(c."contentKind", pc."contentKind")::text = 'SERIE' AND (t."metaSource" || ':' || t."metaExternalId") = ANY(${series}::text[])
        ${hidden.length ? Prisma.sql`AND NOT (t."categoryId" = ANY(${hidden}::text[]))` : Prisma.empty}`) : [];
    return picked.map(({ def, items }) => ({
      key: def.key, title: def.title, name: def.name, icon: def.icon, more: def.more, ids: items.map((c) => c.id),
      all: withEpisodes(items.map((c) => ({ id: c.id, ref: refOf(c) })), episodes).slice(0, MAX_ALL),
    }));
  }
}

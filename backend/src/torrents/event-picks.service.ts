import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AdultService } from '../adult/adult.service';
import { MetadataService } from '../metadata/metadata.service';
import { TorrentsService } from './torrents.service';
import { normalizeEventConfig } from '../common/utils/event-themes';
import { activePicks, dailyOrder, matchesPick, type PickCandidate, type PickDef } from '../common/utils/event-picks';

export interface EventRow { key: string; title: string; name: string; icon: string; more: string; ids: string[] }

const ROWS_MS = 60 * 60_000;
const KEYWORDS_MS = 24 * 3600_000;
const MIN_ITEMS = 3;
/** Tout le catalogue de la fête (les rangées n'en montrent que le début). */
const MAX_ITEMS = 1000;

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
    const rows = await this.prisma.$queryRaw<(PickCandidate & { grp: string })[]>(Prisma.sql`
      SELECT DISTINCT ON (grp) * FROM (
        SELECT t.id, t.genres, t.seeders, t."metaSource", t."metaExternalId", t.metadata->>'kind' AS kind, t.metadata->'titles'->0->>'title' AS title,
          t.metadata->>'originalTitle' AS "originalTitle", t.metadata->>'overview' AS overview,
          CASE WHEN jsonb_typeof(t.metadata->'originCountries') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(t.metadata->'originCountries')) END AS countries,
          COALESCE(NULLIF(t."metaSource", '') || ':' || NULLIF(t."metaExternalId", ''), lower(t.name)) AS grp
        FROM "Torrent" t JOIN "Category" c ON c.id = t."categoryId" LEFT JOIN "Category" pc ON pc.id = c."parentId"
        WHERE t.status = 'APPROVED' AND t.seeders >= 1 AND COALESCE(c."contentKind", pc."contentKind")::text IN ('FILM', 'SERIE')
          ${hidden.length ? Prisma.sql`AND NOT (t."categoryId" = ANY(${hidden}::text[]))` : Prisma.empty}
      ) x ORDER BY grp, seeders DESC`);
    const quebec = new Set(defs.some((d) => d.origin === 'QC') ? await this.torrents.quebecProductionIds() : []);
    const day = Math.floor(now.getTime() / 86_400_000);
    return defs
      .map((def) => {
        const tagged = this.taggedOf(def, now.getTime());
        return { key: def.key, title: def.title, name: def.name, icon: def.icon, more: def.more, ids: dailyOrder(rows.filter((c) => matchesPick(def, c, tagged, quebec)), day).slice(0, MAX_ITEMS).map((c) => c.id) };
      })
      .filter((r) => r.ids.length >= MIN_ITEMS);
  }
}

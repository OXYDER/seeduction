import { gal, imdbSuggestUrl, isExtraId, mergeResults, richExtra, searchExtra } from './extra-providers';
import { pickTrailer, Trailer } from './trailer-pick';
import { releaseThumbnails, torrentImages } from '../covers/thumbnails';
import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { CoversService } from '../covers/covers.service';
import { PrismaService } from '../common/prisma.service';
import { TranslateService } from './translate.service';
import { cleanTitle } from '../importer/category-guess';
import { ficheGenres } from '../common/utils/genres';
import { KID_GENRE_WRITINGS, minAgeFromTmdb } from '../common/utils/kids';
import { releaseDateOf } from './release-date';
import { eventThumb, mapSportsEvent, parseSportName, pickSportsEvent, SportsClient, SportsEvent, SportsRateLimit, sportsQueries, sportsSubtitle, weekendQueries } from './sports';
import { looseKey, searchVariants, similarity, withoutSubtitle } from './title-search';
import { AutoMatch, ImdbHit, pickImdbHit, pickJikan, pickTvmaze, tvmazeGenreIds } from './auto-match';
import { adultQueries, collectStudios, parseAdultName, parseStudioId, pickPorndbMatch, PorndbHit, porndbCovers } from './porndb-match';

export interface SearchResult {
  id: string;
  title: string;
  subtitle: string;
  thumbnail: string | null;
}

export type MetadataDetail = Record<string, string>;
type EntityKind = 'PERSON' | 'COMPANY' | 'GENRE' | 'PLATFORM';

/** Une entité à rattacher au torrent (acteur, studio, genre...), avant sauvegarde en base. */
interface EntityDraft {
  type: EntityKind;
  role: string;
  name: string;
  source: string;
  externalId: string;
  imageUrl?: string | null; // URL externe : téléchargée sur Seeduction après coup
  detail?: string;
  position: number;
}

interface RichMetadata {
  source: string;
  /** Variables prêtes pour les modèles de description (titre, année, réalisateur...). */
  variables: Record<string, string>;
  /** Données d'affichage conservées sur le torrent (durée, note, bande-annonce...). */
  info: Record<string, any>;
  entities: EntityDraft[];
  coverUrl: string | null;
  /** Autres images à essayer si la première ne peut pas être enregistrée (trop lourde : 8 Mo au maximum, ou illisible). */
  coverFallbacks?: string[];
  backdropUrl: string | null;
  /** Autres images de la fiche (fonds, captures d'écran...) : une galerie sur la page du torrent. */
  gallery?: string[];
  /** Titres dans plusieurs langues / régions, un par ligne (recherche). */
  searchTitles?: string;
  /** Vrai si le synopsis affiché est bien en français (traduit, ou déjà français). */
  overviewOk?: boolean;
  /** Identifiant à enregistrer quand il diffère de celui choisi (fiche TMDB trouvée par la recherche « Sport »). */
  externalId?: string;
}

const TMDB_IMG = (process.env.TMDB_IMAGE_BASE_URL || 'https://image.tmdb.org/t/p').replace(/\/$/, ''); // modifiable pour les essais en local
const TMDB_API = (process.env.TMDB_BASE_URL || 'https://api.themoviedb.org/3').replace(/\/$/, ''); // modifiable pour les essais en local
const PORNDB_API = (process.env.THEPORNDB_BASE_URL || 'https://api.theporndb.net').replace(/\/$/, ''); // modifiable pour les essais en local
const SEARCHABLE_KINDS = ['FILM', 'SERIE', 'MUSIQUE', 'LIVRE', 'JEU', 'LOGICIEL', 'XXX', 'SPORT'] as const;

/** Retire les accents : « Amélie » devient « Amelie » (pour retrouver un titre saisi sans accents). */
export const deaccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Clé de comparaison de deux titres : sans accents, casse, ponctuation, ligatures (œ, æ), « & » lu « and », ni article au début. */
export const titleKey = (t: string): string => {
  const tokens = deaccent(t).toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length > 1 && ['the', 'le', 'la', 'les', 'l', 'un', 'une', 'a', 'an'].includes(tokens[0])) tokens.shift();
  return tokens.join('');
};

const slugify = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const unique = <T,>(items: T[], key: (t: T) => string) => {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(key(i)) ? false : (seen.add(key(i)), true)));
};

const formatMinutes = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`);
const genreDrafts = (names: string[]): EntityDraft[] =>
  unique(names.filter(Boolean), (n) => slugify(n)).map((name, i) => ({
    type: 'GENRE', role: 'GENRE', name, source: 'seeduction', externalId: slugify(name), position: i,
  }));

/**
 * Recherche de vraies métadonnées par catégorie, sans jamais rien inventer :
 * Film/Série -> TMDB (clé gratuite TMDB_API_KEY), Musique -> Deezer, Livre ->
 * Google Books puis Open Library, Jeu -> RAWG (clé gratuite RAWG_API_KEY). Les
 * personnes, studios, genres... trouvés sont enregistrés comme entités
 * partagées : cliquer dessus sur Seeduction liste tous les torrents concernés.
 */
@Injectable()
export class MetadataService {
  private readonly logger = new Logger(MetadataService.name);
  private tmdbKey = process.env.TMDB_API_KEY || null;
  private rawgKey = process.env.RAWG_API_KEY || null;
  private porndbKey = process.env.THEPORNDB_API_KEY || null;
  private sports = new SportsClient();
  private sportsBackfilling = false;

  constructor(private coversService: CoversService, private prisma: PrismaService, private translate: TranslateService) {}

  onModuleInit() {
    void this.fillMissingGenres().catch((e) => this.logger.warn(`Genres des fiches : ${e?.message ?? e}`));
  }

  /**
   * Les torrents envoyés sans genre (import automatique) ont pourtant ceux de leur fiche : on les recopie sur eux, sinon les catégories du catalogue ne les
   * comptent pas. Une seule requête, qui ne touche plus rien une fois le retard rattrapé.
   */
  private async fillMissingGenres() {
    const filled = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE "Torrent" t SET genres = f.names
      FROM (SELECT te."torrentId" AS id, (array_agg(e.name ORDER BY te.position, e.name))[1:8] AS names
            FROM "TorrentEntity" te JOIN "Entity" e ON e.id = te."entityId"
            WHERE te.role = 'GENRE' GROUP BY te."torrentId") f
      WHERE t.id = f.id AND COALESCE(cardinality(t.genres), 0) = 0`);
    if (filled) this.logger.log(`Genres recopiés depuis la fiche sur ${filled} torrent(s).`);
  }

  get supportedKinds(): string[] {
    // Les fournisseurs en arrière-plan (extra-providers.ts, sans clé) assurent déjà les séries, les jeux, la musique, les livres et les logiciels ; les films et le XXX demandent leur clé.
    const kinds: string[] = ['MUSIQUE', 'LIVRE', 'SERIE', 'JEU', 'LOGICIEL', 'SPORT'];
    if (this.tmdbKey) kinds.push('FILM');
    if (this.porndbKey) kinds.push('XXX');
    return kinds;
  }

  private async saveCover(externalUrl: string | null | undefined): Promise<string> {
    if (!externalUrl) return '';
    try {
      return await this.coversService.saveFromUrl(externalUrl);
    } catch {
      return '';
    }
  }

  /** Enregistre la première image de la liste qui passe (une affiche trop lourde ou illisible est sautée au profit de la suivante). */
  private async saveFirstCover(urls: (string | null | undefined)[]): Promise<string> {
    for (const u of [...new Set(urls.filter((x): x is string => !!x))]) {
      const local = await this.saveCover(u);
      if (local) return local;
    }
    return '';
  }

  private assertSearchable(kind: string) {
    if (!(SEARCHABLE_KINDS as readonly string[]).includes(kind)) {
      throw new BadRequestException(`Recherche non disponible pour la catégorie ${kind}`);
    }
    if (kind === 'FILM' && !this.tmdbKey) {
      throw new ServiceUnavailableException("La recherche de films n'est pas configurée (clé TMDB manquante).");
    }
    if (kind === 'XXX' && !this.porndbKey) {
      throw new ServiceUnavailableException("La recherche XXX n'est pas configurée (clé ThePornDB manquante).");
    }
  }

  // ------------------------------------------------------------------ recherche

  /**
   * Recherche de fiches : le fournisseur principal du type de contenu (TMDB, Deezer, Google Books, RAWG, ThePornDB), puis d'autres fournisseurs en arrière-plan (voir
   * extra-providers.ts) fusionnés dans la même liste, sans doublon : le membre ne voit jamais d'où vient une fiche, il a seulement plus de chances d'en trouver une.
   * Un fournisseur en panne ou sans clé est ignoré ; l'erreur n'est signalée que si aucun fournisseur ne répond.
   */
  async search(kind: string, query: string, year?: string, background = false): Promise<SearchResult[]> {
    if (!query?.trim()) throw new BadRequestException('Requête de recherche vide');
    this.assertSearchable(kind);
    let primaryError: unknown = null;
    const [primary, extra] = await Promise.all([
      this.searchPrimary(kind, query, year, background).catch((e) => { primaryError = e; return [] as SearchResult[]; }),
      searchExtra(kind, query, (u, n, h, b) => this.fetchJson(u, n, h, b)).catch(() => [] as SearchResult[]),
    ]);
    const merged = mergeResults(primary, extra);
    if (merged.length === 0 && primaryError) throw primaryError;
    return merged;
  }

  private async searchPrimary(kind: string, query: string, year?: string, background = false): Promise<SearchResult[]> {
    switch (kind) {
      case 'FILM':
        return this.searchTmdb('movie', query, year);
      case 'SERIE':
        return this.tmdbKey ? this.searchTmdb('tv', query, year) : [];
      case 'MUSIQUE':
        return this.searchDeezer(query);
      case 'LIVRE':
        return this.searchBooks(query);
      case 'JEU':
        return this.rawgKey ? this.searchRawg(query) : [];
      case 'XXX':
        return this.searchPorndb(query, !background);
      case 'SPORT':
        return this.searchSports(query, year);
      default:
        return [];
    }
  }

  /** Une requête TMDB dans trois langues en parallèle (fr-CA, fr-FR, en-US), fusionnée par fiche : un titre québécois, français, anglais ou original sort dans tous les cas. */
  private async tmdbPool(type: 'movie' | 'tv', query: string, year?: string): Promise<{ id: string; r: any; titles: string[] }[]> {
    const yearParam = year && /^\d{4}$/.test(year) ? `&${type === 'movie' ? 'year' : 'first_air_date_year'}=${year}` : '';
    const responses = await Promise.allSettled(
      ['fr-CA', 'fr-FR', 'en-US'].map((language) =>
        this.fetchJson(`${TMDB_API}/search/${type}?query=${encodeURIComponent(query)}&language=${language}${yearParam}&api_key=${this.tmdbKey}`, 'TMDB'),
      ),
    );
    if (responses.every((r) => r.status === 'rejected')) throw (responses[0] as PromiseRejectedResult).reason;
    const titleOf = (r: any): string => ((type === 'movie' ? r.title : r.name) ?? '').trim();
    const originalOf = (r: any): string => ((type === 'movie' ? r.original_title : r.original_name) ?? '').trim();
    const merged = new Map<string, { id: string; r: any; titles: string[] }>();
    for (const res of responses) {
      if (res.status !== 'fulfilled') continue;
      for (const r of res.value.results ?? []) {
        const id = String(r.id);
        const cur = merged.get(id) ?? { id, r, titles: [] }; // l'ordre de pertinence est celui de la première langue qui trouve la fiche
        for (const t of [titleOf(r), originalOf(r)]) if (t && !cur.titles.includes(t)) cur.titles.push(t);
        merged.set(id, cur);
      }
    }
    return [...merged.values()];
  }

  /**
   * Recherche de fiche TMDB tolérante. Un nom de release collé tel quel (« Coeur.de.Motard.2026.DOC.FRENCH... ») est réduit à son titre et son année ;
   * si la recherche exacte ne donne rien, on réessaie sans l'année (sorties de fin d'année), avec la ligature (« Coeur » -> « Cœur »), sans le sous-titre,
   * puis en raccourcissant le titre. Les résultats sont classés : titre identique d'abord, puis année la plus proche, puis pertinence TMDB.
   */
  private async searchTmdb(type: 'movie' | 'tv', query: string, year?: string): Promise<SearchResult[]> {
    let q = query.trim();
    let y = year && /^\d{4}$/.test(year) ? year : undefined;
    if (/[._]/.test(q) && !/\s/.test(q)) { const parsed = cleanTitle(q); if (parsed.title) { q = parsed.title; if (!y && parsed.year) y = String(parsed.year); } }

    // Variantes de la requête (sous-titre retiré, singulier / pluriel, sans article, plus courte...) : on s'arrête dès qu'une fiche quasi identique est trouvée
    // ou qu'on a assez de candidats ; si rien ne sort, on élargit jusqu'au bout plutôt que de laisser sans résultat.
    const base = withoutSubtitle(q);
    const closeEnough = (h: { titles: string[] }) => h.titles.some((t) => similarity(t, q) >= 0.9 || similarity(t, base) >= 0.9);
    const pool = new Map<string, { id: string; r: any; titles: string[] }>();
    for (const v of searchVariants(q, y)) {
      try {
        for (const hit of await this.tmdbPool(type, v.q, v.y)) if (!pool.has(hit.id)) pool.set(hit.id, hit);
      } catch (e) {
        if (!pool.size) throw e;
        break;
      }
      if ([...pool.values()].some(closeEnough) && pool.size >= 3) break;
      if (pool.size >= 8) break;
    }

    const wanted = titleKey(q);
    const dateOf = (r: any): string => String((type === 'movie' ? r.release_date : r.first_air_date) ?? '');
    const score = (h: { r: any; titles: string[] }, order: number) => {
      const exact = h.titles.some((t) => titleKey(t) === wanted) ? 1000 : 0;
      const close = Math.round(Math.max(...h.titles.map((t) => Math.max(similarity(t, q), similarity(t, base)))) * 400); // titre le plus ressemblant d'abord (« Zombie Car » pour « Zombie Cars - Sauvé de la scrap »)
      const gap = y && dateOf(h.r) ? Math.abs(Number(dateOf(h.r).slice(0, 4)) - Number(y)) : 9;
      return exact + close + (gap === 0 ? 100 : gap === 1 ? 50 : 0) - order; // le rang d'origine départage
    };
    const ranked = [...pool.values()].map((h, i) => ({ h, sc: score(h, i) })).sort((a, b) => b.sc - a.sc).map((x) => x.h);

    return ranked.slice(0, 14).map(({ id, r, titles }) => {
      const main = ((type === 'movie' ? r.title : r.name) ?? '').trim() || titles[0] || 'Sans titre';
      const others = titles.filter((t) => t !== main).slice(0, 3);
      return {
        id,
        title: main,
        subtitle: [dateOf(r).slice(0, 4), others.length ? `aussi : ${others.join(' / ')}` : ''].filter(Boolean).join(' · '),
        thumbnail: r.poster_path ? `${TMDB_IMG}/w342${r.poster_path}` : null,
      };
    });
  }

  /**
   * Événements sportifs : TheSportsDB (identifiants « sdb: »), et pour la lutte et les combats aussi TMDB, qui classe les galas comme des films (« tm: »)
   * et les émissions hebdomadaires comme des séries (« tv: »). La requête est le nom de la release ou un titre tapé à la main.
   */
  private async searchSports(query: string, year?: string): Promise<SearchResult[]> {
    const parsed = parseSportName(query);
    if (year && /^\d{4}$/.test(year) && !parsed.year) parsed.year = Number(year);
    const events = new Map<string, SportsEvent>();
    let failure: unknown = null;
    try {
      // Peu de requêtes : la clé gratuite est limitée. Sans résultat avec la date ou la saison, on essaie le titre seul.
      const queries = sportsQueries(parsed).slice(0, 3);
      for (const q of queries) {
        for (const e of await this.sports.search(q)) events.set(e.idEvent, e);
        if (events.size >= 3) break;
      }
      if (!events.size && queries[0]) for (const e of await this.sports.search({ e: queries[0].e })) events.set(e.idEvent, e);
      for (const q of weekendQueries(parsed, [...events.values()])) for (const e of await this.sports.search(q)) events.set(e.idEvent, e);
    } catch (e) { failure = e; }
    const results: SearchResult[] = [...events.values()].slice(0, 10).map((e) => ({ id: `sdb:${e.idEvent}`, title: e.strEvent, subtitle: sportsSubtitle(e), thumbnail: eventThumb(e) }));
    const fighting = parsed.league === 'WWE' || parsed.league === 'UFC' || parsed.league === 'All Elite Wrestling';
    if (this.tmdbKey && (fighting || !results.length) && parsed.title) {
      const promotion = parsed.league === 'All Elite Wrestling' ? 'AEW' : parsed.league === 'WWE' ? 'WWE' : '';
      const title = [promotion, parsed.title].filter(Boolean).join(' ');
      const [movies, shows] = await Promise.all([
        this.searchTmdb('movie', title, parsed.year ? String(parsed.year) : undefined).catch(() => [] as SearchResult[]),
        fighting ? this.searchTmdb('tv', title).catch(() => [] as SearchResult[]) : Promise.resolve([] as SearchResult[]),
      ]);
      results.push(...movies.slice(0, 5).map((r) => ({ ...r, id: `tm:${r.id}` })), ...shows.slice(0, 3).map((r) => ({ ...r, id: `tv:${r.id}` })));
    }
    if (!results.length && failure) throw new ServiceUnavailableException(failure instanceof SportsRateLimit ? failure.message : 'Impossible de joindre TheSportsDB.');
    return results;
  }

  private async richSport(id: string, background = false): Promise<RichMetadata> {
    const tmdb = id.match(/^(tm|tv):(\d{1,10})$/);
    if (tmdb) return { ...(await this.richTmdb(tmdb[1] === 'tv' ? 'tv' : 'movie', tmdb[2])), externalId: tmdb[2] };
    const event = id.match(/^sdb:(\d{1,12})$/);
    if (!event) throw new BadRequestException('Identifiant de fiche sportive invalide');
    let found: SportsEvent | null;
    try { found = await this.sports.lookup(event[1], background); } catch (e: any) {
      throw new ServiceUnavailableException(e instanceof SportsRateLimit ? e.message : 'Impossible de joindre TheSportsDB.');
    }
    if (!found) throw new NotFoundException('Événement introuvable');
    return { ...mapSportsEvent(found), entities: [] };
  }

  /** La fiche sûre d'une release sportive (voir pickSportsEvent), sinon null. Lutte et combats : à défaut, le titre exact chez TMDB. */
  private async matchSport(name: string): Promise<string | null> {
    const parsed = parseSportName(name);
    const seen: SportsEvent[] = [];
    for (const q of sportsQueries(parsed)) {
      seen.push(...(await this.sports.search(q, true)));
      const hit = pickSportsEvent(parsed, seen);
      if (hit) return `sdb:${hit.idEvent}`;
    }
    for (const q of weekendQueries(parsed, seen)) {
      const hit = pickSportsEvent(parsed, await this.sports.search(q, true));
      if (hit) return `sdb:${hit.idEvent}`;
    }
    const promotion = parsed.league === 'All Elite Wrestling' ? 'AEW' : parsed.league === 'WWE' ? 'WWE' : parsed.league === 'UFC' ? 'UFC' : null;
    if (!promotion || !this.tmdbKey || !parsed.title) return null;
    const title = parsed.title.toUpperCase().startsWith(promotion) ? parsed.title : `${promotion} ${parsed.title}`;
    // Une émission hebdomadaire datée (« WWE Raw 2025.03.03 ») est une série ; un gala est un film de son année.
    if (/\b(raw|smackdown|nxt|dynamite|collision|rampage)\b/i.test(title)) {
      const show = await this.autoMatch('tv', title);
      return show ? `tv:${show.id}` : null;
    }
    if (!parsed.year && !/\d/.test(title)) return null; // « Royal Rumble » sans année : il y en a un par an
    const movie = await this.autoMatch('movie', title, parsed.year ?? undefined);
    return movie ? `tm:${movie.id}` : null;
  }

  /**
   * Les torrents des catégories sportives sans fiche : quelques-uns toutes les 10 minutes (les nouveaux d'abord), ce qui couvre aussi les envois et les imports.
   * Un torrent sans correspondance sûre est marqué et n'est plus redemandé ; un service indisponible ne marque rien.
   */
  @Cron('*/10 * * * *')
  async backfillSportFiches() {
    if (this.sportsBackfilling) return;
    this.sportsBackfilling = true;
    try {
      const rows = await this.prisma.$queryRaw<{ id: string; name: string; metadata: any }[]>`
        SELECT t.id, t.name, t.metadata FROM "Torrent" t
        JOIN "Category" c ON c.id = t."categoryId" LEFT JOIN "Category" p ON p.id = c."parentId"
        WHERE t."metaSource" IS NULL AND t.status::text = 'APPROVED' AND (t.metadata->>'sportTried') IS NULL
          AND (c.name ~* '\\msports?\\M' OR p.name ~* '\\msports?\\M')
        ORDER BY t."createdAt" DESC LIMIT 5`;
      for (const t of rows) {
        const before = (t.metadata ?? {}) as Record<string, any>;
        try {
          const id = await this.matchSport(t.name);
          if (id) {
            await this.attach(t.id, 'SPORT', id, { background: true });
            continue;
          }
        } catch (e: any) {
          this.logger.warn(`Fiches sportives : ${e?.message ?? e}`);
          if (!(e instanceof NotFoundException)) break; // limite atteinte ou service indisponible : au prochain passage
        }
        await this.prisma.torrent.update({ where: { id: t.id }, data: { metadata: { ...before, sportTried: new Date().toISOString() } } });
      }
    } finally { this.sportsBackfilling = false; }
  }

  private async searchDeezer(query: string): Promise<SearchResult[]> {
    const url = `https://api.deezer.com/search/album?q=${encodeURIComponent(query)}&limit=12`;
    const res = await this.fetchJson(url, 'Deezer');
    return (res.data ?? []).map((a: any) => ({
      id: String(a.id),
      title: a.title ?? 'Sans titre',
      subtitle: a.artist?.name ?? '',
      thumbnail: a.cover_medium ?? a.cover ?? null,
    }));
  }

  /**
   * Google Books d'abord (meilleur en français) ; sa recherche anonyme est
   * limitée par un quota partagé qui renvoie souvent 429, donc en cas d'échec
   * on bascule sur Open Library (gratuit, sans clé). Une clé gratuite
   * GOOGLE_BOOKS_API_KEY supprime pratiquement le problème côté Google.
   */
  private async searchBooks(query: string): Promise<SearchResult[]> {
    try {
      const keyParam = process.env.GOOGLE_BOOKS_API_KEY ? `&key=${process.env.GOOGLE_BOOKS_API_KEY}` : '';
      const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=12&langRestrict=fr${keyParam}`;
      const res = await this.fetchJson(url, 'Google Books');
      const results: SearchResult[] = (res.items ?? []).map((b: any) => ({
        id: b.id,
        title: b.volumeInfo?.title ?? 'Sans titre',
        subtitle: [b.volumeInfo?.authors?.[0], b.volumeInfo?.publishedDate?.slice(0, 4)].filter(Boolean).join(' — '),
        thumbnail: b.volumeInfo?.imageLinks?.thumbnail ?? null,
      }));
      if (results.length > 0) return results;
    } catch {
      // Quota/erreur Google : on tente Open Library ci-dessous.
    }
    return this.searchOpenLibrary(query);
  }

  private async searchOpenLibrary(query: string): Promise<SearchResult[]> {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=12&fields=key,title,author_name,first_publish_year,cover_i`;
    const res = await this.fetchJson(url, 'Open Library');
    return (res.docs ?? []).map((d: any) => ({
      id: `ol:${String(d.key).replace('/works/', '')}`,
      title: d.title ?? 'Sans titre',
      subtitle: [d.author_name?.[0], d.first_publish_year].filter(Boolean).join(' — '),
      thumbnail: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
    }));
  }

  private async searchRawg(query: string): Promise<SearchResult[]> {
    const url = `https://api.rawg.io/api/games?search=${encodeURIComponent(query)}&page_size=12&key=${this.rawgKey}`;
    const res = await this.fetchJson(url, 'RAWG');
    return (res.results ?? []).map((g: any) => ({
      id: String(g.id),
      title: g.name ?? 'Sans titre',
      subtitle: [g.released?.slice(0, 4), unique<string>((g.platforms ?? []).map((p: any) => p.platform?.name).filter(Boolean), (n) => slugify(n)).join(', ')].filter(Boolean).join(' — '),
      thumbnail: g.background_image ?? null,
    }));
  }

  // --------------------------------------------------------------------- fiches

  /** Variables pour le générateur de description + pochette sauvegardée sur Seeduction. */
  async detail(kind: string, id: string): Promise<MetadataDetail> {
    if (!id) throw new BadRequestException('Identifiant manquant');
    this.assertSearchable(kind);
    const rich = await this.rich(kind, id);
    return { ...rich.variables, affiche: await this.saveFirstCover([rich.coverUrl, ...(rich.coverFallbacks ?? [])]) };
  }

  /**
   * Fiches de plusieurs films d'un coup (pack) : variables du générateur + date de sortie, triées par date de sortie (les films sans date en dernier).
   * 12 films au maximum ; un film introuvable est signalé sans faire échouer les autres.
   */
  async detailMany(kind: string, ids: string[]) {
    if (kind !== 'FILM') throw new BadRequestException('Les packs ne sont possibles que pour des films');
    this.assertSearchable(kind);
    const unique = [...new Set((ids ?? []).map((i) => String(i).trim()).filter((i) => /^\d{1,10}$/.test(i)))].slice(0, 12);
    if (unique.length === 0) throw new BadRequestException('Aucun film choisi');
    const films: (Record<string, any> & { id: string; releaseDate: string | null })[] = [];
    const failed: string[] = [];
    for (const id of unique) {
      try {
        const rich = await this.rich(kind, id);
        films.push({ id, releaseDate: (rich.info?.releaseDate as string | null) ?? null, ...rich.variables, affiche: await this.saveFirstCover([rich.coverUrl, ...(rich.coverFallbacks ?? [])]) });
      } catch { failed.push(id); }
    }
    if (films.length === 0) throw new BadRequestException('Aucune fiche n\'a pu être récupérée');
    const key = (f: { releaseDate: string | null; année?: string }) => (f.releaseDate && /^\d{4}/.test(f.releaseDate) ? f.releaseDate : f.année ? `${f.année}-99-99` : '9999-99-99');
    films.sort((a, b) => key(a as any).localeCompare(key(b as any)));
    return { films, failed };
  }

  /** La saga (collection TMDB) à laquelle appartient un film : tous ses films, par date de sortie. */
  async saga(id: string) {
    this.assertSearchable('FILM');
    if (!/^\d{1,10}$/.test(String(id))) throw new BadRequestException('Identifiant invalide');
    const rich = await this.richRaw('FILM', String(id));
    const c = (rich.info as any)?.collection as { id: number; name: string; parts: { tmdbId: number; title: string; releaseDate: string | null; year: string | null }[] } | null;
    if (!c || c.parts.length === 0) return { name: null, parts: [] };
    return { name: c.name, parts: c.parts.map((p) => ({ id: String(p.tmdbId), title: p.title, year: p.year, releaseDate: p.releaseDate })) };
  }

  /** Fiche complète, avec le synopsis traduit en français s'il ne l'est pas déjà. */
  private async rich(kind: string, id: string, background = false): Promise<RichMetadata> {
    const rich = await this.richRaw(kind, id, background);
    let ok = true;

    // Synopsis de la présentation générée.
    const description = rich.variables?.description;
    if (typeof description === 'string' && description) {
      const d = await this.toFrenchSafe(description);
      rich.variables.description = d.text;
      ok = ok && d.ok;
    }
    // Synopsis et slogan affichés dans l'entête de la fiche (souvent le même texte : la traduction est mise en cache).
    if (typeof rich.info?.overview === 'string' && rich.info.overview) {
      const o = await this.toFrenchSafe(rich.info.overview);
      rich.info.overview = o.text;
      ok = ok && o.ok;
    }
    if (typeof rich.info?.tagline === 'string' && rich.info.tagline) {
      rich.info.tagline = (await this.toFrenchSafe(rich.info.tagline)).text;
    }
    rich.overviewOk = ok;
    return rich;
  }

  /** Traduit en français un texte qui ne l'est pas ; `ok` est faux si la traduction a échoué (on réessaiera plus tard). */
  private async toFrenchSafe(text: string): Promise<{ text: string; ok: boolean }> {
    if (!text || text.trim().length < 40) return { text, ok: true };
    if (this.translate.detect(text) === 'fr') return { text, ok: true };
    const translated = await this.translate.toFrench(text);
    return translated ? { text: translated.text, ok: true } : { text, ok: false };
  }

  /**
   * Torrents envoyés avant la traduction du synopsis : on les traduit petit à petit (quelques-uns toutes
   * les 10 minutes, pour rester dans les limites du service de traduction gratuit).
   */
  @Cron('*/10 * * * *')
  async backfillOverviews() {
    const torrents = await this.prisma.torrent.findMany({
      where: { metaSource: { not: null }, overviewTranslatedAt: null },
      select: { id: true, metadata: true },
      take: 5,
    });
    for (const t of torrents) {
      const info = ((t.metadata as any) ?? {}) as Record<string, any>;
      try {
        let ok = true;
        if (typeof info.overview === 'string' && info.overview) {
          const o = await this.toFrenchSafe(info.overview);
          info.overview = o.text;
          ok = o.ok;
        }
        if (typeof info.tagline === 'string' && info.tagline) info.tagline = (await this.toFrenchSafe(info.tagline)).text;
        if (ok) await this.prisma.torrent.update({ where: { id: t.id }, data: { metadata: info as any, overviewTranslatedAt: new Date() } });
      } catch (err: any) {
        this.logger.warn(`Traduction du synopsis : ${err?.message ?? err}`);
      }
    }
  }

  private richRaw(kind: string, id: string, background = false): Promise<RichMetadata> {
    // Une fiche d'un fournisseur en arrière-plan (identifiant à préfixe : « steam:… », « tvm:… »).
    if (isExtraId(id)) return richExtra(kind, id, (u, n, h) => this.fetchJson(u, n, h)) as Promise<RichMetadata>;
    switch (kind) {
      case 'FILM':
        return this.richTmdb('movie', id);
      case 'SERIE':
        return this.richTmdb('tv', id);
      case 'MUSIQUE':
        return this.richDeezer(id);
      case 'LIVRE':
        return id.startsWith('ol:') ? this.richOpenLibrary(id.slice(3)) : this.richBooks(id);
      case 'JEU':
        return this.richRawg(id);
      case 'XXX':
        return this.richPorndb(id);
      case 'SPORT':
        return this.richSport(id, background);
      default:
        throw new BadRequestException(`Recherche non disponible pour la catégorie ${kind}`);
    }
  }

  private async richTmdb(type: 'movie' | 'tv', id: string): Promise<RichMetadata> {
    const url =
      `${TMDB_API}/${type}/${encodeURIComponent(id)}?language=fr-FR` +
      `&append_to_response=credits,videos,external_ids,alternative_titles,translations,images,${type === 'movie' ? 'release_dates' : 'content_ratings'}&include_video_language=fr,en,null&include_image_language=fr,en,null&api_key=${this.tmdbKey}`;
    const r = await this.fetchJson(url, 'TMDB');
    if (r.success === false) throw new NotFoundException('Fiche introuvable sur TMDB');

    const isMovie = type === 'movie';
    const title = (isMovie ? r.title : r.name) ?? '';
    const original = (isMovie ? r.original_title : r.original_name) ?? '';
    const date: string = (isMovie ? r.release_date : r.first_air_date) ?? '';
    const runtime: number | null = isMovie ? r.runtime || null : r.episode_run_time?.[0] || null;
    const img = (path: string | null | undefined, size = 'w185') => (path ? `${TMDB_IMG}/${size}${path}` : null);

    const cast: any[] = (r.credits?.cast ?? []).slice(0, 12);
    const crew: any[] = r.credits?.crew ?? [];
    const pickCrew = (jobs: string[], max: number) =>
      unique(crew.filter((c) => jobs.includes(c.job)).sort((a, b) => jobs.indexOf(a.job) - jobs.indexOf(b.job)), (c) => String(c.id)).slice(0, max);
    const directors = pickCrew(['Director'], 3);
    const producers = pickCrew(['Producer', 'Executive Producer'], 4);
    const writers = pickCrew(['Screenplay', 'Writer', 'Story', 'Author'], 3);
    const creators: any[] = (r.created_by ?? []).slice(0, 3);
    const companies: any[] = (r.production_companies ?? []).slice(0, 4);
    const networks: any[] = (r.networks ?? []).slice(0, 3);
    const genres: string[] = (r.genres ?? []).map((g: any) => g.name);

    // Saga (suites/préquelles) : liste des films de la collection TMDB.
    let collection: { id: number; name: string; parts: { tmdbId: number; title: string; releaseDate: string | null; year: string | null }[] } | null = null;
    if (isMovie && r.belongs_to_collection?.id) {
      try {
        const c = await this.fetchJson(`${TMDB_API}/collection/${r.belongs_to_collection.id}?language=fr-FR&api_key=${this.tmdbKey}`, 'TMDB');
        collection = {
          id: c.id,
          name: c.name,
          parts: (c.parts ?? [])
            .map((p: any) => ({ tmdbId: p.id, title: p.title, releaseDate: p.release_date || null, year: p.release_date ? String(p.release_date).slice(0, 4) : null }))
            .sort((a: any, b: any) => String(a.releaseDate ?? '9999').localeCompare(String(b.releaseDate ?? '9999'))),
        };
      } catch {
        collection = { id: r.belongs_to_collection.id, name: r.belongs_to_collection.name, parts: [] };
      }
    }
    const seasonList = isMovie
      ? null
      : (r.seasons ?? [])
          .filter((s: any) => s.season_number > 0)
          .map((s: any) => ({ number: s.season_number, name: s.name, episodeCount: s.episode_count ?? null, airDate: s.air_date ?? null }));

    // Bande-annonce : toujours la meilleure vidéo disponible (français, puis anglais ; à défaut teaser ou extrait), et si la fiche n'en a aucune, des recherches plus larges (autres langues, saisons d'une série).
    const trailer: Trailer | null = pickTrailer(r.videos?.results) ?? (await this.tmdbTrailerFallback(type, r.id, r.number_of_seasons).catch(() => null));

    const person = (p: any, role: string, position: number, detail?: string): EntityDraft => ({
      type: 'PERSON', role, name: p.name, source: 'tmdb', externalId: String(p.id), imageUrl: img(p.profile_path), detail, position,
    });
    const company = (c: any, role: string, position: number): EntityDraft => ({
      type: 'COMPANY', role, name: c.name, source: 'tmdb', externalId: String(c.id), imageUrl: img(c.logo_path), position,
    });

    const entities: EntityDraft[] = [
      ...cast.map((c, i) => person(c, 'ACTOR', i, c.character || undefined)),
      ...directors.map((c, i) => person(c, 'DIRECTOR', i)),
      ...producers.map((c, i) => person(c, 'PRODUCER', i)),
      ...writers.map((c, i) => person(c, 'WRITER', i)),
      ...creators.map((c, i) => person(c, 'CREATOR', i)),
      ...companies.map((c, i) => company(c, 'STUDIO', i)),
      ...networks.map((c, i) => company(c, 'NETWORK', i)),
      ...genreDrafts(genres),
    ];

    // Tous les titres connus (traductions + titres alternatifs par région) : sert à retrouver le torrent quel que soit le titre cherché.
    const titleEntries: { title: string; lang: string }[] = [];
    const pushTitle = (t: unknown, lang: string) => {
      const v = typeof t === 'string' ? t.trim() : '';
      if (v) titleEntries.push({ title: v, lang });
    };
    pushTitle(title, 'fr');
    pushTitle(original, 'original');
    for (const tr of r.translations?.translations ?? []) {
      pushTitle(isMovie ? tr.data?.title : tr.data?.name, `${tr.iso_639_1 ?? ''}${tr.iso_3166_1 ? `-${tr.iso_3166_1}` : ''}`);
    }
    for (const alt of (isMovie ? r.alternative_titles?.titles : r.alternative_titles?.results) ?? []) pushTitle(alt.title, alt.iso_3166_1 ?? '');
    const knownTitles = unique(titleEntries, (e) => e.title.toLowerCase()).slice(0, 60);
    const searchTitles = this.buildSearchTitles(knownTitles.map((t) => t.title));

    const rating = typeof r.vote_average === 'number' && r.vote_count > 0 ? r.vote_average : null;
    const names = (list: any[]) => list.map((p) => p.name).join(', ');

    return {
      source: 'tmdb',
      variables: {
        titre: title,
        titre_original: original && original !== title ? original : '',
        année: date.slice(0, 4),
        description: r.overview ?? '',
        genre: genres.join(', '),
        durée: runtime ? formatMinutes(runtime) : '',
        note: rating !== null ? `${rating.toFixed(1).replace('.', ',')} / 10` : '',
        réalisateur: names(directors.length ? directors : creators),
        acteurs: names(cast.slice(0, 6)),
        studio: names(companies.slice(0, 3)),
      },
      info: {
        kind: type,
        minAge: minAgeFromTmdb(type, r), // cote d'âge (section Enfants de Seeduction TV)
        originalTitle: original || null,
        originalLanguage: String(r.original_language ?? ''), // section Québec Only : tourné à l'origine en français ?
        originCountries: Array.isArray(r.origin_country) ? r.origin_country.map(String) : [],
        tagline: r.tagline || null,
        releaseDate: date || null,
        runtime,
        rating,
        votes: r.vote_count ?? null,
        status: r.status ?? null,
        countries: (r.production_countries ?? []).map((c: any) => c.name),
        languages: (r.spoken_languages ?? []).map((l: any) => l.name || l.english_name),
        imdbId: r.imdb_id || r.external_ids?.imdb_id || null,
        tmdbId: r.id,
        website: r.homepage || null,
        seasons: r.number_of_seasons ?? null,
        episodes: r.number_of_episodes ?? null,
        overview: r.overview || null,
        collection,
        seasonList,
        titles: knownTitles.slice(0, 40),
        trailer: trailer ? { site: 'YouTube', key: trailer.key, name: trailer.name } : null,
      },
      entities,
      coverUrl: img(r.poster_path, 'w500'),
      backdropUrl: img(r.backdrop_path, 'w1280'),
      // Autres fonds d'écran : d'abord ceux sans texte incrusté, puis les mieux notés (le fond principal est déjà utilisé).
      gallery: [...((r.images?.backdrops ?? []) as any[])]
        .filter((b) => b?.file_path && b.file_path !== r.backdrop_path)
        .sort((a, b) => Number(!!a.iso_639_1) - Number(!!b.iso_639_1) || (b.vote_average ?? 0) - (a.vote_average ?? 0))
        .slice(0, 8).map((b) => img(b.file_path, 'w1280')).filter((u): u is string => !!u),
      searchTitles,
    };
  }

  /** Langue et pays d'origine d'une fiche TMDB (rattrapage des anciennes fiches). null : fiche introuvable ou TMDB non configuré. */
  async tmdbOrigin(type: 'movie' | 'tv', tmdbId: string): Promise<{ originalLanguage: string; originCountries: string[] } | null> {
    if (!this.tmdbKey || !/^\d+$/.test(tmdbId)) return null;
    const r = await this.fetchJson(`${TMDB_API}/${type}/${tmdbId}?api_key=${this.tmdbKey}`, 'TMDB');
    if (!r || r.success === false) return null;
    return { originalLanguage: String(r.original_language ?? ''), originCountries: Array.isArray(r.origin_country) ? r.origin_country.map(String) : [] };
  }

  /**
   * Prochain épisode et dernier épisode sorti d'une série TMDB, pour le suivi de séries (« prévenez-moi quand le prochain épisode sort »).
   * Renvoie null si TMDB n'est pas configuré ; lève une erreur si TMDB ne répond pas.
   */
  async seriesAirInfo(tmdbId: string): Promise<{ title: string; cover: string | null; status: string | null; next: { airDate: string | null; season: number; episode: number; name: string | null } | null; last: { airDate: string | null; season: number; episode: number } | null } | null> {
    if (!this.tmdbKey) return null;
    const r = await this.fetchJson(`${TMDB_API}/tv/${encodeURIComponent(tmdbId)}?language=fr-FR&api_key=${this.tmdbKey}`, 'TMDB');
    if (!r || r.success === false) throw new NotFoundException('Série introuvable sur TMDB');
    const ep = (e: any) => (e && Number.isInteger(e.season_number) && Number.isInteger(e.episode_number) ? { airDate: e.air_date || null, season: e.season_number as number, episode: e.episode_number as number } : null);
    const next = ep(r.next_episode_to_air), last = ep(r.last_episode_to_air);
    return {
      title: r.name ?? '', cover: r.poster_path ? `${TMDB_IMG}/w342${r.poster_path}` : null, status: r.status ?? null,
      next: next ? { ...next, name: r.next_episode_to_air?.name || null } : null, last,
    };
  }

  /** Une ligne par titre, plus une variante sans accents (« Amélie » et « Amelie »), pour la recherche. */
  private buildSearchTitles(titles: string[]): string {
    const lines = unique(titles.flatMap((t) => [t, deaccent(t)]), (t) => t.toLowerCase());
    return lines.join('\n').slice(0, 6000);
  }

  private async richDeezer(id: string): Promise<RichMetadata> {
    const a = await this.fetchJson(`https://api.deezer.com/album/${encodeURIComponent(id)}`, 'Deezer');
    if (a.error) throw new NotFoundException('Album introuvable sur Deezer');

    const tracks: any[] = a.tracks?.data ?? [];
    const genres: string[] = (a.genres?.data ?? []).map((g: any) => g.name);
    const artists = unique([a.artist, ...(a.contributors ?? [])].filter(Boolean), (x: any) => String(x.id)).slice(0, 6);

    const entities: EntityDraft[] = [
      ...artists.map((x: any, i: number): EntityDraft => ({
        type: 'PERSON', role: 'ARTIST', name: x.name, source: 'deezer', externalId: String(x.id), imageUrl: x.picture_big ?? x.picture_medium ?? null, position: i,
      })),
      ...(a.label ? [{ type: 'COMPANY', role: 'LABEL', name: a.label, source: 'seeduction', externalId: slugify(a.label), position: 0 } as EntityDraft] : []),
      ...genreDrafts(genres),
    ];

    return {
      source: 'deezer',
      variables: {
        titre: a.title ?? '',
        artiste: a.artist?.name ?? '',
        année: a.release_date ? String(a.release_date).slice(0, 4) : '',
        genre: genres.join(', '),
        label: a.label ?? '',
        durée: a.duration ? formatMinutes(Math.round(a.duration / 60)) : '',
        fichiers: tracks.map((t) => t.title).filter(Boolean).join(', '),
        // Deezer ne fournit pas de texte de présentation d'album — laissé vide, jamais inventé.
        description: '',
      },
      info: {
        releaseDate: a.release_date ?? null,
        label: a.label ?? null,
        nbTracks: a.nb_tracks ?? null,
        duration: a.duration ?? null,
        recordType: a.record_type ?? null,
        deezerId: a.id,
        tracks: tracks.slice(0, 80).map((t) => ({ title: t.title, duration: t.duration })),
      },
      entities,
      coverUrl: a.cover_big ?? a.cover_medium ?? null,
      backdropUrl: null,
    };
  }

  private bookEntities(authors: string[], publisher: string | undefined, categories: string[]): EntityDraft[] {
    return [
      ...unique(authors.filter(Boolean), (n) => slugify(n)).map((name, i): EntityDraft => ({
        type: 'PERSON', role: 'AUTHOR', name, source: 'seeduction', externalId: slugify(name), position: i,
      })),
      ...(publisher ? [{ type: 'COMPANY', role: 'PUBLISHER', name: publisher, source: 'seeduction', externalId: slugify(publisher), position: 0 } as EntityDraft] : []),
      ...genreDrafts(categories),
    ];
  }

  private async richBooks(id: string): Promise<RichMetadata> {
    const keyParam = process.env.GOOGLE_BOOKS_API_KEY ? `?key=${process.env.GOOGLE_BOOKS_API_KEY}` : '';
    const b = await this.fetchJson(`https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(id)}${keyParam}`, 'Google Books');
    const info = b.volumeInfo ?? {};
    const categories: string[] = unique(
      (info.categories ?? []).flatMap((c: string) => c.split('/')).map((c: string) => c.trim()).filter(Boolean),
      (c: string) => slugify(c),
    ).slice(0, 4);
    const isbn = (info.industryIdentifiers ?? []).find((x: any) => x.type === 'ISBN_13')?.identifier ?? null;

    return {
      source: 'google-books',
      variables: {
        titre: info.title ?? '',
        auteur: (info.authors ?? []).join(', '),
        année: info.publishedDate ? String(info.publishedDate).slice(0, 4) : '',
        genre: categories.join(', '),
        éditeur: info.publisher ?? '',
        pages: info.pageCount ? String(info.pageCount) : '',
        description: info.description ?? '',
      },
      info: {
        publishedDate: info.publishedDate ?? null,
        publisher: info.publisher ?? null,
        pageCount: info.pageCount ?? null,
        language: info.language ?? null,
        isbn,
        rating: info.averageRating ?? null,
      },
      entities: this.bookEntities(info.authors ?? [], info.publisher, categories),
      coverUrl: info.imageLinks?.thumbnail ?? null,
      backdropUrl: null,
    };
  }

  private async richOpenLibrary(workId: string): Promise<RichMetadata> {
    const work = await this.fetchJson(`https://openlibrary.org/works/${encodeURIComponent(workId)}.json`, 'Open Library');
    const authorKeys: string[] = (work.authors ?? []).map((a: any) => a.author?.key).filter(Boolean).slice(0, 3);
    const authors = (
      await Promise.all(authorKeys.map((k) => this.fetchJson(`https://openlibrary.org${k}.json`, 'Open Library').then((a) => a.name as string).catch(() => '')))
    ).filter(Boolean);
    const description = typeof work.description === 'string' ? work.description : (work.description?.value ?? '');
    const year = String(work.first_publish_date ?? '').match(/\d{4}/)?.[0] ?? '';
    const subjects: string[] = (work.subjects ?? []).filter((s: string) => s.length < 40).slice(0, 4);

    return {
      source: 'openlibrary',
      variables: { titre: work.title ?? '', auteur: authors.join(', '), année: year, genre: subjects.join(', '), description },
      info: { publishedDate: work.first_publish_date ?? null },
      entities: this.bookEntities(authors, undefined, subjects),
      coverUrl: work.covers?.[0] ? `https://covers.openlibrary.org/b/id/${work.covers[0]}-L.jpg` : null,
      backdropUrl: null,
    };
  }

  private async richRawg(id: string): Promise<RichMetadata> {
    const g = await this.fetchJson(`https://api.rawg.io/api/games/${encodeURIComponent(id)}?key=${this.rawgKey}`, 'RAWG');
    const genres: string[] = (g.genres ?? []).map((x: any) => x.name);
    const platforms: string[] = unique<string>((g.platforms ?? []).map((p: any) => p.platform?.name).filter(Boolean), (n) => slugify(n));
    const studio = (x: any, role: string, i: number): EntityDraft => ({
      type: 'COMPANY', role, name: x.name, source: 'rawg', externalId: String(x.id), imageUrl: x.image_background ?? null, position: i,
    });
    const developers: any[] = (g.developers ?? []).slice(0, 3);
    const publishers: any[] = (g.publishers ?? []).slice(0, 3);
    const shots = await this.fetchJson(`https://api.rawg.io/api/games/${encodeURIComponent(id)}/screenshots?key=${this.rawgKey}`, 'RAWG').catch(() => null);

    return {
      source: 'rawg',
      variables: {
        titre: g.name ?? '',
        année: g.released ? String(g.released).slice(0, 4) : '',
        genre: genres.join(', '),
        développeur: developers.map((d) => d.name).join(', '),
        éditeur: publishers.map((d) => d.name).join(', '),
        plateformes: platforms.join(', '),
        note: g.metacritic ? `${g.metacritic} / 100 (Metacritic)` : '',
        description: g.description_raw ?? '',
      },
      info: {
        released: g.released ?? null,
        metacritic: g.metacritic ?? null,
        rating: g.rating ?? null,
        playtime: g.playtime ?? null,
        website: g.website || null,
        esrb: g.esrb_rating?.name ?? null,
        rawgId: g.id,
      },
      entities: [
        ...developers.map((d, i) => studio(d, 'DEVELOPER', i)),
        ...publishers.map((d, i) => studio(d, 'PUBLISHER', i)),
        ...genreDrafts(genres),
        ...platforms.map((name, i): EntityDraft => ({ type: 'PLATFORM', role: 'PLATFORM', name, source: 'seeduction', externalId: slugify(name), position: i })),
      ],
      coverUrl: g.background_image ?? null,
      backdropUrl: g.background_image_additional ?? null,
      gallery: gal(((shots?.results ?? []) as any[]).map((x) => x?.image)),
    };
  }

  // ------------------------------------------------------------ ThePornDB (XXX)

  private porndbHeaders() {
    return { Authorization: `Bearer ${this.porndbKey}`, Accept: 'application/json' };
  }

  private porndbNextAt = 0;
  private porndbCooldownUntil = 0;
  private porndbCache = new Map<string, { at: number; value: any }>();

  /**
   * Toutes les requêtes ThePornDB passent ici. Leur serveur refuse (429) quand on va trop vite : elles sont donc espacées (l'import en tâche de fond environ une toutes les 1,5 s,
   * la recherche d'un membre ou du staff beaucoup moins, et elle passe avant), reprises après une pause si ThePornDB répond quand même 429, et gardées 15 minutes en mémoire
   * (le même titre, le même studio ne sont jamais demandés deux fois).
   */
  private async porndbJson(url: string, interactive = false): Promise<any> {
    const hit = this.porndbCache.get(url);
    if (hit && Date.now() - hit.at < 15 * 60_000) return hit.value;
    const spacing = interactive ? 300 : 1500;
    for (let attempt = 0; ; attempt++) {
      const now = Date.now();
      const start = Math.max(now, this.porndbNextAt, this.porndbCooldownUntil);
      if (interactive && start - now > 25_000) throw new ServiceUnavailableException(`ThePornDB limite le nombre de recherches : réessaie dans ${Math.ceil((start - now) / 1000)} secondes.`);
      this.porndbNextAt = start + spacing;
      if (start > now) await new Promise((r) => setTimeout(r, start - now));
      try {
        const value = await this.fetchJson(url, 'ThePornDB', this.porndbHeaders());
        if (this.porndbCache.size > 600) this.porndbCache.clear();
        this.porndbCache.set(url, { at: Date.now(), value });
        return value;
      } catch (e: any) {
        if (!/\(429\)/.test(String(e?.message ?? e)) || attempt >= 2) throw e;
        const pause = 30_000 * (attempt + 1);
        this.porndbCooldownUntil = Date.now() + pause;
        this.logger.warn(`ThePornDB : trop de requêtes (429), pause de ${pause / 1000} s`);
      }
    }
  }

  /** Recherche manuelle : si rien ne sort avec le texte tel quel, on réessaie sans son premier mot, puis sans les deux premiers (le nom du studio collé devant le titre empêche de trouver le film). */
  private async searchPorndb(query: string, interactive = true): Promise<SearchResult[]> {
    const words = query.trim().split(/\s+/).filter(Boolean);
    const hasWork = (r: SearchResult[]) => r.some((x) => !x.id.startsWith('studio:'));
    let res = await this.searchPorndbOnce(query, interactive);
    for (let cut = 1; cut <= 2 && !hasWork(res) && words.length - cut >= 2; cut++) {
      const alt = await this.searchPorndbOnce(words.slice(cut).join(' '), interactive).catch(() => [] as SearchResult[]);
      if (hasWork(alt)) res = alt;
    }
    return res;
  }

  /** Studios d'abord (pour un pack : on rattache la release au studio plutôt qu'à l'un de ses films), puis films et scènes. Les ids sont préfixés "studio:" / "scene:" / "movie:". */
  private async searchPorndbOnce(query: string, interactive = true): Promise<SearchResult[]> {
    const q = encodeURIComponent(query);
    const call = (type: 'scenes' | 'movies' | 'sites') =>
      this.porndbJson(`${PORNDB_API}/${type}?q=${q}&per_page=10`, interactive).then((r) => (r.data ?? []) as any[]);
    const [scenes, movies, sites] = await Promise.allSettled([call('scenes'), call('movies'), call('sites')]);
    if (scenes.status === 'rejected' && movies.status === 'rejected') throw scenes.reason;
    const studios = collectStudios(sites.status === 'fulfilled' ? sites.value : [], [...(movies.status === 'fulfilled' ? movies.value : []), ...(scenes.status === 'fulfilled' ? scenes.value : [])])
      .map((s): SearchResult => ({ id: s.id, title: s.name, subtitle: s.count > 0 ? `🏢 Studio · ${s.count} résultat${s.count > 1 ? 's' : ''} ci-dessous` : '🏢 Studio', thumbnail: s.logo }));

    const toResult = (type: 'scene' | 'movie') => (r: any): SearchResult => ({
      id: `${type}:${r.id}`,
      title: r.title ?? '',
      subtitle: [type === 'movie' ? 'Film' : 'Scène', r.site?.name, r.date ? String(r.date).slice(0, 4) : ''].filter(Boolean).join(' · '),
      thumbnail: r.poster || r.image || r.posters?.small || null,
    });
    return [
      ...studios,
      ...(movies.status === 'fulfilled' ? movies.value.slice(0, 6).map(toResult('movie')) : []),
      ...(scenes.status === 'fulfilled' ? scenes.value.slice(0, 8).map(toResult('scene')) : []),
    ];
  }

  /**
   * Fiche ThePornDB qui correspond SANS AMBIGUÏTÉ à un nom de release adulte (scène : site + date + interprètes ; film : titre exact + année), pour le
   * rattachement automatique à l'import. Null sans clé, sans correspondance claire ou en cas d'erreur : le cas douteux est proposé à la vérification manuelle.
   */
  async porndbMatch(name: string): Promise<{ id: string; title: string; year?: string } | null> {
    if (!this.porndbKey) return null;
    const p = parseAdultName(name);
    const queries = adultQueries(p);
    // Un film se cherche parmi les films, puis parmi les scènes (un film court est parfois classé comme scène) ; une scène parmi les scènes.
    const types: ('movies' | 'scenes')[] = p.kind === 'scene' ? ['scenes'] : ['movies', 'scenes'];
    try {
      for (const type of types) {
        for (const q of queries) {
          const res = await this.porndbJson(`${PORNDB_API}/${type}?q=${encodeURIComponent(q)}&per_page=25`);
          const kind = type === 'scenes' ? 'scene' : 'movie';
          const hits: PorndbHit[] = ((res.data ?? []) as any[]).map((r) => ({
            id: `${kind}:${r.id}`, kind, title: String(r.title ?? ''), date: r.date ? String(r.date).slice(0, 10) : undefined, site: r.site?.name ?? r.studio?.name ?? undefined,
            performers: (r.performers ?? []).map((x: any) => (x.parent ?? x)?.name).filter(Boolean),
          }));
          const hit = pickPorndbMatch(name, hits);
          if (hit) return { id: hit.id, title: hit.title, year: hit.date?.slice(0, 4) };
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Une release sans l'étiquette « XXX » dont les premiers mots sont un studio connu de ThePornDB (« Raven.Productions.Titre.1080p.mp4 ») est une release adulte : on peut alors la
   * ranger en XXX et chercher sa fiche sur ThePornDB, au lieu de chercher un film sur TMDB. Faux = pas de rattachement, jamais d'erreur.
   */
  async porndbStudioPrefix(name: string): Promise<string | null> {
    if (!this.porndbKey) return null;
    const p = parseAdultName(name);
    if (p.kind !== 'movie') return null;
    const words = (p.studio ? `${p.studio} ${p.title}` : p.title).split(' ').filter(Boolean);
    if (words.length < 3) return null;
    try {
      const res = await this.porndbJson(`${PORNDB_API}/sites?q=${encodeURIComponent(words.slice(0, 2).join(' '))}&per_page=10`);
      const head = words.map((w) => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')).filter(Boolean);
      for (const s of (res.data ?? []) as any[]) {
        const flat = String(s?.name ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
        if (flat.length < 5) continue;
        let acc = '';
        for (let i = 0; i < Math.min(head.length - 1, 3); i++) { acc += head[i]; if (acc === flat) return String(s.name); }
      }
      return null;
    } catch {
      return null;
    }
  }

  /** Fiche d'un STUDIO (pack de plusieurs films ou scènes du même studio) : son nom, son logo et sa description ; le studio est rattaché au torrent comme entité « studio ». */
  private async richPorndbStudio(id: string): Promise<RichMetadata> {
    const p = parseStudioId(id);
    if (!p) throw new BadRequestException('Identifiant de studio invalide');
    let g: any = null;
    try { const res = await this.porndbJson(`${PORNDB_API}/sites/${encodeURIComponent(p.uuid)}`, true); g = res.data ?? res; } catch { g = null; } // le nom contenu dans l'identifiant suffit si le détail est indisponible
    const name: string = String(g?.name ?? p.name ?? '').trim();
    if (!name) throw new ServiceUnavailableException('Studio introuvable sur ThePornDB.');
    const logo: string | null = g?.logo || g?.poster || null;
    return {
      source: 'theporndb',
      variables: { titre: name, année: '', description: g?.description ?? '', genre: '', durée: '', acteurs: '', studio: name },
      info: { kind: 'studio', overview: g?.description || null, website: g?.url || null, porndbId: p.uuid },
      entities: [{ type: 'COMPANY', role: 'STUDIO', name, source: 'theporndb', externalId: String(p.uuid), imageUrl: logo, position: 0 }],
      coverUrl: logo,
      backdropUrl: null,
    };
  }

  private async richPorndb(id: string): Promise<RichMetadata> {
    if (id.startsWith('studio:')) return this.richPorndbStudio(id);
    const [type, rawId] = id.includes(':') ? (id.split(':') as [string, string]) : ['scene', id];
    const path = type === 'movie' ? 'movies' : 'scenes';
    const res = await this.porndbJson(`${PORNDB_API}/${path}/${encodeURIComponent(rawId)}`, true);
    const g = res.data ?? res;

    const performers: any[] = (g.performers ?? []).map((p: any) => p.parent ?? p).filter((p: any) => p?.name).slice(0, 12);
    const tags: string[] = (g.tags ?? []).map((t: any) => t.name).filter(Boolean);
    const site = g.site ?? g.studio ?? null;
    const seconds = Number(g.duration) || 0;
    const date: string = g.date ? String(g.date) : '';

    const entities: EntityDraft[] = [
      ...performers.map((p, i): EntityDraft => ({
        type: 'PERSON', role: 'ACTOR', name: p.name, source: 'theporndb', externalId: String(p.id), imageUrl: p.image || p.face || null, position: i,
      })),
      ...(site?.name
        ? [{ type: 'COMPANY', role: 'STUDIO', name: site.name, source: 'theporndb', externalId: String(site.uuid ?? site.id ?? slugify(site.name)), imageUrl: site.logo || null, position: 0 } as EntityDraft]
        : []),
      ...genreDrafts(tags),
    ];

    return {
      source: 'theporndb',
      variables: {
        titre: g.title ?? '',
        année: date.slice(0, 4),
        description: g.description ?? '',
        genre: tags.slice(0, 10).join(', '),
        durée: seconds ? formatMinutes(Math.round(seconds / 60)) : '',
        acteurs: performers.slice(0, 8).map((p) => p.name).join(', '),
        studio: site?.name ?? '',
      },
      info: {
        kind: type === 'movie' ? 'movie' : 'scene',
        releaseDate: date || null,
        runtime: seconds ? Math.round(seconds / 60) : null,
        overview: g.description || null,
        website: g.url || null,
        porndbId: g.id ?? rawId,
      },
      entities,
      ...porndbCovers(g),
      backdropUrl: g.background?.large || g.background?.full || null,
    };
  }

  /** Épisodes d'une saison (titre, date) — pour lister lesquels sont disponibles sur Seeduction. */
  async seasonEpisodes(tmdbId: string, season: number) {
    if (!this.tmdbKey) throw new ServiceUnavailableException("La recherche Film/Série n'est pas configurée (clé TMDB manquante).");
    if (!/^\d+$/.test(tmdbId) || !Number.isInteger(season) || season < 0) throw new BadRequestException('Paramètres invalides');
    const r = await this.fetchJson(`${TMDB_API}/tv/${tmdbId}/season/${season}?language=fr-FR&api_key=${this.tmdbKey}`, 'TMDB');
    return (r.episodes ?? []).map((e: any) => ({
      number: e.episode_number,
      name: e.name || `Épisode ${e.episode_number}`,
      airDate: e.air_date || null,
      runtime: e.runtime || null,
    }));
  }

  // ------------------------------------------------------- rattachement au torrent

  /**
   * Enregistre la fiche complète d'un torrent (voir Torrent.metadata) et relie
   * les entités trouvées (acteurs, studios, genres...) : elles sont partagées
   * entre tous les torrents, donc navigables. Les photos sont ensuite
   * téléchargées sur Seeduction en arrière-plan.
   */
  async attach(torrentId: string, kind: string, id: string, opts: { replaceCover?: boolean; replaceGenres?: boolean; background?: boolean } = {}) {
    this.assertSearchable(kind);
    const rich = await this.rich(kind, id, opts.background);

    await this.prisma.torrent.update({
      where: { id: torrentId },
      data: {
        metaSource: rich.source, metaExternalId: rich.externalId ?? id, metadata: rich.info as any,
        overviewTranslatedAt: rich.overviewOk ? new Date() : null,
        ...(rich.searchTitles !== undefined ? { searchTitles: rich.searchTitles } : {}),
      },
    });
    await this.storeReleaseDate(torrentId, rich.externalId ?? id, rich.info).catch((e) => this.logger.warn(`Date de sortie : ${e?.message ?? e}`));

    // Les genres choisis à l'envoi priment ; sans eux, ceux de la fiche (les catégories du catalogue lisent le torrent).
    const genres = ficheGenres(rich.entities);
    if (genres.length) {
      const current = opts.replaceGenres ? null : await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { genres: true } });
      if (!current?.genres?.length) await this.prisma.torrent.update({ where: { id: torrentId }, data: { genres } });
    }

    const pendingImages: { entityId: string; url: string }[] = [];
    for (const e of rich.entities) {
      const entity = await this.prisma.entity.upsert({
        where: { type_source_externalId: { type: e.type, source: e.source, externalId: e.externalId } },
        update: {},
        create: { type: e.type, name: e.name, source: e.source, externalId: e.externalId },
      });
      await this.prisma.torrentEntity.upsert({
        where: { torrentId_entityId_role: { torrentId, entityId: entity.id, role: e.role } },
        update: { detail: e.detail ?? null, position: e.position },
        create: { torrentId, entityId: entity.id, role: e.role, detail: e.detail ?? null, position: e.position },
      });
      if (e.imageUrl && !entity.imageUrl) pendingImages.push({ entityId: entity.id, url: e.imageUrl });
    }

    // Affiche à remplacer : elle passe AVANT les autres images et on l'attend, pour que la page montre la nouvelle dès la réponse.
    const cover = opts.replaceCover ? await this.replaceCoverNow(torrentId, rich.coverUrl, rich.coverFallbacks) : undefined;

    void this.downloadImages(torrentId, pendingImages, rich.backdropUrl, opts.replaceCover ? null : rich.coverUrl, rich.coverFallbacks, rich.gallery, rich.coverUrl).catch((err) =>
      this.logger.warn(`Téléchargement des images de la fiche échoué : ${err?.message ?? err}`),
    );
    return { cover };
  }

  /** « replaced » : nouvelle affiche en place ; « kept » : la fiche n'en a pas d'utilisable ; « pending » : trop lent, elle arrivera plus tard. */
  private async replaceCoverNow(torrentId: string, coverUrl: string | null, fallbacks: string[] = [], waitMs = 20_000): Promise<'replaced' | 'kept' | 'pending'> {
    const job = this.setCover(torrentId, coverUrl, fallbacks, true).then((done) => (done ? 'replaced' as const : 'kept' as const)).catch((e) => {
      this.logger.warn(`Affiche de la fiche : ${e?.message ?? e}`);
      return 'kept' as const;
    });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'pending'>((resolve) => { timer = setTimeout(() => resolve('pending'), waitMs); });
    try { return await Promise.race([job, late]); } finally { clearTimeout(timer); }
  }

  /** Pochette : sans `force`, seulement si le torrent n'en a pas déjà une (celle du formulaire d'envoi, ou choisie par le membre, reste prioritaire). */
  private async setCover(torrentId: string, coverUrl: string | null, fallbacks: string[] = [], force = false): Promise<boolean> {
    if (!coverUrl) return false;
    const t = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { coverImage: true } });
    if (!t || (!force && t.coverImage)) return false;
    const local = await this.saveFirstCover([coverUrl, ...fallbacks]);
    if (!local) return false;
    await this.prisma.torrent.update({ where: { id: torrentId }, data: { coverImage: local } });
    if (t.coverImage) await this.releaseImages([t.coverImage]);
    return true;
  }

  /**
   * Les torrents envoyés avant l'arrivée des titres multilingues n'ont pas de liste de titres : on les
   * complète petit à petit (quelques-uns toutes les 10 minutes, sans dépasser les limites de TMDB).
   */
  @Cron('*/10 * * * *')
  async backfillSearchTitles() {
    if (!this.tmdbKey) return;
    const torrents = await this.prisma.torrent.findMany({
      where: { metaSource: 'tmdb', metaExternalId: { not: null }, searchTitles: null },
      select: { id: true, metaExternalId: true, metadata: true },
      take: 10,
    });
    for (const t of torrents) {
      try {
        const kind = (t.metadata as any)?.kind === 'tv' ? 'tv' : 'movie';
        const rich = await this.richTmdb(kind, t.metaExternalId!);
        await this.prisma.torrent.update({
          where: { id: t.id },
          data: { searchTitles: rich.searchTitles ?? '', metadata: { ...((t.metadata as object) ?? {}), titles: rich.info.titles ?? [] } as any },
        });
      } catch (err: any) {
        // Fiche disparue de TMDB ou service indisponible : on marque « fait » si la fiche n'existe plus, sinon on réessaiera.
        if (err instanceof NotFoundException) await this.prisma.torrent.update({ where: { id: t.id }, data: { searchTitles: '' } });
        else this.logger.warn(`Titres multilingues : ${err?.message ?? err}`);
      }
    }
  }

  /**
   * Remplace la fiche d'un torrent déjà sur le site (modération) : les anciens liens (acteurs, studios, genres...) sont retirés, la nouvelle fiche est
   * rattachée comme à l'envoi. `replaceCover` : l'affiche de la nouvelle fiche devient aussi la pochette du torrent.
   */
  async replaceFiche(torrentId: string, kind: string, id: string, replaceCover: boolean) {
    const t = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { id: true, metadata: true } });
    if (!t) throw new NotFoundException('Torrent introuvable');
    if (!id || !/^[\w:.-]{1,120}$/.test(id)) throw new BadRequestException('Identifiant de fiche invalide');
    this.assertSearchable(kind);
    const rich = await this.rich(kind, id); // la fiche doit exister avant de toucher à l'ancienne
    if (!rich) throw new NotFoundException('Fiche introuvable');
    await this.prisma.torrentEntity.deleteMany({ where: { torrentId } });
    const { cover } = await this.attach(torrentId, kind, id, { replaceCover, replaceGenres: true });
    await this.releaseImages(torrentImages({ metadata: t.metadata })); // les images de l'ancienne fiche
    return { replaced: true, cover };
  }

  /** Retire la fiche d'un torrent (mauvaise fiche) : métadonnées et liens supprimés, la pochette est gardée. */
  async clearFiche(torrentId: string) {
    const t = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { id: true, metadata: true } });
    if (!t) throw new NotFoundException('Torrent introuvable');
    await this.prisma.torrentEntity.deleteMany({ where: { torrentId } });
    await this.prisma.torrent.update({ where: { id: torrentId }, data: { metaSource: null, metaExternalId: null, metadata: { sportTried: new Date().toISOString() }, searchTitles: null, overviewTranslatedAt: null, releaseDate: null } });
    await this.releaseImages(torrentImages({ metadata: t.metadata }));
    return { cleared: true };
  }

  private releaseImages(urls: string[]) {
    return releaseThumbnails((url) => this.prisma.torrent.count({ where: { coverImage: url } }), urls);
  }

  private episodeDates = new Map<string, Map<number, string | null>>();

  /** Date de diffusion d'un épisode de série (TMDB), mémorisée par saison. Null si inconnue ou si TMDB n'est pas joignable. */
  private async episodeAirDate(tmdbId: string, season: string | null | undefined, episode: string | null | undefined): Promise<string | null> {
    if (!this.tmdbKey || !season || !episode || !/^\d+$/.test(season) || !/^\d+$/.test(episode)) return null;
    const key = `${tmdbId}:${season}`;
    let eps = this.episodeDates.get(key);
    if (!eps) {
      try { eps = new Map((await this.seasonEpisodes(tmdbId, Number(season))).map((e: any) => [Number(e.number), e.airDate as string | null])); }
      catch { return null; }
      this.episodeDates.set(key, eps);
    }
    return eps.get(Number(episode)) ?? null;
  }

  /** Calcule et enregistre la date de sortie d'un torrent (voir release-date.ts) d'après sa fiche, sa saison et son épisode. */
  private async storeReleaseDate(torrentId: string, tmdbId: string, info: any) {
    const t = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { season: true, episode: true } });
    const airDate = info?.kind === 'tv' ? await this.episodeAirDate(tmdbId, t?.season, t?.episode) : null;
    const date = releaseDateOf(info, t?.season, airDate);
    await this.prisma.$executeRaw`UPDATE "Torrent" SET "releaseDate" = ${date} WHERE id = ${torrentId}`; // sans toucher à la date de modification
  }

  private releaseCursor: Date | null = null;
  private releaseDone = false;

  /**
   * Rattrapage : les torrents qui ont une fiche mais pas de date de sortie (envoyés avant cette fonction) la reçoivent petit à petit
   * (200 par passe toutes les 10 minutes ; les épisodes de série interrogent TMDB, 8 appels au plus par passe).
   */
  @Cron('*/10 * * * *')
  async backfillReleaseDates() {
    if (this.releaseDone) return;
    const rows = await this.prisma.torrent.findMany({
      where: { metaSource: { not: null }, releaseDate: null, ...(this.releaseCursor ? { createdAt: { gt: this.releaseCursor } } : {}) },
      orderBy: { createdAt: 'asc' }, take: 200,
      select: { id: true, createdAt: true, metaExternalId: true, metadata: true, season: true, episode: true },
    });
    let calls = 0;
    for (const r of rows) {
      const info: any = r.metadata;
      if (!info) continue;
      const needsNetwork = info.kind === 'tv' && /^\d+$/.test(r.season ?? '') && /^\d+$/.test(r.episode ?? '');
      if (needsNetwork && calls >= 8 && !this.episodeDates.has(`${r.metaExternalId}:${r.season}`)) continue; // la suite à la prochaine passe
      if (needsNetwork && !this.episodeDates.has(`${r.metaExternalId}:${r.season}`)) calls++;
      const airDate = needsNetwork ? await this.episodeAirDate(r.metaExternalId!, r.season, r.episode) : null;
      const date = releaseDateOf(info, r.season, airDate);
      if (date) await this.prisma.$executeRaw`UPDATE "Torrent" SET "releaseDate" = ${date} WHERE id = ${r.id} AND "releaseDate" IS NULL`;
    }
    if (rows.length < 200) this.releaseDone = true;
    else this.releaseCursor = rows[rows.length - 1].createdAt;
  }

  /**
   * Torrents importés automatiquement dont la fiche TMDB est rattachée mais qui n'ont pas de pochette (l'import ne passe pas par le formulaire d'envoi,
   * qui enregistre l'affiche) : on la télécharge petit à petit (quelques-unes toutes les 10 minutes). Un torrent dont la fiche n'a pas d'affiche n'est pas réessayé.
   */
  @Cron('*/10 * * * *')
  async backfillPorndbCovers() {
    if (!this.porndbKey) return;
    const torrents = await this.prisma.torrent.findMany({
      where: { metaSource: 'theporndb', metaExternalId: { not: null }, coverImage: null },
      select: { id: true, metaExternalId: true, metadata: true },
      take: 40,
    });
    for (const t of torrents.filter((x) => !(x.metadata as any)?.coverTried).slice(0, 5)) {
      try {
        const rich = await this.richPorndb(t.metaExternalId!);
        const local = await this.saveFirstCover([rich.coverUrl, ...(rich.coverFallbacks ?? [])]);
        await this.prisma.torrent.update({ where: { id: t.id }, data: local ? { coverImage: local } : { metadata: { ...((t.metadata as object) ?? {}), coverTried: true } as any } });
      } catch (err: any) {
        this.logger.warn(`Pochette ThePornDB manquante : ${err?.message ?? err}`);
      }
    }
  }

  /** Toutes les 10 minutes : les torrents à fiche ThePornDB sans pochette (affiche trop lourde au moment de l'envoi, ou absente) en reçoivent une. */
  @Cron('*/10 * * * *')
  async backfillPorndbCoversTick() {
    await this.backfillPorndbCovers().catch((e) => this.logger.warn(`Pochettes ThePornDB : ${e?.message ?? e}`));
  }

  async backfillImportedCovers() {
    if (!this.tmdbKey) return;
    const imported = await this.prisma.importItem.findMany({ where: { torrentId: { not: null } }, select: { torrentId: true } });
    if (imported.length === 0) return;
    const torrents = await this.prisma.torrent.findMany({
      where: { id: { in: imported.map((i) => i.torrentId!) }, metaSource: 'tmdb', metaExternalId: { not: null }, coverImage: null },
      select: { id: true, metaExternalId: true, metadata: true },
      take: 40,
    });
    for (const t of torrents.filter((x) => !(x.metadata as any)?.coverTried).slice(0, 5)) {
      try {
        const kind = (t.metadata as any)?.kind === 'tv' ? 'tv' : 'movie';
        const rich = await this.richTmdb(kind, t.metaExternalId!);
        const local = await this.saveCover(rich.coverUrl);
        await this.prisma.torrent.update({ where: { id: t.id }, data: local ? { coverImage: local } : { metadata: { ...((t.metadata as object) ?? {}), coverTried: true } as any } });
      } catch (err: any) {
        if (err instanceof NotFoundException) await this.prisma.torrent.update({ where: { id: t.id }, data: { metadata: { ...((t.metadata as object) ?? {}), coverTried: true } as any } });
        else this.logger.warn(`Pochette des torrents importés : ${err?.message ?? err}`);
      }
    }
  }

  /**
   * Enregistre sur Seeduction la galerie d'images de la fiche (au plus 10, trois à la fois) et la note dans `metadata.gallery`.
   * `galleryTried` évite de la redemander à chaque passage quand le fournisseur n'a rien de plus à offrir.
   */
  private async saveGallery(torrentId: string, urls: string[] | undefined, exclude: (string | null)[] = []): Promise<void> {
    const wanted = (urls ?? []).filter((u) => u && !exclude.includes(u)).slice(0, 10);
    const saved: string[] = [];
    for (let i = 0; i < wanted.length; i += 3) {
      const part = await Promise.all(wanted.slice(i, i + 3).map((u) => this.saveCover(u)));
      saved.push(...part.filter(Boolean));
    }
    const t = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { metadata: true } });
    if (!t) return;
    await this.prisma.torrent.update({ where: { id: torrentId }, data: { metadata: { ...((t.metadata as object) ?? {}), gallery: [...new Set(saved)], galleryTried: true } as any } });
  }

  /**
   * Torrents dont la fiche est rattachée mais qui n'ont pas encore de galerie (envoyés avant son arrivée) : on la récupère petit à petit,
   * quelques-uns toutes les 10 minutes, auprès du fournisseur d'origine de la fiche.
   */
  @Cron('*/10 * * * *')
  async backfillGalleries() {
    const rows = await this.prisma.$queryRaw<{ id: string; metaExternalId: string; metaSource: string; metadata: any }[]>`
      SELECT id, "metaExternalId", "metaSource", metadata FROM "Torrent"
      WHERE "metaSource" IN ('tmdb', 'rawg', 'tvmaze', 'jikan', 'steam', 'itunes', 'musicbrainz', 'flathub')
        AND "metaExternalId" IS NOT NULL AND (metadata IS NULL OR (metadata->>'galleryTried') IS NULL
          OR ("metaSource" IN ('steam', 'jikan') AND (metadata->>'trailerTried') IS NULL))
      ORDER BY "createdAt" DESC LIMIT 4`;
    for (const t of rows) {
      try {
        const kind = this.galleryKind(t.metaSource, t.metadata);
        const rich = kind ? await this.richRaw(kind, t.metaExternalId) : null;
        if (!t.metadata?.galleryTried) await this.saveGallery(t.id, rich?.gallery, [rich?.backdropUrl ?? null, rich?.coverUrl ?? null]);
        // Bande-annonce des jeux (Steam) et des animés (MyAnimeList), arrivée après l'enregistrement de leur fiche.
        if (t.metaSource === 'steam' || t.metaSource === 'jikan') {
          const cur = await this.prisma.torrent.findUnique({ where: { id: t.id }, select: { metadata: true } });
          const trailer = (rich?.info as any)?.trailer ?? null;
          await this.prisma.torrent.update({ where: { id: t.id }, data: { metadata: { ...((cur?.metadata as object) ?? {}), ...(trailer && !(cur?.metadata as any)?.trailer ? { trailer } : {}), trailerTried: true } as any } });
        }
      } catch (err: any) {
        this.logger.warn(`Galerie d'images : ${err?.message ?? err}`);
        // Une fiche introuvable chez le fournisseur n'est pas redemandée sans fin.
        if (err instanceof NotFoundException) {
          if (!t.metadata?.galleryTried) await this.saveGallery(t.id, [], []).catch(() => undefined);
          const cur = await this.prisma.torrent.findUnique({ where: { id: t.id }, select: { metadata: true } }).catch(() => null);
          await this.prisma.torrent.update({ where: { id: t.id }, data: { metadata: { ...((cur?.metadata as object) ?? {}), trailerTried: true } as any } }).catch(() => undefined);
        }
      }
    }
  }

  // ------------------------------------------------------------------ bandes-annonces

  /** Recherche plus large quand TMDB ne donne aucune bande-annonce : toutes les langues courantes, puis les trois dernières saisons d'une série. */
  private async tmdbTrailerFallback(type: 'movie' | 'tv', id: string | number, seasons?: number | null): Promise<Trailer | null> {
    const wide = await this.fetchJson(`${TMDB_API}/${type}/${encodeURIComponent(String(id))}?append_to_response=videos&include_video_language=fr,en,es,de,it,pt,ja,ko,null&api_key=${this.tmdbKey}`, 'TMDB');
    let found = pickTrailer(wide?.videos?.results);
    if (found || type !== 'tv') return found;
    const last = Math.max(1, Number(seasons ?? wide?.number_of_seasons) || 1);
    for (let n = last; n >= Math.max(1, last - 2) && !found; n--) {
      const s = await this.fetchJson(`${TMDB_API}/tv/${encodeURIComponent(String(id))}/season/${n}?append_to_response=videos&include_video_language=fr,en,null&api_key=${this.tmdbKey}`, 'TMDB').catch(() => null);
      found = pickTrailer(s?.videos?.results);
    }
    return found;
  }

  /** Meilleure bande-annonce d'une fiche TMDB (appel léger : seulement les vidéos), avec les recherches de secours. */
  private async tmdbTrailerFor(type: 'movie' | 'tv', id: string | number): Promise<Trailer | null> {
    const r = await this.fetchJson(`${TMDB_API}/${type}/${encodeURIComponent(String(id))}?append_to_response=videos&include_video_language=fr,en,null&api_key=${this.tmdbKey}`, 'TMDB');
    return pickTrailer(r?.videos?.results) ?? (await this.tmdbTrailerFallback(type, id, r?.number_of_seasons));
  }

  /**
   * Cote d'âge des films et des séries dont la fiche ne l'a pas encore (affichée sur la fiche ; la section « Enfants » de Seeduction TV n'accepte un titre
   * qu'une fois la réponse connue, d'où les titres familiaux et jeunesse d'abord). Soixante titres toutes les cinq minutes (une demande et une écriture chacun).
   */
  @Cron('*/5 * * * *')
  async rateTitles() {
    if (!this.tmdbKey) return;
    const rows = await this.prisma.$queryRaw<{ metaSource: string; metaExternalId: string; kind: string | null; imdbId: string | null; ids: string[] }[]>`
      SELECT t."metaSource", t."metaExternalId", COALESCE(c."contentKind", pc."contentKind")::text AS kind, MAX(t.metadata->>'imdbId') AS "imdbId", array_agg(t.id) AS ids
      FROM "Torrent" t JOIN "Category" c ON c.id = t."categoryId" LEFT JOIN "Category" pc ON pc.id = c."parentId"
      WHERE t."metaSource" IN ('tmdb', 'tvmaze') AND t."metaExternalId" IS NOT NULL AND t.status::text <> 'REJECTED'
        AND COALESCE(c."contentKind", pc."contentKind")::text IN ('FILM', 'SERIE') AND (t.metadata->'minAge') IS NULL
      GROUP BY 1, 2, 3 ORDER BY bool_or(t.genres && ${KID_GENRE_WRITINGS}::text[]) DESC, MAX(t."createdAt") DESC LIMIT 60`;
    for (const t of rows) {
      try {
        const minAge = await this.tmdbMinAge(t);
        await this.prisma.$executeRaw`UPDATE "Torrent" SET metadata = jsonb_set(CASE WHEN jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END, '{minAge}', to_jsonb(${minAge}::int)) WHERE id = ANY(${t.ids}::text[])`;
      } catch (err: any) {
        this.logger.warn(`Cote d'âge de ${t.metaSource}:${t.metaExternalId} : ${err?.message ?? err}`); // redemandée au prochain passage
      }
    }
  }

  private async tmdbMinAge(t: { metaSource: string; metaExternalId: string; kind: string | null; imdbId: string | null }): Promise<number> {
    let type: 'movie' | 'tv' = t.kind === 'SERIE' ? 'tv' : 'movie';
    let id = t.metaExternalId;
    if (t.metaSource === 'tvmaze') {
      // Une fiche TVmaze est rattachée à TMDB par son identifiant IMDb ; sans lui, aucune cote connue.
      if (!t.imdbId) return -1;
      const f = await this.fetchJson(`${TMDB_API}/find/${encodeURIComponent(t.imdbId)}?external_source=imdb_id&api_key=${this.tmdbKey}`, 'TMDB');
      const tv = f?.tv_results?.[0]; const movie = f?.movie_results?.[0];
      if (!tv && !movie) return -1;
      type = tv ? 'tv' : 'movie';
      id = String((tv ?? movie).id);
    }
    const r = await this.fetchJson(`${TMDB_API}/${type}/${encodeURIComponent(id)}/${type === 'movie' ? 'release_dates' : 'content_ratings'}?api_key=${this.tmdbKey}`, 'TMDB');
    return r?.success === false ? -1 : minAgeFromTmdb(type, r);
  }

  /**
   * Films et séries sans bande-annonce : on la cherche à nouveau petit à petit, parce qu'elle sort souvent après la fiche (le lendemain, après 3 jours, 7 jours,
   * puis chaque mois, 8 fois au plus). Les fiches venues de TVmaze sont rattachées à TMDB par leur identifiant IMDb. Cinq fiches toutes les 15 minutes.
   */
  @Cron('*/15 * * * *')
  async retryTrailers() {
    if (!this.tmdbKey) return;
    const rows = await this.prisma.$queryRaw<{ id: string; metaExternalId: string; metaSource: string; metadata: any }[]>`
      SELECT id, "metaExternalId", "metaSource", metadata FROM "Torrent"
      WHERE "metaSource" IN ('tmdb', 'tvmaze') AND "metaExternalId" IS NOT NULL AND status::text <> 'REJECTED'
        AND (metadata IS NULL OR (metadata->'trailer') IS NULL OR jsonb_typeof(metadata->'trailer') = 'null')
        AND COALESCE((metadata->>'trailerChecks')::int, 0) < 8
        AND ((metadata->>'trailerCheckedAt') IS NULL
          OR (metadata->>'trailerCheckedAt')::timestamptz < now() - (CASE COALESCE((metadata->>'trailerChecks')::int, 0)
               WHEN 1 THEN interval '1 day' WHEN 2 THEN interval '3 days' WHEN 3 THEN interval '7 days' ELSE interval '30 days' END))
      ORDER BY (metadata->>'trailerCheckedAt') ASC NULLS FIRST, "createdAt" DESC LIMIT 5`;
    for (const t of rows) await this.checkTrailer(t);
  }

  /** Cherche la bande-annonce de ce torrent (TMDB ; les fiches TVmaze passent par leur identifiant IMDb) et note la vérification dans sa fiche. */
  private async checkTrailer(t: { id: string; metaExternalId: string; metaSource: string; metadata: any }): Promise<Trailer | null> {
    let trailer: Trailer | null = null;
    try {
      if (t.metaSource === 'tmdb') {
        trailer = await this.tmdbTrailerFor(this.galleryKind('tmdb', t.metadata) === 'SERIE' ? 'tv' : 'movie', t.metaExternalId);
      } else if (t.metadata?.imdbId) {
        const f = await this.fetchJson(`${TMDB_API}/find/${encodeURIComponent(String(t.metadata.imdbId))}?external_source=imdb_id&api_key=${this.tmdbKey}`, 'TMDB');
        const tv = f?.tv_results?.[0]; const movie = f?.movie_results?.[0];
        if (tv || movie) trailer = await this.tmdbTrailerFor(tv ? 'tv' : 'movie', (tv ?? movie).id);
      }
    } catch (err: any) {
      this.logger.warn(`Bande-annonce de ${t.id} : ${err?.message ?? err}`);
    }
    try {
      const cur = await this.prisma.torrent.findUnique({ where: { id: t.id }, select: { metadata: true } });
      const m = ((cur?.metadata ?? {}) as Record<string, any>);
      await this.prisma.torrent.update({ where: { id: t.id }, data: { metadata: { ...m, ...(trailer && !m.trailer ? { trailer } : {}), trailerCheckedAt: new Date().toISOString(), trailerChecks: (Number(m.trailerChecks) || 0) + 1 } as any } });
      if (trailer) void this.saveTrailerPoster(t.id).catch(() => undefined); // sans faire attendre qui consulte la fiche
    } catch { /* la fiche a pu être supprimée entre-temps */ }
    return trailer;
  }

  private trailerAsked = new Map<string, number>();

  /**
   * Bande-annonce d'un torrent dont la fiche n'en a pas : recherche tout de suite (ouverture d'une fiche dans Seeduction TV), au plus une fois par heure et par torrent
   * pour ne pas solliciter TMDB à chaque ouverture. Renvoie null si rien n'est trouvé (la reprise automatique réessaie les jours suivants).
   */
  async ensureTrailer(torrentId: string): Promise<Trailer | null> {
    if (!this.tmdbKey) return null;
    const last = this.trailerAsked.get(torrentId) ?? 0;
    if (Date.now() - last < 3_600_000) return null;
    if (this.trailerAsked.size > 2000) this.trailerAsked.clear();
    this.trailerAsked.set(torrentId, Date.now());
    const t = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { id: true, metaSource: true, metaExternalId: true, metadata: true } });
    if (!t?.metaSource || !t.metaExternalId || !['tmdb', 'tvmaze'].includes(t.metaSource)) return null;
    return this.checkTrailer({ id: t.id, metaSource: t.metaSource, metaExternalId: t.metaExternalId, metadata: t.metadata });
  }

  /** Type de contenu à passer à `richRaw` pour retrouver la fiche d'un torrent selon son fournisseur. */
  private galleryKind(source: string, info: any): string | null {
    switch (source) {
      case 'tmdb': return info?.kind === 'tv' ? 'SERIE' : 'FILM';
      case 'rawg': case 'steam': return 'JEU';
      case 'tvmaze': case 'jikan': return 'SERIE';
      case 'musicbrainz': return 'MUSIQUE';
      case 'flathub': return 'LOGICIEL';
      case 'itunes': return info?.nbTracks !== undefined ? 'MUSIQUE' : 'LOGICIEL';
      default: return null;
    }
  }

  private async downloadImages(torrentId: string, images: { entityId: string; url: string }[], backdropUrl: string | null, coverUrl: string | null = null, coverFallbacks: string[] = [], gallery: string[] = [], posterUrl: string | null = coverUrl) {
    await Promise.all(
      images.map(async ({ entityId, url }) => {
        const local = await this.saveCover(url);
        if (local) await this.prisma.entity.update({ where: { id: entityId }, data: { imageUrl: local } });
      }),
    );
    if (backdropUrl) {
      const local = await this.saveCover(backdropUrl);
      if (local) {
        const t = await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { metadata: true } });
        await this.prisma.torrent.update({ where: { id: torrentId }, data: { metadata: { ...((t?.metadata as object) ?? {}), backdrop: local } } });
      }
    }
    await this.saveGallery(torrentId, gallery, [backdropUrl, posterUrl]);
    await this.saveTrailerPoster(torrentId);
    await this.setCover(torrentId, coverUrl, coverFallbacks);
  }

  /**
   * Vignette de la bande-annonce (YouTube ou Steam) enregistrée sur Seeduction : la galerie ne dépend plus d'un autre site et ses miniatures
   * sont prêtes comme celles des autres images. Trois essais au plus.
   */
  private async saveTrailerPoster(torrentId: string): Promise<void> {
    const read = async () => ((await this.prisma.torrent.findUnique({ where: { id: torrentId }, select: { metadata: true } }))?.metadata ?? null) as Record<string, any> | null;
    const trailer = (await read())?.trailer;
    if (!trailer || String(trailer.poster ?? '').startsWith('/api/covers/') || (Number(trailer.posterTries) || 0) >= 3) return;
    const remote: string | null = trailer.key ? `https://i.ytimg.com/vi/${encodeURIComponent(trailer.key)}/hqdefault.jpg` : (trailer.poster ?? null);
    if (!remote) return;
    const local = await this.saveCover(remote);
    const now = await read(); // la fiche a pu changer pendant le téléchargement
    if (!now?.trailer || now.trailer.key !== trailer.key || now.trailer.url !== trailer.url) return;
    const next = local ? { ...now.trailer, poster: local } : { ...now.trailer, posterTries: (Number(now.trailer.posterTries) || 0) + 1 };
    await this.prisma.torrent.update({ where: { id: torrentId }, data: { metadata: { ...now, trailer: next } as any } });
  }

  /** Les bandes-annonces dont la vignette n'est pas encore sur Seeduction (fiches d'avant, bandes-annonces trouvées plus tard) : vingt toutes les 10 minutes. */
  @Cron('*/10 * * * *')
  async backfillTrailerPosters() {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Torrent"
      WHERE jsonb_typeof(metadata->'trailer') = 'object'
        AND COALESCE(metadata->'trailer'->>'poster', '') NOT LIKE '/api/covers/%'
        AND (metadata->'trailer'->>'key' IS NOT NULL OR metadata->'trailer'->>'poster' IS NOT NULL)
        AND COALESCE((metadata->'trailer'->>'posterTries')::int, 0) < 3
      ORDER BY "createdAt" DESC LIMIT 20`;
    for (const r of rows) await this.saveTrailerPoster(r.id).catch((e) => this.logger.warn(`Vignette de bande-annonce : ${e?.message ?? e}`));
  }

  /**
   * Fiche TMDB qui correspond EXACTEMENT à un titre (et à l'année, à un an près) : son identifiant (pour la rattacher au torrent)
   * et ses genres (pour classer la release : film / série / animation / émission / documentaire). Renvoie null sans clé TMDB, sans
   * correspondance sûre ou en cas d'erreur : on ne rattache jamais une fiche au hasard (les cas douteux sont proposés à la vérification manuelle).
   * La comparaison ignore les accents, la casse, la ponctuation, les ligatures (« Cœur » = « Coeur »), « & » = « and » et l'article du début (« The », « Le »...).
   */
  async tmdbMatch(type: 'movie' | 'tv', title: string, year?: number): Promise<{ id: string; genreIds: number[]; title: string; year?: string; originalLanguage?: string } | null> {
    if (!this.tmdbKey || !title.trim()) return null;
    const wanted = titleKey(title);
    if (!wanted) return null;
    const dateOf = (r: any): string => String((type === 'movie' ? r.release_date : r.first_air_date) ?? '');
    // Film : l'année doit coïncider (à un an près). Série : l'année du nom est souvent celle de l'ÉPISODE (« Family.Guy.2026.S00E64 »), pas celle de la série :
    // sans résultat avec l'année, on accepte alors le même titre exact, quelle que soit l'année de la série.
    const yearOk = (r: any, relaxed: boolean) => relaxed || !year || !dateOf(r) || Math.abs(Number(dateOf(r).slice(0, 4)) - year) <= 1;
    const sameTitle = (r: any) => [r.title, r.name, r.original_title, r.original_name].filter(Boolean).some((t: string) => titleKey(t) === wanted);
    const yearParam = year ? `&${type === 'movie' ? 'year' : 'first_air_date_year'}=${year}` : '';
    const tries = [yearParam, ...(year ? [''] : [])]; // sans l'année en second recours : une année décalée d'un an (sortie de fin d'année) reste acceptée
    try {
      for (const extra of tries) {
        // Trois langues : un film québécois, français ou anglais est retrouvé sous n'importe lequel de ses titres.
        for (const [language, query] of [...(['fr-CA', 'fr-FR', 'en-US'] as const).map((l) => [l, title] as const), ...(/oe/i.test(title) ? [['fr-CA', title.replace(/oe/gi, 'œ')] as const] : [])]) {
          const res = await this.fetchJson(`${TMDB_API}/search/${type}?query=${encodeURIComponent(query)}&language=${language}${extra}&api_key=${this.tmdbKey}`, 'TMDB');
          const hit = (res.results ?? []).find((r: any) => sameTitle(r) && yearOk(r, type === 'tv' && !!year && extra === ''));
          if (hit) return { id: String(hit.id), genreIds: Array.isArray(hit.genre_ids) ? hit.genre_ids : [], title: String(hit.title ?? hit.name ?? title), year: dateOf(hit).slice(0, 4) || undefined, originalLanguage: hit.original_language ? String(hit.original_language) : undefined };
        }
      }
      // Second passage, toujours prudent : même titre au pluriel / singulier près, ou titre identique une fois le sous-titre retiré
      // (« Zombie Cars - Sauvé de la scrap » = « Zombie Car »). Jamais une simple ressemblance : la clé tolérante doit être strictement égale.
      const accepted = new Set([looseKey(title), looseKey(withoutSubtitle(title))].filter((k) => k.length >= 5));
      if (!accepted.size) return null;
      const queries = searchVariants(title, year ? String(year) : undefined).filter((v) => !v.y).slice(0, 5);
      for (const v of queries) {
        for (const hit of await this.tmdbPool(type, v.q)) {
          if (!hit.titles.some((t) => accepted.has(looseKey(t))) || !yearOk(hit.r, type === 'tv' && !!year)) continue;
          return { id: hit.id, genreIds: Array.isArray(hit.r.genre_ids) ? hit.r.genre_ids : [], title: String(hit.r.title ?? hit.r.name ?? title), year: dateOf(hit.r).slice(0, 4) || undefined, originalLanguage: hit.r.original_language ? String(hit.r.original_language) : undefined };
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Correspondance automatique d'une release avec une fiche, en plusieurs sources : TMDB d'abord, puis IMDb (rattaché à TMDB par son identifiant), TVmaze (séries) et
   * Jikan / MyAnimeList (animés). Chaque source exige le même titre et une année compatible ; une source en panne est simplement sautée.
   */
  async autoMatch(type: 'movie' | 'tv', title: string, year?: number): Promise<AutoMatch | null> {
    const primary = await this.tmdbMatch(type, title, year);
    if (primary) return { ...primary, via: 'tmdb' };
    const wanted = looseKey(title);
    if (wanted.length < 3) return null;
    const UA = { 'User-Agent': 'Seeduction/1.0 (fiches de torrents)', Accept: 'application/json' };
    const attempt = async <T,>(fn: () => Promise<T | null>): Promise<T | null> => { try { return await fn(); } catch { return null; } };
    const q = encodeURIComponent(title.trim());

    // 1) IMDb : l'identifiant « tt… » donne la fiche TMDB exacte. Sans fiche TMDB, on garde la trouvaille pour le tout dernier recours (sa fiche est minimale).
    let imdbHit: ImdbHit | null = null;
    const imdb = await attempt(async () => {
      const url = imdbSuggestUrl(title);
      imdbHit = url ? pickImdbHit(await this.fetchJson(url, 'IMDb', UA), type, wanted, year) : null;
      return imdbHit && this.tmdbKey ? this.tmdbByImdb(type, (imdbHit as ImdbHit).id) : null;
    });
    if (imdb) return { ...imdb, via: 'imdb' };

    // 2) TVmaze (séries) : rattachée à TMDB par son identifiant IMDb quand il existe, sinon la fiche TVmaze elle-même.
    if (type === 'tv') {
      const tvm = await attempt(async () => {
        const show = pickTvmaze(await this.fetchJson(`https://api.tvmaze.com/search/shows?q=${q}`, 'TVmaze', UA), wanted, year);
        if (!show) return null;
        const viaTmdb = this.tmdbKey && show.externals?.imdb ? await this.tmdbByImdb('tv', String(show.externals.imdb)).catch(() => null) : null;
        if (viaTmdb) return viaTmdb;
        return { id: `tvm:${show.id}`, genreIds: tvmazeGenreIds(show.genres), title: String(show.name), year: /^\d{4}/.test(String(show.premiered ?? '')) ? String(show.premiered).slice(0, 4) : undefined, originalLanguage: /japanese/i.test(String(show.language ?? '')) ? 'ja' : undefined } as Omit<AutoMatch, 'via'>;
      });
      if (tvm) return { ...tvm, via: tvm.id.startsWith('tvm:') ? 'tvmaze' : 'imdb' };
    }

    // 3) Jikan / MyAnimeList : les animés que TMDB ne connaît pas.
    const mal = await attempt(async () => {
      const a = pickJikan(await this.fetchJson(`https://api.jikan.moe/v4/anime?q=${q}&limit=10&sfw=false`, 'Jikan', UA), type, wanted, year);
      if (!a) return null;
      const y = /^\d{4}/.test(String(a.aired?.from ?? '')) ? String(a.aired.from).slice(0, 4) : undefined;
      return { id: `mal:${a.mal_id}`, genreIds: [16], title: String(a.title_english || a.title), year: y, originalLanguage: 'ja' } as Omit<AutoMatch, 'via'>;
    });
    if (mal) return { ...mal, via: 'jikan' };

    // 4) Dernier recours : la fiche IMDb elle-même (titre, affiche, vedettes) pour les séries et films que ni TMDB ni les autres sources ne connaissent.
    const hit = imdbHit as ImdbHit | null;
    return hit ? { id: `imdb:${hit.id}`, genreIds: [], title: hit.title, year: hit.year ? String(hit.year) : undefined, via: 'imdb' } : null;
  }

  /** La fiche TMDB qui porte cet identifiant IMDb (film ou série), ou null. */
  private async tmdbByImdb(type: 'movie' | 'tv', imdbId: string): Promise<Omit<AutoMatch, 'via'> | null> {
    const res = await this.fetchJson(`${TMDB_API}/find/${encodeURIComponent(imdbId)}?external_source=imdb_id&api_key=${this.tmdbKey}`, 'TMDB');
    const hit = (type === 'tv' ? res.tv_results : res.movie_results)?.[0];
    if (!hit?.id) return null;
    const date = String((type === 'tv' ? hit.first_air_date : hit.release_date) ?? '');
    return { id: String(hit.id), genreIds: Array.isArray(hit.genre_ids) ? hit.genre_ids : [], title: String(hit.title ?? hit.name ?? ''), year: /^\d{4}/.test(date) ? date.slice(0, 4) : undefined, originalLanguage: hit.original_language ? String(hit.original_language) : undefined };
  }

  /** Certains animés (surtout les adultes) n'ont aucun genre « Animation » sur TMDB mais portent le mot-clé « anime » : à vérifier pour une œuvre japonaise sans genre d'animation. */
  /** Les fiches TMDB (films ou séries) marquées d'au moins un de ces mots-clés, les plus populaires d'abord. Rien d'un membre n'est envoyé. */
  async tmdbByKeywords(type: 'movie' | 'tv', keywords: string[], pages = 10): Promise<string[]> {
    if (!this.tmdbKey || !keywords.length) return [];
    const wanted: number[] = [];
    for (const word of keywords) {
      const res = await this.fetchJson(`${TMDB_API}/search/keyword?query=${encodeURIComponent(word)}&api_key=${this.tmdbKey}`, 'TMDB');
      const hit = (res.results ?? []).find((k: { name?: string }) => String(k.name).toLowerCase() === word);
      if (hit) wanted.push(hit.id);
    }
    if (!wanted.length) return [];
    const out: string[] = [];
    for (let page = 1; page <= pages; page++) {
      const res = await this.fetchJson(`${TMDB_API}/discover/${type}?with_keywords=${wanted.join('|')}&sort_by=popularity.desc&include_adult=false&page=${page}&api_key=${this.tmdbKey}`, 'TMDB');
      out.push(...(res.results ?? []).map((r: { id: number }) => String(r.id)));
      if (page >= (res.total_pages ?? 1)) break;
    }
    return out;
  }

  async tmdbIsAnime(type: 'movie' | 'tv', id: string): Promise<boolean> {
    if (!this.tmdbKey || !/^\d+$/.test(id)) return false;
    try {
      const res = await this.fetchJson(`${TMDB_API}/${type}/${id}/keywords?api_key=${this.tmdbKey}`, 'TMDB');
      const list: { id?: number; name?: string }[] = res.results ?? res.keywords ?? [];
      return list.some((k) => k.id === 210024 || /^(anime|hentai)$/i.test(String(k.name ?? '')));
    } catch { return false; }
  }

  private async fetchJson(url: string, sourceName: string, headers?: Record<string, string>, body?: unknown): Promise<any> {
    let res: Response;
    try {
      res = await fetch(url, body !== undefined ? { method: 'POST', headers: { ...(headers ?? {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : headers ? { headers } : undefined);
    } catch {
      throw new ServiceUnavailableException(`Impossible de joindre ${sourceName}.`);
    }
    if (!res.ok) throw new ServiceUnavailableException(`Erreur ${sourceName} (${res.status}).`);
    return res.json();
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { AdultService } from '../adult/adult.service';
import { PrismaService } from '../common/prisma.service';
import { loadPerms } from '../common/utils/family-perms';
import { Memo, tally } from '../common/utils/filter-counts';
import { VodService, type VodViewer } from '../vod/vod.service';
import { MUSIC_CATEGORY_IDS, audioFiles, formatOf, parseAlbumName, plainText, tracksOf } from './music-files';

const PAGE = 60;
const KIDS_REFUSAL = 'La musique n’est pas offerte sur ce profil.';

export interface MusicFilters { q?: string; category?: string; genre?: string; sort?: string; page?: string }

export interface AlbumCard {
  id: string; title: string; artist: string | null; year: number | null; cover: string | null;
  tracks: number; format: string; size: number; seeders: number; category: string; genres: string[];
}

interface Indexed extends AlbumCard { added: number; popularity: number; search: string }

interface MusicIndex { categories: { id: string; name: string }[]; albums: Indexed[] }

export interface MusicFacets { count: number; categories: { id: string; name: string; count: number }[]; allCategories: number; genres: Record<string, number>; allGenres: number }

const ALBUM_SELECT = {
  id: true, name: true, categoryId: true, fileList: true, coverImage: true, year: true, genres: true, attrs: true, seeders: true,
  completedCount: true, streamCompletedCount: true, createdAt: true,
  entities: { where: { role: 'ARTIST' }, orderBy: { position: 'asc' as const }, take: 3, select: { entity: { select: { name: true } } } },
} as const;

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

/** La fiche d'un album à partir d'un torrent ; null s'il ne contient aucun fichier audio (archive, vidéo…). */
function albumOf(t: any, rootOf: Map<string, string>): Indexed | null {
  const files = audioFiles(t.fileList);
  if (!files.length) return null;
  const parsed = parseAlbumName(t.name);
  const known = (t.entities ?? []).map((e: any) => e.entity.name).filter(Boolean).slice(0, 2).join(', ');
  const artist = known || parsed.artist;
  const fromSheet = (t.attrs as any)?.genreMusique;
  const genres: string[] = Array.isArray(fromSheet) && fromSheet.length ? fromSheet.map(String) : (t.genres ?? []);
  const titles = files.map((f) => f.path.split(/[\\/]/).pop()!.replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ')).join(' ').slice(0, 3000);
  return {
    id: t.id, title: parsed.album, artist: artist || null, year: t.year ?? parsed.year, cover: t.coverImage ?? null, tracks: files.length,
    format: formatOf(files), size: files.reduce((sum, f) => sum + f.size, 0), seeders: t.seeders, category: rootOf.get(t.categoryId) ?? t.categoryId, genres,
    added: new Date(t.createdAt).getTime(), popularity: (t.completedCount ?? 0) + (t.streamCompletedCount ?? 0) + t.seeders,
    search: plainText(`${artist ?? ''} ${parsed.album} ${t.name.replace(/[._]+/g, ' ')} ${titles}`),
  };
}

const card = ({ added: _a, popularity: _p, search: _s, ...rest }: Indexed): AlbumCard => rest;

@Injectable()
export class MusicService {
  /** Le catalogue musical est lu d'un coup puis gardé quelques minutes : le disque du NAS n'est pas sollicité à chaque frappe de la recherche. */
  private readonly memo = new Memo<MusicIndex>();

  constructor(private prisma: PrismaService, private vod: VodService, private adult: AdultService) {}

  /** Mêmes droits que le reste de Seeduction TV ; pas sur un profil « enfant seulement » (404 : l'application reste connectée). */
  private async gate(viewer: VodViewer): Promise<void> {
    await this.vod.assertAccess(viewer.accountId);
    if (viewer.userId !== viewer.accountId && (await loadPerms(this.prisma, viewer.userId)).kids) throw new NotFoundException(KIDS_REFUSAL);
  }

  /** Les catégories musicales et leurs sous-catégories (jamais une catégorie pour adultes), chacune rattachée à sa catégorie de départ. */
  private async categories(): Promise<{ roots: { id: string; name: string }[]; rootOf: Map<string, string> }> {
    const hidden = new Set(await this.adult.adultCategoryIds());
    const rows = await this.prisma.category.findMany({ select: { id: true, name: true, parentId: true } });
    const parentOf = new Map(rows.map((r) => [r.id, r.parentId]));
    const rootOf = new Map<string, string>();
    for (const row of rows) {
      if (hidden.has(row.id)) continue;
      for (let at: string | null | undefined = row.id, depth = 0; at && depth < 6; at = parentOf.get(at), depth++) {
        if (MUSIC_CATEGORY_IDS.includes(at)) { rootOf.set(row.id, at); break; }
      }
    }
    const names = new Map(rows.map((r) => [r.id, r.name]));
    return { roots: MUSIC_CATEGORY_IDS.filter((id) => rootOf.has(id)).map((id) => ({ id, name: names.get(id)! })), rootOf };
  }

  private index(): Promise<MusicIndex> {
    return this.memo.get('all', async () => {
      const { roots, rootOf } = await this.categories();
      const rows = rootOf.size
        ? await this.prisma.torrent.findMany({ where: { status: 'APPROVED', seeders: { gt: 0 }, categoryId: { in: [...rootOf.keys()] } }, select: ALBUM_SELECT })
        : [];
      return { categories: roots, albums: rows.map((t) => albumOf(t, rootOf)).filter((a): a is Indexed => !!a) };
    });
  }

  async list(viewer: VodViewer, filters: MusicFilters) {
    await this.gate(viewer);
    const { categories, albums } = await this.index();
    const words = plainText(String(filters.q ?? '')).split(/\s+/).filter(Boolean).slice(0, 6);
    const category = categories.some((c) => c.id === filters.category) ? filters.category! : null;
    const genre = String(filters.genre ?? '') || null;
    const page = Math.max(1, Math.min(2000, Math.floor(Number(filters.page) || 1)));

    const found = words.length ? albums.filter((a) => words.every((w) => a.search.includes(w))) : albums;
    const inCategory = (a: Indexed) => !category || a.category === category;
    const inGenre = (a: Indexed) => !genre || a.genres.includes(genre);
    const rows = found.filter((a) => inCategory(a) && inGenre(a));

    const order: Record<string, (a: Indexed, b: Indexed) => number> = {
      recent: (a, b) => b.added - a.added,
      popular: (a, b) => b.popularity - a.popularity || b.added - a.added,
      az: (a, b) => collator.compare(a.artist ?? a.title, b.artist ?? b.title) || collator.compare(a.title, b.title),
    };
    rows.sort(order[String(filters.sort)] ?? order.recent);

    return {
      items: rows.slice((page - 1) * PAGE, page * PAGE).map(card),
      hasMore: rows.length > page * PAGE,
      ...(page === 1 ? { facets: this.facets(categories, found, inCategory, inGenre) } : {}),
    };
  }

  /** Combien d'albums par catégorie et par genre ; chaque compteur ignore son propre filtre. */
  private facets(categories: MusicIndex['categories'], found: Indexed[], inCategory: (a: Indexed) => boolean, inGenre: (a: Indexed) => boolean): MusicFacets {
    const forCategories = found.filter(inGenre);
    const forGenres = found.filter(inCategory);
    const perCategory = tally(forCategories.map((a) => a.category));
    return {
      count: forCategories.filter(inCategory).length,
      categories: categories.map((c) => ({ ...c, count: perCategory[c.id] ?? 0 })), allCategories: forCategories.length,
      genres: tally(forGenres.map((a) => a.genres)), allGenres: forGenres.length,
    };
  }

  /** La page d'un album : sa fiche et ses pistes dans l'ordre d'écoute. La lecture elle-même passe par /vod/play, comme les vidéos. */
  async album(viewer: VodViewer, id: string) {
    await this.gate(viewer);
    const { rootOf } = await this.categories();
    const t = await this.prisma.torrent.findUnique({ where: { id }, select: { ...ALBUM_SELECT, status: true } });
    const album = t && t.status === 'APPROVED' && rootOf.has(t.categoryId) ? albumOf(t, rootOf) : null;
    if (!album) throw new NotFoundException('Album introuvable.');
    return { ...card(album), list: tracksOf(t!.fileList) };
  }
}

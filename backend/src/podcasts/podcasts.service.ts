import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Memo, tally } from '../common/utils/filter-counts';
import { loadPerms } from '../common/utils/family-perms';
import { plain, safeUrl } from '../radio/radio-clean';
import { VodService, type VodViewer } from '../vod/vod.service';
import { CHART_COUNTRIES, CHART_GENRES, appleList, listOf } from './podcast-charts';
import { popularPodcasts } from './popularity';
import { PODCAST_CATEGORIES, parseFeed, plainText, podcastId, quebecOf, showOf, showSearch } from './podcast-clean';
import { PodcastIndexService } from './podcast-index.service';
import { MAX_EPISODES, PodcastSyncService } from './podcast-sync.service';

const PAGE = 48;
const EPISODE_PAGE = 50;
const STALE_MS = 6 * 3600_000;
const KIDS_REFUSAL = 'Les balados ne sont pas offerts sur ce profil.';
export const CARD = { id: true, title: true, author: true, image: true, language: true, categories: true, video: true, explicit: true, quebec: true, episodeCount: true, lastEpisodeAt: true, offline: true } as const;
const ORDER = [{ lastEpisodeAt: { sort: 'desc' as const, nulls: 'last' as const } }, { title: 'asc' as const }, { id: 'asc' as const }];
// Les membres ne voient pas les balados lus sans aucun épisode (lien en panne, ou hébergeur inconnu pas encore approuvé).
export const SHOWN = { hidden: false, offline: false, OR: [{ checkedAt: null }, { episodeCount: { gt: 0 } }] };
const EMPTY = { checkedAt: { not: null }, episodeCount: 0 };

export interface PodcastFilters { view?: string; q?: string; category?: string; kind?: string; state?: string; page?: string; country?: string; genre?: string }

export function podcastWhere(f: PodcastFilters): any {
  const where: any = {};
  if (f.view === 'qc') where.quebec = true;
  if (f.category && PODCAST_CATEGORIES.includes(f.category)) where.categories = { has: f.category };
  if (f.kind === 'audio') where.video = false;
  if (f.kind === 'video') where.video = true;
  const words = plain(String(f.q ?? '')).split(/\s+/).filter(Boolean).slice(0, 6);
  if (words.length) where.AND = words.map((w) => ({ search: { contains: w.slice(0, 40) } }));
  return where;
}

export interface PodcastFacets { count: number; categories: Record<string, number>; allCategories: number; audio: number; video: number }

const pageOf = (p: unknown): number => Math.max(1, Math.min(2000, Math.floor(Number(p) || 1)));
const clamp = (v: unknown, max: number): number => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

@Injectable()
export class PodcastsService {
  private readonly facetMemo = new Memo<PodcastFacets>();

  constructor(private prisma: PrismaService, private vod: VodService, private sync: PodcastSyncService, private index: PodcastIndexService) {}

  // ------------------------------------------------------------------ Seeduction TV

  /** Mêmes droits que le reste de Seeduction TV ; pas sur un profil « enfant seulement » (404 : l'application reste connectée). */
  private async gate(viewer: VodViewer): Promise<void> {
    await this.vod.assertAccess(viewer.accountId);
    if (viewer.userId !== viewer.accountId && (await loadPerms(this.prisma, viewer.userId)).kids) throw new NotFoundException(KIDS_REFUSAL);
  }

  private async favoriteIds(userId: string): Promise<string[]> {
    return (await this.prisma.podcastFavorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 500 })).map((f) => f.podcastId);
  }

  private async favoriteEpisodeIds(userId: string): Promise<string[]> {
    return (await this.prisma.podcastEpisodeFavorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 500 })).map((f) => f.episodeId);
  }

  async home(viewer: VodViewer) {
    await this.gate(viewer);
    const [total, quebec, favorites, ranked, search, favoriteEpisodes] = await Promise.all([
      this.prisma.podcast.count({ where: SHOWN }),
      this.prisma.podcast.count({ where: { ...SHOWN, quebec: true } }),
      this.favoriteIds(viewer.userId),
      this.prisma.podcastChart.count(),
      this.index.configured(),
      this.favoriteEpisodeIds(viewer.userId),
    ]);
    // Les palmarès n'apparaissent qu'une fois lus ; les « tendances » viennent de Podcast Index, qui demande une clé.
    const charts = ranked ? { countries: CHART_COUNTRIES.filter((c) => search || c.code !== 'tendances'), genres: CHART_GENRES.map(({ id, name }) => ({ id, name })) } : null;
    const resume = await this.prisma.podcastProgress.count({ where: { userId: viewer.userId, done: false, position: { gt: 10 } } });
    return { total, quebec, resume: Math.min(resume, 40), favorites, favoriteEpisodes, categories: PODCAST_CATEGORIES, search, charts };
  }

  async list(viewer: VodViewer, filters: PodcastFilters) {
    await this.gate(viewer);
    const page = pageOf(filters.page);
    if (filters.view === 'chart') return this.chart(filters, page);
    let where: any;
    if (filters.view === 'favorites') {
      where = { ...podcastWhere(filters), hidden: false, id: { in: await this.favoriteIds(viewer.userId) } };
    } else where = { ...podcastWhere(filters), ...SHOWN };
    const rows = await this.prisma.podcast.findMany({ where, orderBy: ORDER, skip: (page - 1) * PAGE, take: PAGE + 1, select: CARD });
    return { items: rows.slice(0, PAGE), hasMore: rows.length > PAGE, ...(page === 1 ? { facets: await this.facets(where) } : {}) };
  }

  /** Combien de balados par catégorie, en audio et en vidéo, avec les filtres en cours ; chaque compteur ignore son propre filtre. */
  private facets(where: any): Promise<PodcastFacets> {
    return this.facetMemo.get(JSON.stringify(where), async () => {
      const { categories, video, ...base } = where;
      const rows = await this.prisma.podcast.findMany({ where: base, select: { categories: true, video: true } });
      const inCategory = (r: { categories: string[] }) => !categories?.has || r.categories.includes(categories.has);
      const inKind = (r: { video: boolean }) => video === undefined || r.video === video;
      const forCategories = rows.filter(inKind);
      const forKinds = rows.filter(inCategory);
      return {
        count: forKinds.filter(inKind).length,
        categories: tally(forCategories.map((r) => r.categories)), allCategories: forCategories.length,
        audio: forKinds.filter((r) => !r.video).length, video: forKinds.filter((r) => r.video).length,
      };
    });
  }

  /** Un palmarès, dans l'ordre du classement. */
  private async chart(filters: PodcastFilters, page: number) {
    const country = CHART_COUNTRIES.find((c) => c.code === filters.country)?.code ?? 'qc';
    const genre = CHART_GENRES.find((g) => String(g.id) === String(filters.genre)) ?? CHART_GENRES[0];
    const ids = country === 'qc' ? await this.quebecChart(genre) : (await this.prisma.podcastChart.findMany({ where: { list: listOf(country, genre.id) }, orderBy: { rank: 'asc' }, select: { podcastId: true } })).map((r) => r.podcastId);
    const wanted = ids.slice((page - 1) * PAGE, page * PAGE);
    const found = new Map((await this.prisma.podcast.findMany({ where: { id: { in: wanted }, ...SHOWN }, select: CARD })).map((p) => [p.id, p]));
    return { items: wanted.map((id) => found.get(id)).filter((p): p is NonNullable<typeof p> => !!p), hasMore: ids.length > page * PAGE };
  }

  /** « Québec » : les balados d'ici classés au palmarès canadien, puis les plus écoutés des membres, puis les plus récents. */
  async quebecChart(genre: (typeof CHART_GENRES)[number], limit = 200): Promise<string[]> {
    const ranked = (await this.prisma.podcastChart.findMany({ where: { list: appleList('ca', genre.id) }, orderBy: { rank: 'asc' }, select: { podcastId: true } })).map((r) => r.podcastId);
    const local = new Set((await this.prisma.podcast.findMany({ where: { id: { in: ranked }, quebec: true, ...SHOWN }, select: { id: true } })).map((p) => p.id));
    const rows = await this.prisma.podcast.findMany({ where: { quebec: true, ...(genre.category ? { categories: { has: genre.category } } : {}), ...SHOWN }, orderBy: ORDER, take: 1000, select: { id: true } });
    const homes = new Map((await popularPodcasts(this.prisma)).map((p) => [p.id, p.homes]));
    const others = rows.map((r) => r.id).filter((id) => !local.has(id)).sort((a, b) => (homes.get(b) ?? 0) - (homes.get(a) ?? 0));
    return [...ranked.filter((id) => local.has(id)), ...others].slice(0, limit);
  }

  /** « Reprendre » : les épisodes commencés et pas terminés. */
  async inProgress(viewer: VodViewer) {
    await this.gate(viewer);
    const rows = await this.prisma.podcastProgress.findMany({ where: { userId: viewer.userId, done: false, position: { gt: 10 } }, orderBy: { updatedAt: 'desc' }, take: 40 });
    if (!rows.length) return { items: [] };
    const [episodes, shows] = await Promise.all([
      this.prisma.podcastEpisode.findMany({ where: { id: { in: rows.map((r) => r.episodeId) } } }),
      this.prisma.podcast.findMany({ where: { id: { in: rows.map((r) => r.podcastId) }, hidden: false }, select: CARD }),
    ]);
    const byId = new Map(episodes.map((e) => [e.id, e]));
    const show = new Map(shows.map((s) => [s.id, s]));
    return {
      items: rows.flatMap((r) => {
        const e = byId.get(r.episodeId), s = show.get(r.podcastId);
        return e && s ? [{ ...e, position: r.position, done: false, show: { id: s.id, title: s.title, image: s.image } }] : [];
      }),
    };
  }

  /** « ★ Épisodes » : ceux que le profil garde, le dernier ajouté d'abord. */
  async favoriteEpisodes(viewer: VodViewer) {
    await this.gate(viewer);
    const ids = await this.favoriteEpisodeIds(viewer.userId);
    if (!ids.length) return { items: [] };
    const episodes = await this.prisma.podcastEpisode.findMany({ where: { id: { in: ids } } });
    const [shows, progress] = await Promise.all([
      this.prisma.podcast.findMany({ where: { id: { in: [...new Set(episodes.map((e) => e.podcastId))] }, hidden: false }, select: CARD }),
      this.prisma.podcastProgress.findMany({ where: { userId: viewer.userId, episodeId: { in: ids } } }),
    ]);
    const byId = new Map(episodes.map((e) => [e.id, e]));
    const show = new Map(shows.map((s) => [s.id, s]));
    const heard = new Map(progress.map((r) => [r.episodeId, r]));
    return {
      items: ids.flatMap((id) => {
        const e = byId.get(id), s = e ? show.get(e.podcastId) : undefined;
        return e && s ? [{ ...e, position: heard.get(id)?.position ?? 0, done: heard.get(id)?.done ?? false, show: { id: s.id, title: s.title, image: s.image } }] : [];
      }),
    };
  }

  async favoriteEpisode(viewer: VodViewer, episode: string, on: boolean) {
    await this.gate(viewer);
    const key = { userId: viewer.userId, episodeId: episode };
    if (!on) await this.prisma.podcastEpisodeFavorite.deleteMany({ where: key });
    else {
      const e = await this.prisma.podcastEpisode.findUnique({ where: { id: episode }, select: { podcastId: true } });
      if (!e) throw new NotFoundException('Épisode introuvable.');
      await this.prisma.podcastEpisodeFavorite.upsert({ where: { userId_episodeId: key }, create: { ...key, podcastId: e.podcastId }, update: {} });
    }
    return { favorite: on };
  }

  /**
   * L'épisode à enchaîner : le suivant plus récent pas encore écouté ; une fois à jour, on redescend vers les plus vieux. `older` inverse
   * le sens (pour remonter une série à partir de la fin).
   */
  async next(viewer: VodViewer, id: string, older: boolean) {
    await this.gate(viewer);
    const current = await this.prisma.podcastEpisode.findUnique({ where: { id } });
    const show = current ? await this.prisma.podcast.findUnique({ where: { id: current.podcastId }, select: { id: true, title: true, image: true, hidden: true } }) : null;
    if (!current || !show || show.hidden) return { episode: null };
    const rows = await this.prisma.podcastEpisode.findMany({ where: { podcastId: show.id, video: current.video }, orderBy: { publishedAt: 'asc' } });
    const progress = new Map((await this.prisma.podcastProgress.findMany({ where: { userId: viewer.userId, podcastId: show.id } })).map((r) => [r.episodeId, r]));
    const at = rows.findIndex((r) => r.id === id);
    const newer = rows.slice(at + 1), past = rows.slice(0, at).reverse();
    const pick = (older ? [...past, ...newer] : [...newer, ...past]).find((e) => !progress.get(e.id)?.done);
    return { episode: pick ? { ...pick, position: progress.get(pick.id)?.position ?? 0, done: false, show: { id: show.id, title: show.title, image: show.image } } : null };
  }

  /** La recherche dans tous les balados du monde : rien n'est enregistré tant qu'on n'en ouvre pas un. */
  async find(q: unknown) {
    const text = String(q ?? '').trim().slice(0, 80);
    if (text.length < 2) return { items: [] };
    let feeds: any[];
    try { feeds = (await this.index.get('/search/byterm', { q: text, max: 60 })).feeds ?? []; }
    catch (e: any) { throw new BadRequestException(e.message); }
    return {
      items: feeds.flatMap((raw) => {
        const s = showOf(raw);
        return s ? [{ piId: s.piId, title: s.title, author: s.author, image: s.image, language: s.language, categories: s.categories, explicit: s.explicit, episodeCount: Number(raw.episodeCount) || 0 }] : [];
      }),
    };
  }

  async findAsMember(viewer: VodViewer, q: unknown) {
    await this.gate(viewer);
    return this.find(q);
  }

  /** Un balado trouvé par la recherche mondiale entre au répertoire quand on l'ouvre. Seul son numéro Podcast Index est accepté : jamais une adresse. */
  async openByNumber(piId: unknown): Promise<{ id: string }> {
    const n = Number(piId);
    if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('Balado inconnu.');
    const known = await this.prisma.podcast.findFirst({ where: { piId: n }, select: { id: true } });
    if (known) return { id: known.id };
    let feed: any;
    try { feed = (await this.index.get('/podcasts/byfeedid', { id: n })).feed; }
    catch (e: any) { throw new BadRequestException(e.message); }
    const show = showOf(feed);
    if (!show) throw new NotFoundException('Ce balado n’est plus disponible.');
    return { id: (await this.sync.store(show)).id };
  }

  async openAsMember(viewer: VodViewer, piId: unknown) {
    await this.gate(viewer);
    return this.openByNumber(piId);
  }

  async show(viewer: VodViewer, id: string, pageParam?: string) {
    await this.gate(viewer);
    const page = pageOf(pageParam);
    let p = await this.prisma.podcast.findUnique({ where: { id } });
    if (!p || p.hidden) throw new NotFoundException('Balado introuvable.');
    // Jamais lu, ou pas depuis un moment : on rafraîchit avant de répondre (sans faire attendre trop longtemps).
    if (page === 1 && (!p.checkedAt || Date.now() - p.checkedAt.getTime() > STALE_MS)) {
      const work = this.sync.refresh(id, { added: 0, episodes: 0, offline: 0, checked: 0 }).catch(() => undefined);
      await Promise.race([work, new Promise((r) => setTimeout(r, p!.checkedAt ? 4000 : 25_000))]);
      p = (await this.prisma.podcast.findUnique({ where: { id } }))!;
    }
    const rows = await this.prisma.podcastEpisode.findMany({ where: { podcastId: id }, orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * EPISODE_PAGE, take: EPISODE_PAGE + 1 });
    const progress = new Map((await this.prisma.podcastProgress.findMany({ where: { userId: viewer.userId, podcastId: id } })).map((r) => [r.episodeId, r]));
    const favorite = !!(await this.prisma.podcastFavorite.findUnique({ where: { userId_podcastId: { userId: viewer.userId, podcastId: id } } }));
    return {
      show: { id: p.id, title: p.title, author: p.author, description: p.description, image: p.image, language: p.language, categories: p.categories, video: p.video, explicit: p.explicit, episodeCount: p.episodeCount, offline: p.offline },
      favorite,
      episodes: rows.slice(0, EPISODE_PAGE).map((e) => ({ ...e, position: progress.get(e.id)?.position ?? 0, done: progress.get(e.id)?.done ?? false })),
      hasMore: rows.length > EPISODE_PAGE,
    };
  }

  async favorite(viewer: VodViewer, podcast: string, on: boolean) {
    await this.gate(viewer);
    const key = { userId: viewer.userId, podcastId: podcast };
    if (!on) await this.prisma.podcastFavorite.deleteMany({ where: key });
    else {
      if (!(await this.prisma.podcast.findUnique({ where: { id: podcast }, select: { id: true } }))) throw new NotFoundException('Balado introuvable.');
      await this.prisma.podcastFavorite.upsert({ where: { userId_podcastId: key }, create: key, update: {} });
    }
    return { favorite: on };
  }

  async progress(viewer: VodViewer, episode: string, body: { position?: unknown; duration?: unknown; done?: unknown }) {
    await this.gate(viewer);
    const e = await this.prisma.podcastEpisode.findUnique({ where: { id: episode }, select: { podcastId: true } });
    if (!e) throw new NotFoundException('Épisode introuvable.');
    const data = { position: clamp(body?.position, 7 * 86400), duration: clamp(body?.duration, 7 * 86400) || null, done: body?.done === true };
    await this.prisma.podcastProgress.upsert({
      where: { userId_episodeId: { userId: viewer.userId, episodeId: episode } },
      create: { userId: viewer.userId, episodeId: episode, podcastId: e.podcastId, ...data },
      update: data,
    });
    return { ok: true };
  }

  // ------------------------------------------------------------------ Admin > Balados

  async status() {
    const [configured, total, quebec, hidden, offline, manual, guesses, waiting, episodes, last] = await Promise.all([
      this.index.configured(),
      this.prisma.podcast.count(),
      this.prisma.podcast.count({ where: { quebec: true } }),
      this.prisma.podcast.count({ where: { hidden: true } }),
      this.prisma.podcast.count({ where: { offline: true } }),
      this.prisma.podcast.count({ where: { manual: true } }),
      this.prisma.podcast.count({ where: { quebecWhy: 'indice' } }),
      this.prisma.podcast.count({ where: EMPTY }),
      this.prisma.podcastEpisode.count(),
      this.sync.last(),
    ]);
    return { configured, running: this.sync.running, list: await this.sync.listState(), last, total, quebec, hidden, offline, manual, guesses, waiting, episodes, categories: PODCAST_CATEGORIES };
  }

  async adminList(filters: PodcastFilters) {
    const where = podcastWhere(filters);
    if (filters.state === 'hidden') where.hidden = true;
    else if (filters.state === 'offline') where.offline = true;
    else if (filters.state === 'manual') where.manual = true;
    else if (filters.state === 'guess') where.quebecWhy = 'indice';
    else if (filters.state === 'other') where.quebec = false;
    else if (filters.state === 'empty') Object.assign(where, EMPTY);
    const page = pageOf(filters.page);
    const [items, count] = await Promise.all([
      this.prisma.podcast.findMany({ where, orderBy: ORDER, skip: (page - 1) * PAGE, take: PAGE }),
      this.prisma.podcast.count({ where }),
    ]);
    return { items: items.map(({ search, etag, lastModified, ...p }) => p), count, pageSize: PAGE };
  }

  private async row(id: string) {
    const p = await this.prisma.podcast.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Balado introuvable.');
    return p;
  }

  /** Une correction : les champs de la fiche changés sont retenus, les prochaines mises à jour ne les écraseront plus. */
  async edit(id: string, body: Record<string, unknown>) {
    const p: any = await this.row(id);
    const changes: Record<string, any> = {};
    const has = (k: string) => body[k] !== undefined;
    const text = (k: string, max: number) => plainText(body[k], max).replace(/\s+/g, ' ').trim() || null;
    const link = (k: string, httpsOnly: boolean, max: number, message: string) => {
      if (!String(body[k] ?? '').trim()) return null;
      const url = safeUrl(body[k], httpsOnly, max);
      if (!url) throw new BadRequestException(message);
      return url;
    };
    if (has('title')) { changes.title = text('title', 200); if (!changes.title) throw new BadRequestException('Le titre est obligatoire.'); }
    if (has('author')) changes.author = text('author', 150);
    if (has('description')) changes.description = plainText(body.description, 2000) || null;
    if (has('image')) changes.image = link('image', true, 600, 'La pochette doit être une adresse publique en https.');
    if (has('link')) changes.link = link('link', false, 400, 'Adresse du site invalide.');
    if (has('feedUrl')) { changes.feedUrl = safeUrl(body.feedUrl); if (!changes.feedUrl) throw new BadRequestException('Adresse du flux invalide.'); }
    if (has('language')) changes.language = text('language', 12)?.toLowerCase() ?? null;
    if (has('categories')) changes.categories = (Array.isArray(body.categories) ? body.categories : []).map(String).filter((c) => PODCAST_CATEGORIES.includes(c)).slice(0, 4);
    if (has('quebec')) changes.quebec = !!body.quebec;
    if (has('hidden')) changes.hidden = !!body.hidden;
    if (has('trusted')) changes.trusted = !!body.trusted;
    for (const [k, v] of Object.entries(changes)) if (JSON.stringify(p[k] ?? null) === JSON.stringify(v ?? null)) delete changes[k];
    // Confirmer une supposition compte comme une décision, même sans changement.
    const confirmed = has('quebec') && !p.locked.includes('quebec') && p.quebecWhy === 'indice';
    if (!Object.keys(changes).length && !confirmed) return { ok: true, locked: p.locked };
    const locked = [...new Set([...p.locked, ...Object.keys(changes).filter((k) => !['hidden', 'trusted'].includes(k)), ...(confirmed ? ['quebec'] : [])])];
    const data: any = { ...changes, locked };
    if (changes.quebec !== undefined || confirmed) data.quebecWhy = (changes.quebec ?? p.quebec) ? 'equipe' : null;
    // Nouvelle adresse ou nouvelle approbation : on relit le flux en entier à la prochaine mise à jour.
    if (changes.feedUrl || changes.trusted !== undefined) Object.assign(data, { etag: null, lastModified: null, failures: 0, offline: false, checkedAt: null });
    data.search = showSearch({ ...p, ...data });
    await this.prisma.podcast.update({ where: { id }, data });
    return { ok: true, locked };
  }

  /** Ajout par l'adresse du flux : l'équipe en répond, le serveur le lit donc directement. */
  async create(body: { feedUrl?: unknown; quebec?: unknown }) {
    const feedUrl = safeUrl(body?.feedUrl);
    if (!feedUrl) throw new BadRequestException('Adresse du flux invalide (http ou https, adresse publique).');
    const id = podcastId(feedUrl);
    if (await this.prisma.podcast.findUnique({ where: { id }, select: { id: true } })) throw new BadRequestException('Ce balado est déjà au répertoire.');
    let feed;
    try { feed = parseFeed((await this.sync.download(feedUrl, true))!.xml, MAX_EPISODES); }
    catch (e: any) { throw new BadRequestException(`Flux illisible : ${e?.message || 'aucune réponse'}`); }
    if (!feed) throw new BadRequestException('Cette adresse ne donne pas un flux de balado.');
    const { episodes, ...fields } = feed;
    const why = body.quebec ? 'equipe' : quebecOf({ ...fields, feedUrl });
    await this.prisma.podcast.create({
      data: { ...fields, id, piId: null, feedUrl, quebec: !!why, quebecWhy: why, trusted: true, manual: true, locked: body.quebec ? ['quebec'] : [], search: showSearch(fields) },
    });
    await this.sync.refresh(id, { added: 0, episodes: 0, offline: 0, checked: 0 });
    return { id, title: fields.title, episodes: episodes.length };
  }

  /** Seul un balado ajouté à la main s'efface ; les autres se cachent (sinon ils reviendraient à la prochaine recherche). */
  async remove(id: string) {
    const p = await this.row(id);
    if (!p.manual) throw new BadRequestException('Ce balado vient de la découverte : cache-le plutôt.');
    await this.prisma.podcastProgress.deleteMany({ where: { podcastId: id } });
    await this.prisma.podcastFavorite.deleteMany({ where: { podcastId: id } });
    await this.prisma.podcastEpisodeFavorite.deleteMany({ where: { podcastId: id } });
    await this.prisma.podcastChart.deleteMany({ where: { podcastId: id } });
    await this.prisma.podcastEpisode.deleteMany({ where: { podcastId: id } });
    await this.prisma.podcast.delete({ where: { id } });
    return { ok: true };
  }
}

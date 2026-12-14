import { BadRequestException, Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../common/prisma.service';
import { plain, safeUrl } from '../radio/radio-clean';
import { assertPublicHost } from '../importer/net-guard';
import { SettingsService } from '../settings/settings.service';
import { searchApple } from './apple-search';
import { APPLE_COUNTRIES, CHART_GENRES, appleList, fetchChart, lookupApple, trendingList } from './podcast-charts';
import { appleNumber, Episode, Feed, QC_SEARCHES, Show, episodeId, episodeOf, hashId, inList, knownHost, parseFeed, parseList, podcastId, quebecOf, showOf, showOfApple, showSearch } from './podcast-clean';
import { PodcastIndexError, PodcastIndexService } from './podcast-index.service';
import { BaladoQuebecService } from './baladoquebec.service';
import { QC_LIST } from './qc-list';
import { notifyPodcastNews } from '../favorites/favorite-news';
import { NotificationsService } from '../notifications/notifications.service';

/** Épisodes gardés par balado. */
export const MAX_EPISODES = 300;
/** Après autant d'échecs de suite, le balado est mis de côté (et revient dès qu'il répond). */
export const MAX_FAILURES = 5;
const MAX_FEED_BYTES = 25 * 1024 * 1024;
const HEADERS = { 'User-Agent': 'podcast-directory-sync/1.0', Accept: 'application/rss+xml, application/xml, text/xml' };

/** Le lien du balado ne répond pas, ou ne donne plus un flux : c'est lui qui compte un échec. */
class DeadLink extends Error {}
/** Flux chez un hébergeur inconnu : le serveur ne s'y connecte pas. */
class UnknownHost extends Error {}

export interface PodcastSyncResult { startedAt: string; finishedAt: string; job: string; added: number; episodes: number; offline: number; checked: number; error: string | null }
export type PodcastJob = { kind: 'discover' } | { kind: 'baladoquebec' } | { kind: 'list' } | { kind: 'charts' } | { kind: 'refresh'; all?: boolean } | { kind: 'one'; value: string };

type Counters = { added: number; episodes: number; offline: number; checked: number };

/** Les façons de reconnaître une fiche déjà au répertoire : adresse, numéros, ou même titre du même producteur. */
const sameAs = (show: Show): any[] => [
  { id: podcastId(show.feedUrl) }, ...(show.piId ? [{ piId: show.piId }] : []), ...(show.itunesId ? [{ itunesId: show.itunesId }] : []), ...(show.author ? [{ title: show.title, author: show.author }] : []),
];

/** Podcast Index dit que le lien ne répond plus. */
const broken = (feed: any): boolean => Number(feed.dead) === 1 || Number(feed.lastHttpStatus) >= 400;

@Injectable()
export class PodcastSyncService implements OnApplicationBootstrap {
  private readonly log = new Logger('Balados');
  running: { job: string; step: string; startedAt: string } | null = null;
  /** Apple limite le nombre de recherches par minute : on les espace. */
  applePause = 3500;
  onDone: () => void = () => {};

  constructor(private prisma: PrismaService, private settings: SettingsService, private index: PodcastIndexService, private baladoQuebec: BaladoQuebecService, @Optional() private notifications?: NotificationsService) {}

  /** Chaque nuit à 3 h 30 : les nouveaux épisodes et les liens. Le lundi, on cherche aussi les nouveaux balados et on vérifie tout. */
  @Cron('30 3 * * *', { timeZone: 'America/Toronto' })
  async nightly(): Promise<void> {
    if (this.running) return;
    const monday = new Date().toLocaleDateString('en-US', { timeZone: 'America/Toronto', weekday: 'long' }) === 'Monday';
    // Sans clé, seule la liste d'ici est cherchée (chez Apple) ; les balados ajoutés par leur adresse se mettent quand même à jour.
    if (monday) {
      await this.run({ kind: (await this.index.configured()) ? 'discover' : 'list' });
      await this.run({ kind: 'charts' });
    }
    // Les autres nuits, une liste restée en plan est terminée.
    if (!monday) await this.listIfNew();
    await this.run({ kind: 'refresh', all: monday });
  }

  /** Une liste nouvelle ou changée (première mise en ligne comprise) est cherchée peu après le démarrage du site. */
  onApplicationBootstrap(): void {
    setTimeout(() => void this.listIfNew().then(() => this.chartsIfNone()).then(() => (this.running ? 0 : this.fillCovers())).catch((e) => this.log.warn(e?.message)), 90_000).unref?.();
  }

  /** Première mise en ligne : les palmarès sont lus sans attendre lundi. */
  async chartsIfNone(): Promise<void> {
    if (this.running || (await this.prisma.podcastChart.count()) > 0) return;
    await this.run({ kind: 'charts' });
  }

  async listIfNew(): Promise<void> {
    if (this.running || (await this.settings.get<string>('podcastCreatorsDone')) === hashId(await this.list())) return;
    await this.run({ kind: 'list' });
  }

  /**
   * Les balados sans pochette : celle d'un de leurs épisodes, sinon celle qu'Apple donne au même titre.
   * Chacun n'est demandé qu'une fois à Apple ; une pochette corrigée ou retirée par l'équipe n'est pas touchée.
   */
  async fillCovers(): Promise<number> {
    const bare = (await this.prisma.podcast.findMany({ where: { image: null, hidden: false }, select: { id: true, title: true, author: true, locked: true } }))
      .filter((p) => !p.locked?.includes('image'));
    const tried = new Set((await this.settings.get<string[]>('podcastCoversTried')) ?? []);
    let filled = 0, asked = 0, failed = 0;
    for (const p of bare) {
      const episodes = await this.prisma.podcastEpisode.findMany({ where: { podcastId: p.id }, orderBy: { publishedAt: 'desc' }, select: { image: true } });
      let image = episodes.map((e) => safeUrl(e.image, true)).find((u) => !!u) ?? null;
      if (!image && !tried.has(p.id) && asked < 150 && failed < 3) {
        this.step(`Pochettes manquantes : « ${p.title} »`);
        if (asked++) await new Promise((r) => setTimeout(r, this.applePause));
        try {
          image = (await searchApple(p.title)).map(showOfApple)
            .find((s) => !!s?.image && plain(s.title).trim() === plain(p.title).trim() && (!p.author || !s.author || plain(s.author).includes(plain(p.author).trim()) || plain(p.author).includes(plain(s.author).trim())))?.image ?? null;
          tried.add(p.id);
          failed = 0;
        } catch { failed++; }
      }
      if (!image) continue;
      await this.prisma.podcast.update({ where: { id: p.id }, data: { image } });
      filled++;
    }
    if (asked) await this.settings.set('podcastCoversTried', [...tried]);
    if (filled) this.onDone();
    return filled;
  }

  /** La liste des créateurs et balados d'ici : celle de l'équipe, sinon celle de départ. */
  async list(): Promise<string> {
    return (await this.settings.get<string>('podcastCreators')) ?? QC_LIST;
  }

  /** Où en est la recherche de la liste : finie, ou à reprendre à la ligne `next` (0 : depuis le début). */
  async listState(): Promise<{ done: boolean; next: number; total: number }> {
    const text = await this.list();
    const hash = hashId(text), total = parseList(text).length;
    const done = (await this.settings.get<string>('podcastCreatorsDone')) === hash;
    const at = await this.settings.get<{ hash: string; next: number }>('podcastCreatorsAt');
    return { done, next: at?.hash === hash && at.next < total ? at.next : 0, total };
  }

  async saveList(text: unknown): Promise<{ entries: number; running: boolean }> {
    if (typeof text !== 'string' || text.length > 30_000) throw new BadRequestException('La liste est trop longue (30 000 caractères au plus).');
    const entries = parseList(text).length;
    if (entries > 600) throw new BadRequestException('La liste est trop longue (600 lignes au plus).');
    await this.settings.set('podcastCreators', text);
    if (this.running) return { entries, running: false };
    void this.run({ kind: 'list' });
    return { entries, running: true };
  }

  last(): Promise<PodcastSyncResult | null> {
    return this.settings.get<PodcastSyncResult>('podcastSync');
  }

  async request(job: PodcastJob): Promise<{ running: boolean; result: PodcastSyncResult | null }> {
    if (this.running) throw new BadRequestException(`Une mise à jour est déjà en cours (${this.running.job}).`);
    const work = this.run(job);
    if (job.kind === 'one') return { running: false, result: await work };
    void work;
    return { running: true, result: null };
  }

  async run(job: PodcastJob): Promise<PodcastSyncResult> {
    const startedAt = new Date().toISOString();
    const name = { discover: 'recherche de balados québécois', baladoquebec: 'découverte BaladoQuébec', list: 'liste des créateurs d’ici', charts: 'palmarès', one: 'un balado', refresh: 'nouveaux épisodes' }[job.kind];
    this.running = { job: name, step: 'Préparation', startedAt };
    const done: Counters = { added: 0, episodes: 0, offline: 0, checked: 0 };
    let error: string | null = null;
    try {
      if (job.kind === 'discover') await this.discover(done);
      else if (job.kind === 'baladoquebec') await this.discoverBaladoQuebec(done);
      else if (job.kind === 'list') await this.fromList(done);
      else if (job.kind === 'charts') await this.charts(done);
      else if (job.kind === 'one') await this.one(job.value, done);
      else await this.refreshMany(!!job.all, done);
      if (job.kind !== 'one') await this.fillCovers().catch((e) => this.log.warn(`pochettes : ${e?.message}`));
    } catch (e: any) {
      error = String(e?.message ?? e).slice(0, 300);
      this.log.warn(`${name} : ${error}`);
    }
    const result: PodcastSyncResult = { startedAt, finishedAt: new Date().toISOString(), job: name, ...done, error };
    try { await this.settings.set('podcastSync', result); } catch (e: any) { this.log.warn(e?.message); }
    this.running = null;
    this.onDone();
    return result;
  }

  private step(step: string) {
    if (this.running) this.running.step = step;
  }

  // ------------------------------------------------------------------ découverte

  /** Ajoute une fiche si elle n'est pas déjà là (même adresse, même numéro Podcast Index ou même numéro Apple). Renvoie son identifiant. */
  async store(show: Show, over: { quebecWhy?: string | null; trusted?: boolean; manual?: boolean; chartOnly?: boolean } = {}): Promise<{ id: string; added: boolean }> {
    const id = podcastId(show.feedUrl);
    const same: any[] = [{ id }, ...(show.piId ? [{ piId: show.piId }] : []), ...(show.itunesId ? [{ itunesId: show.itunesId }] : [])];
    const known = await this.prisma.podcast.findFirst({ where: { OR: same }, select: { id: true } });
    if (known) return { id: known.id, added: false };
    const why = over.quebecWhy !== undefined ? over.quebecWhy : quebecOf(show);
    await this.prisma.podcast.create({
      data: { ...show, id, quebec: !!why, quebecWhy: why, trusted: !!over.trusted, manual: !!over.manual, chartOnly: !!over.chartOnly, locked: [], search: showSearch(show) },
    });
    return { id, added: true };
  }

  /** Podcast Index, puis Apple en complément ; les nouveaux venus reçoivent leurs épisodes même si l'une des deux sources a échoué. */
  private async discover(done: Counters): Promise<void> {
    let failure: unknown = null;
    if (await this.index.configured()) {
      try { await this.discoverIndex(done); } catch (e) { failure = e; }
    }
    try { await this.discoverApple(done); } catch (e) { failure ??= e; }
    try { await this.discoverBaladoQuebec(done); } catch (e) { failure ??= e; }
    try { await this.searchList(done); } catch (e) { failure ??= e; }
    await this.refreshNew(done);
    if (failure) throw failure;
  }

  private async fromList(done: Counters): Promise<void> {
    let failure: unknown = null;
    try { await this.searchList(done); } catch (e) { failure = e; }
    await this.refreshNew(done);
    if (failure) throw failure;
  }

  /** Les nouveaux venus : ils n'ont pas encore d'épisodes. */
  private async refreshNew(done: Counters): Promise<void> {
    const fresh = await this.prisma.podcast.findMany({ where: { checkedAt: null, chartOnly: false }, select: { id: true } });
    await this.refreshIds(fresh.map((p) => p.id), done);
  }

  /** Chaque ligne de la liste, dans Podcast Index (avec la clé) puis chez Apple ; seuls les balados qu'elle désigne sont gardés. */
  private async searchList(done: Counters): Promise<void> {
    const text = await this.list();
    const entries = parseList(text);
    const useIndex = await this.index.configured();
    // Interrompue (redémarrage, Apple qui refuse), la recherche reprend à la ligne où elle en était.
    const hash = hashId(text);
    const from = (await this.listState()).next;
    let failed = 0;
    for (let i = from; i < entries.length; i++) {
      const entry = entries[i];
      this.step(`Liste d’ici, ${i + 1} sur ${entries.length} : « ${entry.name} »`);
      if (i > from) await new Promise((r) => setTimeout(r, this.applePause));
      if (!failed && i % 5 === 0) await this.settings.set('podcastCreatorsAt', { hash, next: i });
      const found: (Show | null)[] = [];
      if (useIndex) {
        try { found.push(...((await this.index.get('/search/byterm', { q: entry.name, max: 40 })).feeds ?? []).map(showOf)); }
        catch { /* il reste Apple */ }
      }
      try { found.push(...(await searchApple(entry.name)).map(showOfApple)); failed = 0; }
      catch (e: any) {
        if (++failed > 2) {
          const next = Math.max(from, i - 2);
          await this.settings.set('podcastCreatorsAt', { hash, next });
          throw new Error(`Apple ne répond plus : arrêt à la ligne ${next + 1} sur ${entries.length}, la recherche reprendra là. (${e?.message ?? e})`);
        }
        // Souvent un « trop de demandes » : on laisse passer un moment.
        await new Promise((r) => setTimeout(r, this.applePause * 6));
      }
      for (const show of found) {
        if (show && inList(show, entry)) await this.adopt(show, done);
      }
    }
    await this.settings.set('podcastCreatorsDone', hash);
    await this.settings.set('podcastCreatorsAt', { hash, next: 0 });
  }

  /** Un balado de la liste : il entre au répertoire au besoin, et il est d'ici, sauf si l'équipe a tranché autrement. */
  private async adopt(show: Show, done: Counters): Promise<void> {
    const known = await this.prisma.podcast.findFirst({ where: { OR: sameAs(show) }, select: { id: true, quebec: true, locked: true } });
    if (!known) { if (await this.storeFromApple(show, 'liste')) done.added++; }
    else if (!known.quebec && !known.locked.includes('quebec')) await this.prisma.podcast.update({ where: { id: known.id }, data: { quebec: true, quebecWhy: 'liste', chartOnly: false } });
  }

  /** Troisième fournisseur : BaladoQuébec fournit les fiches et leurs flux RSS. */
  private async discoverBaladoQuebec(done: Counters): Promise<void> {
    this.step('BaladoQuébec : lecture progressive du répertoire');
    const batch = await this.baladoQuebec.discoverBatch();
    for (const show of batch.shows) {
      const stored = await this.store(show, { trusted: true, quebecWhy: 'hebergeur' });
      if (stored.added) { done.added++; await this.refresh(stored.id, done, true); }
    }
    this.log.log(`BaladoQuébec : ${batch.scanned} fiches examinées, ${batch.shows.length} flux RSS trouvés; ${batch.remaining ? 'suite à reprendre' : 'page atteinte'}.`);
  }

  private async discoverIndex(done: Counters): Promise<void> {
    let failed = 0;
    for (const [i, q] of QC_SEARCHES.entries()) {
      this.step(`Podcast Index, recherche ${i + 1} sur ${QC_SEARCHES.length} : « ${q} »`);
      let found: any[];
      try { found = (await this.index.get('/search/byterm', { q, max: 1000, fulltext: 'true' })).feeds ?? []; }
      catch (e) { if (++failed > 2) throw e; continue; }
      for (const raw of found) {
        const show = showOf(raw);
        // Seuls ceux qui paraissent d'ici entrent au répertoire ; le reste du monde se cherche au besoin.
        if (show && quebecOf(show) && (await this.store(show)).added) done.added++;
      }
    }
  }

  private async discoverApple(done: Counters): Promise<void> {
    let failed = 0;
    for (const [i, q] of QC_SEARCHES.entries()) {
      this.step(`Apple, recherche ${i + 1} sur ${QC_SEARCHES.length} : « ${q} »`);
      if (i) await new Promise((r) => setTimeout(r, this.applePause));
      let found: any[];
      try { found = await searchApple(q); failed = 0; }
      catch (e) { if (++failed > 2) throw e; continue; }
      for (const raw of found) {
        const show = showOfApple(raw);
        if (show && quebecOf(show) && (await this.storeFromApple(show))) done.added++;
      }
    }
  }

  /** Vrai si le balado d'Apple était inconnu et vient d'entrer au répertoire. */
  private async storeFromApple(show: Show, why: string | null = quebecOf(show)): Promise<boolean> {
    if (await this.prisma.podcast.findFirst({ where: { OR: sameAs(show) }, select: { id: true } })) return false;
    // Hébergeur inconnu : le serveur ne s'y connectera pas. Si Podcast Index le connaît, on prend sa fiche, qui permet d'avoir les épisodes.
    if (!knownHost(show.feedUrl) && show.itunesId && (await this.index.configured())) {
      let listed: Show | null = null;
      try { listed = showOf((await this.index.get('/podcasts/byitunesid', { id: show.itunesId })).feed); } catch { /* il reste la fiche d'Apple */ }
      if (listed) return (await this.store({ ...listed, itunesId: show.itunesId }, { quebecWhy: why })).added;
    }
    return (await this.store(show, { quebecWhy: why })).added;
  }

  // ------------------------------------------------------------------ palmarès

  /**
   * Les palmarès d'Apple (pays × genre) puis les tendances en français de Podcast Index. Les nouveaux venus entrent au répertoire sans
   * épisodes : le serveur ne lit leur flux que si un membre les ouvre (ou les met en favori).
   */
  private async charts(done: Counters): Promise<void> {
    const wanted: { list: string; ids: number[] }[] = [];
    const total = APPLE_COUNTRIES.length * CHART_GENRES.length;
    let failed = 0, asked = 0;
    const pause = () => new Promise((r) => setTimeout(r, this.applePause));
    for (const country of APPLE_COUNTRIES) {
      for (const genre of CHART_GENRES) {
        this.step(`Palmarès d’Apple, ${asked + 1} sur ${total}`);
        if (asked++) await pause();
        try { wanted.push({ list: appleList(country, genre.id), ids: await fetchChart(country, genre.id) }); failed = 0; }
        catch (e) { if (++failed > 3) throw e; }
      }
    }
    const numbers = [...new Set(wanted.flatMap((w) => w.ids))];
    const known = new Map<number, string>();
    // Un numéro trop grand ferait refuser toute la requête par la base : ces balados-là sont reconnus par l’adresse de leur flux.
    const stored = numbers.filter((n) => appleNumber(n) !== null);
    for (const p of await this.prisma.podcast.findMany({ where: { itunesId: { in: stored } }, select: { id: true, itunesId: true } })) known.set(p.itunesId!, p.id);
    const missing = numbers.filter((n) => !known.has(n));
    failed = 0;
    for (let i = 0; i < missing.length; i += 150) {
      this.step(`Fiches des nouveaux venus, ${Math.min(i + 150, missing.length)} sur ${missing.length}`);
      await pause();
      let found: any[];
      try { found = await lookupApple(missing.slice(i, i + 150)); failed = 0; }
      catch (e) { if (++failed > 3) throw e; continue; }
      for (const raw of found) {
        const show = showOfApple(raw);
        if (show) known.set(Number(raw.collectionId), await this.storeListed(show, done));
      }
    }
    for (const w of wanted) await this.saveChart(w.list, w.ids.map((n) => known.get(n)));
    if (await this.index.configured()) await this.trending(done);
  }

  private async trending(done: Counters): Promise<void> {
    let failed = 0;
    for (const [i, genre] of CHART_GENRES.entries()) {
      this.step(`Tendances en français, ${i + 1} sur ${CHART_GENRES.length}`);
      let feeds: any[];
      try { feeds = (await this.index.get('/podcasts/trending', { lang: 'fr,fr-ca,fr-fr,fr-be,fr-ch', max: 100, ...(genre.index ? { cat: genre.index } : {}) })).feeds ?? []; failed = 0; }
      catch (e) { if (++failed > 2) throw e; continue; }
      const ids: string[] = [];
      for (const raw of feeds) {
        const show = showOf(raw);
        if (show) ids.push(await this.storeListed(show, done));
      }
      await this.saveChart(trendingList(genre.id), ids);
    }
  }

  private async storeListed(show: Show, done: Counters): Promise<string> {
    const known = await this.prisma.podcast.findFirst({ where: { OR: sameAs(show) }, select: { id: true } });
    if (known) return known.id;
    const why = quebecOf(show);
    const stored = await this.store(show, { quebecWhy: why, chartOnly: !why });
    if (stored.added) done.added++;
    return stored.id;
  }

  /** N'écrit que si le classement a changé (disque du NAS) ; une réponse vide ne vide pas la liste. */
  private async saveChart(list: string, ids: (string | undefined)[]): Promise<void> {
    const next = [...new Set(ids.filter((id): id is string => !!id))];
    if (!next.length) return;
    const old = await this.prisma.podcastChart.findMany({ where: { list }, orderBy: { rank: 'asc' }, select: { podcastId: true } });
    if (old.length === next.length && old.every((r, i) => r.podcastId === next[i])) return;
    await this.prisma.podcastChart.deleteMany({ where: { list } });
    await this.prisma.podcastChart.createMany({ data: next.map((podcastId, i) => ({ list, podcastId, rank: i + 1 })), skipDuplicates: true });
  }

  // ------------------------------------------------------------------ épisodes et liens

  private async refreshMany(all: boolean, done: Counters): Promise<void> {
    const select = { podcastId: true };
    const favorites = [...new Set([...(await this.prisma.podcastFavorite.findMany({ select })), ...(await this.prisma.podcastEpisodeFavorite.findMany({ select }))].map((f) => f.podcastId))];
    // Chaque nuit : les favoris, les nouveaux et, parmi les balados d'ici ou ajoutés à la main, ceux qui publient. Les autres se rafraîchissent quand on les ouvre.
    // Le lundi : tous, y compris ceux qui dorment ou sont en panne.
    // Les balados venus d'un palmarès (des milliers) ne sont relus qu'à l'ouverture, sauf s'ils sont en favori.
    const where = all ? { hidden: false, OR: [{ chartOnly: false }, { id: { in: favorites } }] }
      : { hidden: false, OR: [{ checkedAt: null, chartOnly: false }, { id: { in: favorites } }, { OR: [{ quebec: true }, { manual: true }], lastEpisodeAt: { gt: new Date(Date.now() - 90 * 86_400_000) } }] };
    const rows = await this.prisma.podcast.findMany({ where, select: { id: true } });
    await this.refreshIds(rows.map((r) => r.id), done);
    if (all) await this.checkIndexOnly(done);
  }

  private async refreshIds(ids: string[], done: Counters): Promise<void> {
    let next = 0;
    let indexFailures = 0;
    const worker = async () => {
      while (next < ids.length && indexFailures < 5) {
        const i = next++;
        this.step(`Balado ${i + 1} sur ${ids.length}`);
        try { await this.refresh(ids[i], done); indexFailures = 0; }
        catch (e: any) { if (e instanceof PodcastIndexError) indexFailures++; else this.log.warn(`${ids[i]} : ${e?.message}`); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (indexFailures >= 5) throw new PodcastIndexError('Podcast Index ne répond plus : mise à jour interrompue.');
  }

  private async one(id: string, done: Counters): Promise<void> {
    await this.refresh(id, done, true);
  }

  /** Télécharge un flux chez l'éditeur ; null s'il n'a pas changé depuis la dernière fois. Chaque adresse (redirections comprises) est vérifiée. */
  async download(address: string, trusted: boolean, etag?: string | null, lastModified?: string | null): Promise<{ xml: string; etag: string | null; lastModified: string | null } | null> {
    let url = address;
    for (let hop = 0; hop <= 5; hop++) {
      if (!trusted && !knownHost(url)) throw new UnknownHost();
      let r: Response;
      try {
        await assertPublicHost(new URL(url).hostname);
        r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000), headers: { ...HEADERS, ...(etag ? { 'If-None-Match': etag } : {}), ...(lastModified ? { 'If-Modified-Since': lastModified } : {}) } });
      } catch (e: any) { throw new DeadLink(e?.message); }
      if (r.status === 304) return null;
      const location = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && location) { url = new URL(location, url).toString(); continue; }
      if (!r.ok || !r.body) throw new DeadLink(`réponse ${r.status}`);
      const parts: Buffer[] = [];
      let total = 0;
      try {
        for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
          total += chunk.length;
          if (total > MAX_FEED_BYTES) throw new Error('flux trop gros');
          parts.push(Buffer.from(chunk));
        }
      } catch (e: any) { throw new DeadLink(e?.message); }
      const bytes = Buffer.concat(parts);
      const latin = /^<\?xml[^>]*encoding=["'](iso-8859-1|windows-1252)["']/i.test(bytes.toString('latin1', 0, 200));
      return { xml: bytes.toString(latin ? 'latin1' : 'utf8'), etag: r.headers.get('etag')?.slice(0, 200) ?? null, lastModified: r.headers.get('last-modified')?.slice(0, 60) ?? null };
    }
    throw new DeadLink('trop de redirections');
  }

  private async fromIndex(piId: number): Promise<Episode[]> {
    const items: any[] = (await this.index.get('/episodes/byfeedid', { id: piId, max: 100, fulltext: 'true' })).items ?? [];
    return items.map((e) => episodeOf({
      guid: e.guid, title: e.title, description: e.description, url: e.enclosureUrl, type: e.enclosureType, image: e.image || e.feedImage, duration: e.duration, date: Number(e.datePublished) * 1000,
    })).filter((e): e is Episode => !!e);
  }

  /**
   * Met un balado à jour : son flux s'il est chez un hébergeur connu (ou approuvé), sinon par Podcast Index.
   * `force` : relire même si l'éditeur dit que rien n'a changé.
   */
  async refresh(id: string, done: Counters, force = false): Promise<void> {
    const p = await this.prisma.podcast.findUnique({ where: { id } });
    if (!p) return;
    let feed: Feed | null = null;
    let episodes: Episode[] | null = null;
    let tags: { etag: string | null; lastModified: string | null } | null = null;
    let dead = false;
    let viaIndex = false; // flux non lu par le serveur : l'état de son lien vient de la vérification du lundi
    let moved: string | null = null;
    try {
      const got = await this.download(p.feedUrl, p.trusted || p.manual, force ? null : p.etag, force ? null : p.lastModified);
      if (got) {
        feed = parseFeed(got.xml, MAX_EPISODES);
        if (!feed) throw new DeadLink('ce n’est plus un flux de balado');
        episodes = feed.episodes;
        tags = { etag: got.etag, lastModified: got.lastModified };
      }
    } catch (e) {
      if (!(e instanceof DeadLink) && !(e instanceof UnknownHost)) throw e;
      if (e instanceof UnknownHost) {
        viaIndex = true;
        let piId = p.piId;
        // Venu d'un palmarès d'Apple : on demande à Podcast Index son numéro, seulement maintenant qu'on en a besoin.
        if (!piId && (await this.index.configured())) {
          // Sans numéro d’Apple (trop grand pour la colonne, ou venu d’ailleurs), Podcast Index le retrouve par son adresse.
          const asked = p.itunesId ? this.index.get('/podcasts/byitunesid', { id: p.itunesId }) : this.index.get('/podcasts/byfeedurl', { url: p.feedUrl });
          piId = showOf((await asked).feed)?.piId ?? null;
          if (piId) await this.prisma.podcast.update({ where: { id }, data: { piId } });
        }
        if (piId) episodes = await this.fromIndex(piId);
      } else {
        dead = true;
        // Le flux a peut-être déménagé, ou nous seuls ne l'atteignons pas : Podcast Index tranche.
        const info = p.piId ? (await this.index.get('/podcasts/byfeedid', { id: p.piId })).feed : null;
        if (info && !Array.isArray(info)) {
          const url = safeUrl(info.url);
          if (url && url !== p.feedUrl && !p.locked.includes('feedUrl')) moved = url;
          else if (!broken(info)) {
            const found = await this.fromIndex(p.piId!);
            if (found.length) { episodes = found; dead = false; }
          }
        }
      }
    }
    done.checked++;
    if (dead) {
      const failures = p.failures + 1;
      const offline = failures >= MAX_FAILURES;
      if (offline && !p.offline) done.offline++;
      const next = moved ? { feedUrl: moved, etag: null, lastModified: null } : {};
      await this.prisma.podcast.update({ where: { id }, data: { failures, offline, checkedAt: new Date(), ...next } });
      return;
    }
    if (episodes) done.episodes += await this.saveEpisodes(id, episodes);
    const stats = await this.prisma.podcastEpisode.aggregate({ where: { podcastId: id }, _count: { _all: true }, _max: { publishedAt: true } });
    const data: any = {
      checkedAt: new Date(), ...(viaIndex ? {} : { failures: 0, offline: false }), episodeCount: stats._count._all, lastEpisodeAt: stats._max.publishedAt,
      video: !!(await this.prisma.podcastEpisode.findFirst({ where: { podcastId: id, video: true }, select: { id: true } })),
    };
    if (tags) Object.assign(data, tags);
    if (feed) {
      // La fiche du flux complète la nôtre, sans toucher à ce qui a été corrigé à la main.
      const fresh: any = { title: feed.title, author: feed.author, description: feed.description, image: feed.image, link: feed.link, language: feed.language, categories: feed.categories, explicit: feed.explicit };
      for (const [k, v] of Object.entries(fresh)) {
        if (!p.locked.includes(k) && v != null && !(Array.isArray(v) && !v.length)) data[k] = v;
      }
      data.search = showSearch({ ...p, ...data });
      if (!p.locked.includes('quebec')) {
        if (!p.quebecWhy) {
          const why = quebecOf({ ...p, ...data });
          if (why) Object.assign(data, { quebec: true, quebecWhy: why });
        } else if ((p.quebecWhy === 'producteur' || p.quebecWhy === 'indice') && feed.language && !feed.language.startsWith('fr')) {
          // Supposé d'ici sans connaître sa langue (Apple ne la donne pas) : le flux dit qu'il n'est pas en français.
          Object.assign(data, { quebec: false, quebecWhy: null });
        }
      }
    }
    await this.prisma.podcast.update({ where: { id }, data });
  }

  /** N'écrit que les épisodes nouveaux ou changés (disque du NAS). Renvoie le nombre d'ajouts. */
  private async saveEpisodes(podcast: string, episodes: Episode[]): Promise<number> {
    const known = new Map((await this.prisma.podcastEpisode.findMany({ where: { podcastId: podcast }, select: { id: true, title: true, url: true, duration: true } })).map((e) => [e.id, e]));
    const add: any[] = [];
    for (const { guid, ...e } of episodes) {
      const id = episodeId(podcast, guid);
      const old = known.get(id);
      if (!old) add.push({ ...e, id, podcastId: podcast });
      else if (old.title !== e.title || old.url !== e.url || (e.duration != null && old.duration !== e.duration)) await this.prisma.podcastEpisode.update({ where: { id }, data: e });
    }
    const added = add.length ? (await this.prisma.podcastEpisode.createMany({ data: add, skipDuplicates: true })).count : 0;
    // Un balado lu pour la première fois n'a rien de « nouveau » à annoncer.
    if (added && known.size && this.notifications) await notifyPodcastNews(this.prisma, this.notifications, podcast, add).catch((e) => this.log.warn(`avis de nouvel épisode : ${e?.message}`));
    if (known.size + added > MAX_EPISODES) {
      const extra = await this.prisma.podcastEpisode.findMany({ where: { podcastId: podcast }, orderBy: { publishedAt: 'desc' }, skip: MAX_EPISODES, select: { id: true } });
      // Un épisode gardé en favori reste, même devenu vieux.
      const kept = new Set((await this.prisma.podcastEpisodeFavorite.findMany({ where: { podcastId: podcast }, select: { episodeId: true } })).map((f) => f.episodeId));
      await this.prisma.podcastEpisode.deleteMany({ where: { id: { in: extra.map((e) => e.id).filter((e) => !kept.has(e)) } } });
    }
    return added;
  }

  /** Les balados dont le serveur ne lit pas le flux : on demande à Podcast Index si leur lien répond encore. */
  private async checkIndexOnly(done: Counters): Promise<void> {
    const rows = await this.prisma.podcast.findMany({ where: { hidden: false, trusted: false, manual: false, chartOnly: false, piId: { not: null } }, select: { id: true, piId: true, feedUrl: true, offline: true } });
    const others = rows.filter((r) => !knownHost(r.feedUrl));
    for (const [i, r] of others.entries()) {
      this.step(`Vérification des liens ${i + 1} sur ${others.length}`);
      const feed = (await this.index.get('/podcasts/byfeedid', { id: r.piId! })).feed;
      const down = !feed || Array.isArray(feed) || broken(feed);
      if (down === r.offline) continue;
      if (down) done.offline++;
      await this.prisma.podcast.update({ where: { id: r.id }, data: { offline: down } });
    }
  }
}

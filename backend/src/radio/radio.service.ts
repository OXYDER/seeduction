import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { Memo, tally } from '../common/utils/filter-counts';
import { loadPerms } from '../common/utils/family-perms';
import { VodService, type VodViewer } from '../vod/vod.service';
import { CleanStation, GENRES, PROVINCES, plain, safeUrl, searchText, tidyName, urlKey } from './radio-clean';
import { CITY_NAMES, cityNamed, nearestFirst } from './radio-near';
import { RadioSyncService } from './radio-sync.service';

const PAGE = 60;
const VISIBLE = { hidden: false, offline: false };
export const STATION_CARD = {
  id: true, name: true, url: true, logo: true, countryCode: true, province: true, city: true, genres: true, languages: true,
  codec: true, bitrate: true, band: true, frequency: true, callSign: true,
} as const;
const ORDER = [{ popularity: 'desc' as const }, { name: 'asc' as const }, { id: 'asc' as const }];
const KIDS_REFUSAL = 'La radio n’est pas offerte sur ce profil.';

export interface RadioFilters { q?: string; country?: string; province?: string; band?: string; genre?: string; state?: string; page?: string; city?: string }

/** Les filtres communs à l'application et à la page de gestion. */
export function radioWhere(f: RadioFilters): any {
  const where: any = {};
  const country = String(f.country ?? '').toUpperCase();
  if (/^[A-Z]{2}$/.test(country)) where.countryCode = country;
  const province = String(f.province ?? '').toUpperCase();
  if (PROVINCES[province]) { where.countryCode = 'CA'; where.province = province; }
  if (f.band === 'fm' || f.band === 'am' || f.band === 'web') where.band = f.band;
  if (f.genre && GENRES.some(([g]) => g === f.genre)) where.genres = { has: f.genre };
  const words = plain(String(f.q ?? '')).split(/\s+/).filter(Boolean).slice(0, 6);
  if (words.length) where.AND = words.map((w) => ({ search: { contains: w.slice(0, 40) } }));
  return where;
}

export interface RadioFacets { count: number; bands: Record<string, number>; allBands: number; genres: Record<string, number>; allGenres: number }

const pageOf = (p: unknown): number => Math.max(1, Math.min(2000, Math.floor(Number(p) || 1)));

/** Les champs que l'équipe peut corriger ; chacun est validé comme s'il venait d'un inconnu. */
export function patchOf(body: Record<string, unknown>): Record<string, any> {
  const out: Record<string, any> = {};
  const has = (k: string) => body[k] !== undefined;
  const text = (k: string, max: number) => String(body[k] ?? '').trim().slice(0, max) || null;
  const link = (k: string, httpsOnly: boolean, message: string) => {
    if (!String(body[k] ?? '').trim()) return null;
    const url = safeUrl(body[k], httpsOnly, k === 'homepage' ? 400 : 600);
    if (!url) throw new BadRequestException(message);
    return url;
  };
  const list = (k: string) => (Array.isArray(body[k]) ? (body[k] as unknown[]) : String(body[k] ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);

  if (has('name')) { out.name = tidyName(body.name); if (!out.name) throw new BadRequestException('Le nom est obligatoire.'); }
  if (has('url')) { out.url = safeUrl(body.url); if (!out.url) throw new BadRequestException('Adresse du flux invalide : une adresse publique en http ou https.'); }
  if (has('logo')) out.logo = link('logo', true, 'Le logo doit être une adresse publique en https.');
  if (has('homepage')) out.homepage = link('homepage', false, 'Adresse du site invalide.');
  if (has('countryCode')) {
    const c = String(body.countryCode ?? '').trim().toUpperCase();
    if (c && !/^[A-Z]{2}$/.test(c)) throw new BadRequestException('Le pays s’écrit avec son code de deux lettres (CA, FR...).');
    out.countryCode = c || null;
  }
  if (has('province')) out.province = text('province', 60);
  if (has('city')) out.city = text('city', 60);
  if (has('languages')) out.languages = list('languages').map((l) => l.toLowerCase()).filter((l) => /^[a-z]{2,3}$/.test(l)).slice(0, 3);
  if (has('genres')) out.genres = list('genres').filter((g) => GENRES.some(([x]) => x === g)).slice(0, 4);
  if (has('codec')) out.codec = text('codec', 20)?.toUpperCase() ?? null;
  if (has('bitrate')) out.bitrate = Math.max(0, Math.min(2000, Math.floor(Number(body.bitrate) || 0)));
  if (has('band')) {
    if (!['fm', 'am', 'web'].includes(String(body.band))) throw new BadRequestException('Bande inconnue (FM, AM ou Internet).');
    out.band = body.band;
  }
  if (has('frequency')) {
    const raw = String(body.frequency ?? '').trim().replace(',', '.');
    const n = Number(raw);
    if (raw && !(n > 0 && n < 2000)) throw new BadRequestException('Fréquence invalide.');
    out.frequency = raw ? n : null;
  }
  if (has('callSign')) out.callSign = text('callSign', 12)?.toUpperCase() ?? null;
  if (has('hidden')) out.hidden = !!body.hidden;
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

@Injectable()
export class RadioService {
  private memo: { at: number; countries: { code: string; count: number }[]; provinces: { code: string; count: number }[]; bands: Record<string, number>; total: number } | null = null;

  private readonly facetMemo = new Memo<RadioFacets>();

  constructor(private prisma: PrismaService, private vod: VodService, private sync: RadioSyncService) {
    sync.onDone = () => this.forget();
  }

  /** La liste des stations a changé : les compteurs sont à refaire. */
  private forget() { this.memo = null; this.facetMemo.clear(); }

  // ------------------------------------------------------------------ Seeduction TV

  /** Mêmes droits que le reste de Seeduction TV ; pas sur un profil « enfant seulement » (404 : l'application reste connectée). */
  private async gate(viewer: VodViewer): Promise<void> {
    await this.vod.assertAccess(viewer.accountId);
    if (viewer.userId !== viewer.accountId && (await loadPerms(this.prisma, viewer.userId)).kids) throw new NotFoundException(KIDS_REFUSAL);
  }

  private async totals() {
    if (this.memo && Date.now() - this.memo.at < 10 * 60_000) return this.memo;
    const [countries, provinces, bands, total] = await Promise.all([
      this.prisma.radioStation.groupBy({ by: ['countryCode'], where: VISIBLE, _count: { _all: true } }),
      this.prisma.radioStation.groupBy({ by: ['province'], where: { ...VISIBLE, countryCode: 'CA' }, _count: { _all: true } }),
      this.prisma.radioStation.groupBy({ by: ['band'], where: VISIBLE, _count: { _all: true } }),
      this.prisma.radioStation.count({ where: VISIBLE }),
    ]);
    const sorted = (rows: { code: string | null; count: number }[]) => rows.filter((r): r is { code: string; count: number } => !!r.code).sort((a, b) => b.count - a.count);
    this.memo = {
      at: Date.now(),
      countries: sorted(countries.map((r) => ({ code: r.countryCode, count: r._count._all }))),
      provinces: sorted(provinces.map((r) => ({ code: r.province && PROVINCES[r.province] ? r.province : null, count: r._count._all }))),
      bands: Object.fromEntries(bands.map((r) => [r.band, r._count._all])),
      total,
    };
    return this.memo;
  }

  private async favoriteStations(userId: string) {
    const favorites = await this.prisma.radioFavorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200 });
    if (!favorites.length) return [];
    const found = new Map((await this.prisma.radioStation.findMany({ where: { ...VISIBLE, id: { in: favorites.map((f) => f.stationId) } }, select: STATION_CARD })).map((s) => [s.id, s]));
    return favorites.map((f) => found.get(f.stationId)).filter((s): s is NonNullable<typeof s> => !!s);
  }

  async home(viewer: VodViewer) {
    await this.gate(viewer);
    const [totals, favorites, quebec] = await Promise.all([
      this.totals(),
      this.favoriteStations(viewer.userId),
      this.prisma.radioStation.findMany({ where: { ...VISIBLE, countryCode: 'CA', province: 'QC' }, orderBy: ORDER, take: PAGE, select: STATION_CARD }),
    ]);
    return {
      total: totals.total, countries: totals.countries, bands: totals.bands,
      provinces: totals.provinces.map((p) => ({ ...p, name: PROVINCES[p.code] })),
      genres: GENRES.map(([g]) => g), favorites, quebec, cities: CITY_NAMES,
    };
  }

  async list(viewer: VodViewer, filters: RadioFilters) {
    await this.gate(viewer);
    const page = pageOf(filters.page);
    const where = { ...radioWhere(filters), ...VISIBLE };
    const home = cityNamed(filters.city);
    // La proximité ne vaut qu'au Canada : ailleurs (et dans le monde entier), les plus écoutées d'abord.
    const rows = home && where.countryCode === 'CA'
      ? await this.nearby(where, home, (page - 1) * PAGE, PAGE + 1)
      : await this.prisma.radioStation.findMany({ where, orderBy: ORDER, skip: (page - 1) * PAGE, take: PAGE + 1, select: STATION_CARD });
    return { items: rows.slice(0, PAGE), hasMore: rows.length > PAGE, ...(page === 1 ? { facets: await this.facets(where) } : {}) };
  }

  /**
   * Combien de stations pour chaque bande et chaque genre avec les filtres en cours. Chaque compteur ignore son propre filtre,
   * pour montrer ce qu'on obtiendrait en choisissant autre chose.
   */
  private facets(where: any): Promise<RadioFacets> {
    return this.facetMemo.get(JSON.stringify(where), async () => {
      const { band, genres, ...base } = where;
      const rows = await this.prisma.radioStation.findMany({ where: base, select: { band: true, genres: true } });
      const inBand = (r: { band: string }) => !band || r.band === band;
      const inGenre = (r: { genres: string[] }) => !genres?.has || r.genres.includes(genres.has);
      const forBands = rows.filter(inGenre);
      const forGenres = rows.filter(inBand);
      return {
        count: forBands.filter(inBand).length,
        bands: tally(forBands.map((r) => r.band)), allBands: forBands.length,
        genres: tally(forGenres.map((r) => r.genres)), allGenres: forGenres.length,
      };
    });
  }

  /** Le classement par distance se fait ici (la base ne sait pas le faire) ; seules les fiches de la page sont ensuite lues en entier. */
  private async nearby(where: any, home: NonNullable<ReturnType<typeof cityNamed>>, skip: number, take: number) {
    const all = await this.prisma.radioStation.findMany({ where, select: { id: true, name: true, province: true, city: true, latitude: true, longitude: true, band: true, popularity: true } });
    const ids = nearestFirst(all, home).slice(skip, skip + take).map((s) => s.id);
    const found = new Map((await this.prisma.radioStation.findMany({ where: { id: { in: ids } }, select: STATION_CARD })).map((s) => [s.id, s]));
    return ids.map((id) => found.get(id)).filter((s): s is NonNullable<typeof s> => !!s);
  }

  async favorite(viewer: VodViewer, stationId: string, on: boolean) {
    await this.gate(viewer);
    const key = { userId: viewer.userId, stationId };
    if (!on) await this.prisma.radioFavorite.deleteMany({ where: key });
    else {
      if (!(await this.prisma.radioStation.findUnique({ where: { id: stationId }, select: { id: true } }))) throw new NotFoundException('Station introuvable.');
      await this.prisma.radioFavorite.upsert({ where: { userId_stationId: key }, create: key, update: {} });
    }
    return { favorite: on };
  }

  /** La station qu'on écoute, pour demander à son diffuseur ce qui joue. */
  async playing(viewer: VodViewer, stationId: string) {
    await this.gate(viewer);
    const station = await this.prisma.radioStation.findUnique({ where: { id: stationId }, select: { url: true, callSign: true } });
    if (!station) throw new NotFoundException('Station introuvable.');
    return station;
  }

  /** Le profil vient de mettre une station : une écriture par écoute, pour « Continuer à écouter ». */
  async listened(viewer: VodViewer, stationId: string) {
    await this.gate(viewer);
    if (!(await this.prisma.radioStation.findUnique({ where: { id: stationId }, select: { id: true } }))) throw new NotFoundException('Station introuvable.');
    const key = { userId: viewer.userId, stationId };
    await this.prisma.radioListen.upsert({ where: { userId_stationId: key }, create: key, update: { plays: { increment: 1 }, lastAt: new Date() } });
    return { ok: true };
  }

  // ------------------------------------------------------------------ Admin > Radio

  async status() {
    const [total, visible, hidden, offline, manual, edited, last, totals] = await Promise.all([
      this.prisma.radioStation.count(),
      this.prisma.radioStation.count({ where: VISIBLE }),
      this.prisma.radioStation.count({ where: { hidden: true } }),
      this.prisma.radioStation.count({ where: { offline: true } }),
      this.prisma.radioStation.count({ where: { manual: true } }),
      this.prisma.radioStation.count({ where: { locked: { isEmpty: false } } }),
      this.sync.last(),
      this.totals(),
    ]);
    return {
      running: this.sync.running, last, total, visible, hidden, offline, manual, edited,
      bands: totals.bands, countries: totals.countries, provinces: Object.entries(PROVINCES).map(([code, name]) => ({ code, name })), genres: GENRES.map(([g]) => g),
    };
  }

  async adminList(filters: RadioFilters) {
    const where = radioWhere(filters);
    if (filters.state === 'hidden') where.hidden = true;
    else if (filters.state === 'offline') where.offline = true;
    else if (filters.state === 'manual') where.manual = true;
    else if (filters.state === 'edited') where.locked = { isEmpty: false };
    const page = pageOf(filters.page);
    const [items, count] = await Promise.all([
      this.prisma.radioStation.findMany({ where, orderBy: ORDER, skip: (page - 1) * PAGE, take: PAGE }),
      this.prisma.radioStation.count({ where }),
    ]);
    return { items: items.map(({ source, hash, search, urlKey: _key, ...s }) => s), count, pageSize: PAGE };
  }

  private async station(id: string) {
    const row = await this.prisma.radioStation.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Station introuvable.');
    return row;
  }

  private write(row: any, changes: Record<string, any>) {
    const shown = { ...row, ...changes } as CleanStation;
    return this.prisma.radioStation.update({ where: { id: row.id }, data: { ...changes, search: searchText(shown), urlKey: urlKey(shown.url) } });
  }

  /** Une correction : les champs changés sont retenus, les prochaines mises à jour ne les écraseront plus. */
  async edit(id: string, body: Record<string, unknown>) {
    const row: any = await this.station(id);
    const changes = Object.fromEntries(Object.entries(patchOf(body)).filter(([k, v]) => !same(row[k], v)));
    if (!Object.keys(changes).length) return { ok: true, locked: row.locked };
    const locked = row.manual ? [] : [...new Set([...row.locked, ...Object.keys(changes).filter((k) => k !== 'hidden')])];
    // Une nouvelle adresse de diffusion donne une nouvelle chance à une station en panne.
    await this.write(row, { ...changes, locked, ...(changes.url ? { offline: false } : {}) });
    this.forget();
    return { ok: true, locked };
  }

  /** Revenir à la fiche de la base communautaire, pour certains champs ou pour tous. */
  async reset(id: string, fields?: unknown) {
    const row: any = await this.station(id);
    const source = row.source as Record<string, any> | null;
    if (!source) throw new BadRequestException('Cette station a été ajoutée à la main : il n’y a pas de fiche d’origine.');
    const wanted = Array.isArray(fields) && fields.length ? row.locked.filter((f: string) => fields.includes(f)) : row.locked;
    const back = Object.fromEntries(wanted.map((f: string) => [f, source[f] ?? null]));
    // `hash` effacé : la prochaine mise à jour réécrit la fiche.
    await this.write(row, { ...back, locked: row.locked.filter((f: string) => !wanted.includes(f)), hash: null });
    this.forget();
    return { ok: true };
  }

  async create(body: Record<string, unknown>) {
    if (!body?.name || !body?.url) throw new BadRequestException('Il faut au moins un nom et l’adresse du flux.');
    const fields = patchOf(body) as any;
    const data = {
      countryCode: null, province: null, city: null, languages: [], genres: [], frequency: null, callSign: null, band: 'web', ...fields,
      id: `m-${randomUUID()}`, manual: true, locked: [],
    };
    const row = await this.prisma.radioStation.create({ data: { ...data, search: searchText(data), urlKey: urlKey(data.url), popularity: 0 } });
    this.forget();
    return { id: row.id };
  }

  /** Seule une station ajoutée à la main s'efface ; les autres se cachent (sinon elles reviendraient à la prochaine mise à jour). */
  async remove(id: string) {
    const row = await this.station(id);
    if (!row.manual) throw new BadRequestException('Cette station vient de la base communautaire : cache-la plutôt.');
    await this.prisma.radioFavorite.deleteMany({ where: { stationId: id } });
    await this.prisma.radioListen.deleteMany({ where: { stationId: id } });
    await this.prisma.radioStation.delete({ where: { id } });
    this.forget();
    return { ok: true };
  }
}

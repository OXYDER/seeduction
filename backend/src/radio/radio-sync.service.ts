import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { CleanStation, GENRES, PROVINCES, RawStation, cleanStation, dedupe, searchText, urlKey } from './radio-clean';
import { LOCAL_STATIONS, OLD_NAMES, callSignInUrl } from './radio-local';
import { missingLooks } from './radio-logos';
import { ISED_URL, OfficialStation, officialStations, withOfficial } from './radio-ised';

/** Ce qu'on met à jour : tout, ou seulement une section, une station, ou les fréquences officielles. */
export type SyncScope =
  | { kind: 'all' }
  | { kind: 'country' | 'province' | 'genre' | 'station'; value: string }
  | { kind: 'frequencies' };

export interface SyncResult { startedAt: string; finishedAt: string; scope: string; added: number; updated: number; offline: number; official: boolean; error: string | null }

const MIRRORS = ['all', 'de1', 'de2', 'fi1'].map((h) => `https://${h}.api.radio-browser.info`);
const PAGE = 10_000;
/** Les services extérieurs ne reçoivent qu'un nom d'outil, rien sur le site. */
const HEADERS = { 'User-Agent': 'radio-directory-sync/1.0' };

export function scopeOf(kind: unknown, value: unknown): SyncScope {
  const v = String(value ?? '').trim();
  if (kind === 'all' || kind === 'frequencies') return { kind };
  if (kind === 'country' && /^[A-Za-z]{2}$/.test(v)) return { kind, value: v.toUpperCase() };
  if (kind === 'province' && PROVINCES[v.toUpperCase()]) return { kind, value: v.toUpperCase() };
  if (kind === 'genre' && GENRES.some(([g]) => g === v)) return { kind, value: v };
  if (kind === 'station' && /^[0-9a-f-]{20,40}$/i.test(v)) return { kind, value: v };
  throw new BadRequestException('Section à mettre à jour inconnue.');
}

const label = (s: SyncScope): string =>
  s.kind === 'all' ? 'tout' : s.kind === 'frequencies' ? 'fréquences officielles' : s.kind === 'province' ? PROVINCES[s.value] : s.value;

/** La popularité bouge un peu chaque semaine : seul un changement net fait réécrire la ligne (disque du NAS). */
const bucket = (n: number): number => (n < 100 ? Math.round(n / 10) * 10 : Number(n.toPrecision(2)));
export const hashOf = (s: CleanStation): string => createHash('sha1').update(JSON.stringify({ ...s, popularity: bucket(s.popularity) })).digest('hex');

const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

@Injectable()
export class RadioSyncService {
  private readonly log = new Logger('Radio');
  private officialMemo: { at: number; map: Map<string, OfficialStation> } | null = null;
  /** Ce qui est en train de se faire (null : rien). */
  running: { scope: string; step: string; startedAt: string } | null = null;
  /** Appelé après chaque mise à jour, pour oublier les totaux gardés en mémoire. */
  onDone: () => void = () => {};

  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  onApplicationBootstrap(): void {
    setTimeout(() => void this.seedLocal().then(() => this.dressStations()).catch((e) => this.log.warn(`stations d’ici : ${e?.message}`)), 45_000).unref?.();
  }

  /** Ajoute les stations commerciales du Québec absentes de la base communautaire ; chacune une seule fois (effacée par l'équipe, elle ne revient pas). */
  async seedLocal(): Promise<number> {
    const seeded = new Set((await this.settings.get<string[]>('radioSeeded')) ?? []);
    const todo = LOCAL_STATIONS.filter((s) => !seeded.has(s.callSign));
    if (!todo.length) return 0;
    // Déjà au répertoire (même flux, ou indicatif dans sa fiche, son nom ou son adresse) : on n'ajoute pas de double.
    const rows = await this.prisma.radioStation.findMany({ where: { countryCode: 'CA', offline: false }, select: { callSign: true, name: true, url: true, urlKey: true } });
    const known = new Set<string>();
    for (const r of rows) {
      for (const call of [r.callSign, callSignInUrl(r.url ?? ''), ...(r.name?.match(/\bC[BFHIJK][A-Z]{2}(?:-FM(?:-\d)?)?\b/g) ?? [])]) {
        if (call) known.add(call).add(call.includes('-FM') ? call : `${call}-FM`);
      }
    }
    const urls = new Set(rows.map((r) => r.urlKey));
    const data = todo.filter((s) => !known.has(s.callSign) && !urls.has(urlKey(s.url))).map((s) => {
      const english = ['CHOM-FM', 'CJFM-FM', 'CKBE-FM', 'CKGM', 'CFQR', 'CJAD', 'CKKI-FM'].includes(s.callSign);
      const station = { name: s.name, url: s.url, countryCode: 'CA', province: 'QC', city: s.city, languages: [english ? 'en' : 'fr'], genres: s.genres, band: s.band, frequency: s.frequency, callSign: s.callSign };
      return { ...station, id: `m-${randomUUID()}`, manual: true, locked: [], logo: null, homepage: null, ...missingLooks(station), codec: null, popularity: 300, urlKey: urlKey(s.url), search: searchText(station) };
    });
    const added = data.length ? (await this.prisma.radioStation.createMany({ data, skipDuplicates: true })).count : 0;
    await this.settings.set('radioSeeded', [...seeded, ...todo.map((s) => s.callSign)]);
    if (added) this.onDone();
    return added;
  }

  /**
   * Donne leur image et leur site aux stations qui n'en ont pas, et leur nom actuel à celles ajoutées sous l'ancien.
   * N'écrit que les fiches à changer ; un champ corrigé par l'équipe n'est pas touché.
   */
  async dressStations(): Promise<number> {
    const rows = await this.prisma.radioStation.findMany({
      where: { countryCode: 'CA' },
      select: { id: true, manual: true, countryCode: true, callSign: true, name: true, url: true, logo: true, homepage: true, locked: true, province: true, city: true, genres: true, frequency: true, band: true, languages: true },
    });
    let changed = 0;
    for (const row of rows) {
      const data: Record<string, any> = missingLooks(row);
      for (const f of row.locked ?? []) delete data[f];
      const now = row.manual && row.callSign && OLD_NAMES[row.callSign] === row.name ? LOCAL_STATIONS.find((s) => s.callSign === row.callSign) : undefined;
      if (now) {
        Object.assign(data, { name: now.name, city: now.city, genres: now.genres });
        data.search = searchText({ ...row, ...data } as any);
      }
      if (!Object.keys(data).length) continue;
      await this.prisma.radioStation.update({ where: { id: row.id }, data });
      changed++;
    }
    if (changed) this.onDone();
    return changed;
  }

  /** Chaque lundi à 3 h (heure de Montréal). */
  @Cron('0 3 * * 1', { timeZone: 'America/Toronto' })
  async weekly(): Promise<void> {
    if (!this.running) await this.run({ kind: 'all' });
  }

  last(): Promise<SyncResult | null> {
    return this.settings.get<SyncResult>('radioSync');
  }

  /** Demande faite à la main : une station se met à jour pendant la requête, le reste continue en arrière-plan. */
  async request(scope: SyncScope): Promise<{ running: boolean; result: SyncResult | null }> {
    if (this.running) throw new BadRequestException(`Une mise à jour est déjà en cours (${this.running.scope}).`);
    const job = this.run(scope);
    if (scope.kind === 'station') return { running: false, result: await job };
    void job;
    return { running: true, result: null };
  }

  async run(scope: SyncScope): Promise<SyncResult> {
    const startedAt = new Date().toISOString();
    this.running = { scope: label(scope), step: 'Préparation', startedAt };
    const done = { added: 0, updated: 0, offline: 0, official: false };
    let error: string | null = null;
    try {
      await this.apply(scope, done);
    } catch (e: any) {
      error = String(e?.message ?? e).slice(0, 300);
      this.log.warn(`mise à jour (${label(scope)}) : ${error}`);
    }
    const result: SyncResult = { startedAt, finishedAt: new Date().toISOString(), scope: label(scope), ...done, error };
    try { await this.settings.set('radioSync', result); } catch (e: any) { this.log.warn(e?.message); }
    this.running = null;
    this.onDone();
    return result;
  }

  private step(step: string) {
    if (this.running) this.running.step = step;
  }

  private async download(path: string): Promise<RawStation[]> {
    let last = 'aucune réponse';
    for (const mirror of MIRRORS) {
      try {
        const r = await fetch(mirror + path, { headers: HEADERS, signal: AbortSignal.timeout(120_000) });
        if (r.ok) return (await r.json()) as RawStation[];
        last = `réponse ${r.status}`;
      } catch (e: any) { last = e?.message ?? last; }
    }
    throw new Error(`La base des stations ne répond pas (${last}).`);
  }

  /** Les fiches utilisables de la section demandée. Nettoyées page par page : la liste brute du monde entier prendrait beaucoup de mémoire. */
  private async fetchStations(scope: SyncScope): Promise<CleanStation[]> {
    const clean = (raw: RawStation[]) => raw.map(cleanStation).filter((s): s is CleanStation => !!s);
    if (scope.kind === 'station') return clean(await this.download(`/json/stations/byuuid/${encodeURIComponent(scope.value)}`));
    if (scope.kind === 'country') return clean(await this.download(`/json/stations/bycountrycodeexact/${scope.value}?hidebroken=true&limit=100000`));
    if (scope.kind === 'province') return clean(await this.download('/json/stations/bycountrycodeexact/CA?hidebroken=true&limit=100000'));
    const all: CleanStation[] = [];
    for (let page = 0; page < 30; page++) {
      this.step(`Téléchargement (${all.length} stations)`);
      const part = await this.download(`/json/stations?hidebroken=true&order=name&limit=${PAGE}&offset=${page * PAGE}`);
      all.push(...clean(part));
      if (part.length < PAGE) break;
    }
    return all;
  }

  /** La base officielle canadienne ; null si elle n'est pas disponible (les fréquences déjà connues sont alors gardées). */
  private async official(): Promise<Map<string, OfficialStation> | null> {
    if (this.officialMemo && Date.now() - this.officialMemo.at < 12 * 3600_000) return this.officialMemo.map;
    this.step('Fréquences officielles du Canada');
    try {
      const r = await fetch(ISED_URL, { headers: HEADERS, signal: AbortSignal.timeout(180_000) });
      if (!r.ok) throw new Error(`réponse ${r.status}`);
      const zip = Buffer.from(await r.arrayBuffer());
      if (zip.length > 120 * 1024 * 1024) throw new Error('fichier anormalement gros');
      const map = officialStations(zip);
      this.officialMemo = { at: Date.now(), map };
      return map;
    } catch (e: any) {
      this.log.warn(`base officielle indisponible : ${e?.message}`);
      return null;
    }
  }

  private async apply(scope: SyncScope, done: { added: number; updated: number; offline: number; official: boolean }): Promise<void> {
    const needsOfficial = scope.kind !== 'country' || scope.value === 'CA';
    const official = needsOfficial ? await this.official() : null;
    done.official = !!official;

    const section = scope.kind === 'country' ? { countryCode: scope.value }
      : scope.kind === 'province' ? { countryCode: 'CA', province: scope.value }
      : scope.kind === 'genre' ? { genres: { has: scope.value } }
      : scope.kind === 'station' ? { id: scope.value }
      : scope.kind === 'frequencies' ? { countryCode: 'CA' }
      : {};
    const inSection = (s: CleanStation): boolean =>
      scope.kind === 'country' ? s.countryCode === scope.value
      : scope.kind === 'province' ? s.countryCode === 'CA' && s.province === scope.value
      : scope.kind === 'genre' ? s.genres.includes(scope.value)
      : scope.kind === 'station' ? s.id === scope.value
      : true;

    const fields = { id: true, manual: true, offline: true, hidden: true, hash: true, locked: true, urlKey: true } as const;
    const rows = new Map((await this.prisma.radioStation.findMany({ where: section, select: fields })).map((r) => [r.id, r]));

    let fresh: CleanStation[];
    let alive: Set<string> | null = null; // ce que la base communautaire propose encore (null : on ne retire rien)
    if (scope.kind === 'frequencies') {
      if (!official) throw new Error('La base officielle des fréquences ne répond pas.');
      const sources = await this.prisma.radioStation.findMany({ where: { ...section, manual: false }, select: { source: true } });
      fresh = sources.map((r) => r.source as unknown as CleanStation).filter((s) => !!s?.id).map((s) => withOfficial(s, official));
    } else {
      const found = await this.fetchStations(scope);
      this.step('Nettoyage');
      let list = dedupe(found);
      if (official) list = list.map((s) => withOfficial(s, official));
      alive = new Set(list.map((s) => s.id));
      const online = [...rows.values()].filter((r) => !r.manual && !r.offline).length;
      if (scope.kind !== 'station' && alive.size < online * 0.5) throw new Error('Réponse incomplète de la base des stations : rien n’a été changé.');
      fresh = list.filter((s) => inSection(s) || rows.has(s.id));
    }

    // Une station qui entre dans la section (nouvelle ailleurs, ou changée de genre) peut déjà exister.
    const unknown = fresh.filter((s) => !rows.has(s.id)).map((s) => s.id);
    for (const ids of chunks(unknown, 5000)) for (const r of await this.prisma.radioStation.findMany({ where: { id: { in: ids } }, select: fields })) rows.set(r.id, r);

    // La même diffusion déjà au catalogue sous une autre fiche : pas de doublon.
    const taken = new Set<string>();
    for (const keys of chunks(fresh.filter((s) => !rows.has(s.id)).map((s) => urlKey(s.url)), 5000)) {
      for (const r of await this.prisma.radioStation.findMany({ where: { urlKey: { in: keys } }, select: { id: true, urlKey: true, manual: true } })) {
        if (r.manual || !alive || alive.has(r.id)) taken.add(r.urlKey);
      }
    }

    // Sans la base officielle, on ne perd pas les fréquences trouvées la dernière fois.
    if (!official && scope.kind !== 'frequencies') {
      const ids = fresh.filter((s) => s.countryCode === 'CA' && rows.has(s.id)).map((s) => s.id);
      const before = new Map<string, CleanStation>();
      for (const part of chunks(ids, 5000)) for (const r of await this.prisma.radioStation.findMany({ where: { id: { in: part } }, select: { source: true } })) {
        const s = r.source as unknown as CleanStation | null;
        if (s?.callSign) before.set(s.id, s);
      }
      fresh = fresh.map((s) => {
        const old = before.get(s.id);
        return old ? { ...s, band: old.band, frequency: old.frequency, callSign: old.callSign, city: old.city, province: old.province } : s;
      });
    }

    fresh = fresh.map((s) => ({ ...s, ...missingLooks(s) }));

    const add: any[] = [];
    const change: { s: CleanStation; hash: string; locked: string[] }[] = [];
    for (const s of fresh) {
      const row = rows.get(s.id);
      const hash = hashOf(s);
      if (!row) {
        const key = urlKey(s.url);
        if (!inSection(s) || taken.has(key)) continue;
        taken.add(key);
        add.push({ ...s, urlKey: key, search: searchText(s), source: s as any, hash, locked: [] });
      } else if (!row.manual && (row.hash !== hash || (row.offline && scope.kind !== 'frequencies'))) {
        change.push({ s, hash, locked: row.locked });
      }
    }

    this.step(`Enregistrement (${add.length} nouvelles, ${change.length} changées)`);
    for (const data of chunks(add, 1000)) done.added += (await this.prisma.radioStation.createMany({ data, skipDuplicates: true })).count;

    // Les champs corrigés à la main restent tels quels : il faut leurs valeurs pour recalculer le texte de recherche.
    const edited = new Map<string, any>();
    for (const ids of chunks(change.filter((c) => c.locked.length).map((c) => c.s.id), 5000)) {
      for (const r of await this.prisma.radioStation.findMany({ where: { id: { in: ids } } })) edited.set(r.id, r);
    }
    for (const part of chunks(change, 100)) {
      await this.prisma.$transaction(part.map(({ s, hash, locked }) => {
        const kept = edited.get(s.id);
        const data: any = { ...s };
        delete data.id;
        for (const f of locked) delete data[f];
        const shown = { ...s, ...Object.fromEntries(locked.map((f) => [f, kept?.[f]])) } as CleanStation;
        return this.prisma.radioStation.update({
          where: { id: s.id },
          data: { ...data, urlKey: urlKey(shown.url), search: searchText(shown), source: s as any, hash, ...(scope.kind === 'frequencies' ? {} : { offline: false }) },
        });
      }));
      done.updated += part.length;
    }

    if (!alive) return;
    // Retirées de la base communautaire ou en panne : mises de côté (pas effacées, elles reviennent si elles reprennent).
    const gone = [...rows.values()]
      .filter((r) => !r.manual && !r.offline && !alive!.has(r.id) && !r.locked.includes('url') && !(scope.kind !== 'all' && r.locked.some((f) => f === 'countryCode' || f === 'province' || f === 'genres')))
      .map((r) => r.id);
    for (const ids of chunks(gone, 5000)) done.offline += (await this.prisma.radioStation.updateMany({ where: { id: { in: ids } }, data: { offline: true } })).count;
  }
}

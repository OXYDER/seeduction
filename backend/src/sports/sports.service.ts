import { BugPayload, LOGO_B64_MAX, bugBody, bugPayload, pickDelayed } from '../common/utils/live-bug';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { MAX_SOUND_BYTES, detectAudio } from '../common/utils/audio-file';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { Game, Summary, inLiveWindow, normalizeGame, summarize } from '../common/utils/nhl';
import { TeamRecord, recordOf } from '../common/utils/picks';
import { NotificationsService, prefAllows } from '../notifications/notifications.service';
import { broadcastFor, remindAt } from '../common/utils/hockey-app';
import { LiveService } from '../live/live.service';
import { DEFAULT_GOAL_BONUS, GoalBonusConfig, GoalBonusService, normalizeGoalBonus } from './goal-bonus.service';

const KEY = 'sports';
const API = 'https://api-web.nhle.com/v1';
const SCHEDULE_TTL = 15 * 60_000;
const SCHEDULE_TTL_GAME = 60_000;
const SCORE_TTL = 5_000;
const RESULT_TTL = 4_000;
const TIMEOUT_MS = 8_000;

/** Avant-match : avertir les membres quelques minutes avant la mise au jeu (lien vers « Canadiens en direct »). */
export interface PreGameConfig { enabled: boolean; minutes: number }
export const DEFAULT_PRE_GAME: PreGameConfig = { enabled: true, minutes: 15 };
export interface SportsConfig { enabled: boolean; team: string; goalBonus: GoalBonusConfig; preGame: PreGameConfig }

export function normalizePreGame(raw: any, previous: PreGameConfig = DEFAULT_PRE_GAME): PreGameConfig {
  const r = raw && typeof raw === 'object' ? raw : {};
  const n = Number(r.minutes);
  return { enabled: typeof r.enabled === 'boolean' ? r.enabled : previous.enabled, minutes: r.minutes !== undefined && r.minutes !== '' && Number.isFinite(n) ? Math.min(120, Math.max(0, Math.round(n))) : previous.minutes };
}
export interface Actor { userId: string; username: string }
export interface GoalSound { file: string; name: string; mime: string; at: string }

/** Corne de but fournie avec le site (backend/assets/goal-horn.mp3) : jouée tant que l'administration n'a pas téléversé un autre son ou choisi la sirène synthétisée. */
const DEFAULT_SOUND_FILE = '__default';
const DEFAULT_SOUND: GoalSound = { file: DEFAULT_SOUND_FILE, name: 'Corne de but du Canadien (fournie avec le site)', mime: 'audio/mpeg', at: 'defaut-1' };
const DEFAULT_SOUND_PATH = path.join(process.cwd(), 'assets', 'goal-horn.mp3');

const SOUND_KEY = 'sportsGoalSound';
const SOUND_DIR = process.env.SOUND_STORAGE_DIR ?? path.join(process.env.COVER_STORAGE_DIR ?? './storage/covers', 'sounds');
export const TEAMS: Record<string, string> = { MTL: 'Canadiens de Montréal' };

export function normalizeSportsConfig(raw: any, previous?: SportsConfig): SportsConfig {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: r.enabled === undefined ? previous?.enabled ?? true : r.enabled === true,
    team: typeof r.team === 'string' && TEAMS[r.team] ? r.team : previous?.team ?? 'MTL',
    goalBonus: normalizeGoalBonus(r.goalBonus, previous?.goalBonus ?? DEFAULT_GOAL_BONUS),
    preGame: normalizePreGame(r.preGame, previous?.preGame ?? DEFAULT_PRE_GAME),
  };
}

/**
 * Score des Canadiens de Montréal à chaque match, d'après l'API publique de la LNH (gratuite, sans clé). Deux niveaux de cache : le calendrier du club
 * (rafraîchi chaque minute autour d'un match, sinon tous les quarts d'heure) et le tableau des scores du jour (toutes les 15 secondes pendant un match).
 * Si la LNH ne répond pas, la dernière réponse connue est servie (« périmée ») plutôt qu'une erreur.
 */
/** Abréviations des équipes de la LNH (logos servis par le site). */
const NHL_TEAMS = new Set(['ANA', 'ARI', 'BOS', 'BUF', 'CAR', 'CBJ', 'CGY', 'CHI', 'COL', 'DAL', 'DET', 'EDM', 'FLA', 'LAK', 'MIN', 'MTL', 'NJD', 'NSH', 'NYI', 'NYR', 'OTT', 'PHI', 'PIT', 'SEA', 'SJS', 'STL', 'TBL', 'TOR', 'UTA', 'VAN', 'VGK', 'WPG', 'WSH']);

@Injectable()
export class SportsService {
  private readonly logger = new Logger(SportsService.name);
  private schedule: { at: number; team: string; games: Game[] } | null = null;
  private scores = new Map<string, { at: number; raw: any[] }>();
  private result: { at: number; team: string; payload: any } | null = null;
  private inflight: Promise<any> | null = null;
  /** Moment où le tableau des scores en direct a été lu (le chrono du match est exact à cet instant). */
  private liveAt = 0;
  private logos = new Map<string, { at: number; svg: string }>();
  private league = new Map<string, { at: number; games: Game[] }>();
  /** Dernière réponse de la LNH (pour la santé du site). */
  readonly nhl = { lastOkAt: null as number | null, lastErrorAt: null as number | null, lastError: null as string | null };
  private standingsCache: { at: number; map: Map<string, TeamRecord> } | null = null;

  constructor(private settings: SettingsService, private audit: AuditService, private goals: GoalBonusService, private notifications: NotificationsService, private live: LiveService) {}

  async config(): Promise<SportsConfig> { return normalizeSportsConfig(await this.settings.get(KEY)); }

  // ------------------------------------------------------------------ son de but (téléversé par un administrateur)

  /** Le son de but en vigueur : celui téléversé par l'administration, sinon la corne fournie ; null si l'administration a choisi la sirène synthétisée. */
  async goalSound(): Promise<GoalSound | null> {
    const v = (await this.settings.get(SOUND_KEY)) as (GoalSound & { synth?: boolean }) | null;
    if (v?.synth === true) return null;
    if (v && typeof v.file === 'string' && /^[a-f0-9-]+\.(mp3|ogg|wav)$/i.test(v.file)) return v;
    return DEFAULT_SOUND;
  }

  /** Le son téléversé par l'administration (null : la corne fournie ou la sirène est utilisée). */
  private async uploadedSound(): Promise<GoalSound | null> {
    const s = await this.goalSound();
    return s && s.file !== DEFAULT_SOUND_FILE ? s : null;
  }

  async goalSoundInfo(): Promise<{ name: string; url: string | null; custom: boolean; mode: 'custom' | 'default' | 'synth' }> {
    const s = await this.goalSound();
    if (!s) return { name: 'Sirène synthétisée', url: null, custom: false, mode: 'synth' };
    return { name: s.name, url: await this.goalSoundUrl(), custom: s.file !== DEFAULT_SOUND_FILE, mode: s.file === DEFAULT_SOUND_FILE ? 'default' : 'custom' };
  }

  /** Adresse du son de but personnalisé (null : le navigateur joue la sirène de secours). Le numéro de version évite qu'un ancien son reste en cache. */
  async goalSoundUrl(): Promise<string | null> {
    const s = await this.goalSound();
    return s ? `/api/sports/goal-sound?v=${encodeURIComponent(s.at)}` : null;
  }

  async readGoalSound(): Promise<{ data: Buffer; mime: string } | null> {
    const s = await this.goalSound();
    if (!s) return null;
    try { return { data: await fs.readFile(s.file === DEFAULT_SOUND_FILE ? DEFAULT_SOUND_PATH : path.join(SOUND_DIR, s.file)), mime: s.mime }; } catch { return null; }
  }

  /** Remplace le son de but : 800 Ko au plus, type vérifié sur le contenu (MP3, OGG ou WAV). */
  async saveGoalSound(actor: Actor, file: { buffer: Buffer; originalname?: string; size: number } | undefined, ip?: string | null) {
    if (!file?.buffer?.length) throw new BadRequestException('Aucun fichier reçu');
    if (file.size > MAX_SOUND_BYTES) throw new BadRequestException('Fichier trop lourd : 800 Ko au maximum (un son de quelques secondes suffit)');
    const kind = detectAudio(file.buffer);
    if (!kind) throw new BadRequestException('Format non reconnu : utilise un fichier MP3, OGG ou WAV');
    await fs.mkdir(SOUND_DIR, { recursive: true });
    const previous = await this.uploadedSound();
    const name = `${randomUUID()}.${kind.ext}`;
    await fs.writeFile(path.join(SOUND_DIR, name), file.buffer);
    const value: GoalSound = { file: name, name: String(file.originalname ?? `son.${kind.ext}`).slice(0, 80), mime: kind.mime, at: new Date().toISOString() };
    await this.settings.set(SOUND_KEY, value);
    if (previous) await fs.unlink(path.join(SOUND_DIR, previous.file)).catch(() => undefined);
    await this.audit.log(actor.userId, 'SPORTS_GOAL_SOUND', { name: value.name, bytes: file.size }, ip);
    return this.goalSoundInfo();
  }

  /** Retire le son téléversé : la corne fournie avec le site revient. */
  async removeGoalSound(actor: Actor, ip?: string | null) {
    const previous = await this.uploadedSound();
    await this.settings.set(SOUND_KEY, null);
    if (previous) await fs.unlink(path.join(SOUND_DIR, previous.file)).catch(() => undefined);
    await this.audit.log(actor.userId, 'SPORTS_GOAL_SOUND', { removed: true }, ip);
    return this.goalSoundInfo();
  }

  /** Choisit la sirène synthétisée du navigateur plutôt qu'un fichier. */
  async useSynthSound(actor: Actor, ip?: string | null) {
    const previous = await this.uploadedSound();
    await this.settings.set(SOUND_KEY, { synth: true });
    if (previous) await fs.unlink(path.join(SOUND_DIR, previous.file)).catch(() => undefined);
    await this.audit.log(actor.userId, 'SPORTS_GOAL_SOUND', { synth: true }, ip);
    return this.goalSoundInfo();
  }

  async saveConfig(actor: Actor, body: any, ip?: string | null) {
    const before = await this.config();
    const next = normalizeSportsConfig(body ?? {}, before);
    await this.settings.set(KEY, next);
    this.result = null;
    await this.audit.log(actor.userId, 'SPORTS_CONFIG', next as any, ip);
    return next;
  }

  private async getJson(url: string): Promise<any> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Seeduction/1.0 (score des Canadiens)', Accept: 'application/json' } });
      if (!r.ok) throw new Error(`LNH : réponse ${r.status}`);
      return await r.json();
    } finally { clearTimeout(timer); }
  }

  /** Logo d'une équipe de la LNH (SVG en couleurs), gardé en mémoire : les membres ne contactent jamais la LNH directement. */
  async logo(abbrev: string): Promise<string | null> {
    if (!NHL_TEAMS.has(abbrev)) return null; // pas de requête vers la LNH pour une abréviation inventée
    const hit = this.logos.get(abbrev);
    if (hit && Date.now() - hit.at < 7 * 86400_000) return hit.svg;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(`https://assets.nhle.com/logos/nhl/svg/${abbrev}_light.svg`, { signal: ctrl.signal, headers: { 'User-Agent': 'Seeduction/1.0 (score des Canadiens)' } });
      if (!r.ok) throw new Error(`LNH : réponse ${r.status}`);
      const svg = await r.text();
      if (!svg.trimStart().startsWith('<svg') && !svg.trimStart().startsWith('<?xml')) throw new Error('logo invalide');
      if (this.logos.size > 80) this.logos.clear();
      this.logos.set(abbrev, { at: Date.now(), svg });
      return svg;
    } catch (e) {
      this.logger.warn(`Logo ${abbrev} indisponible : ${(e as Error).message}`);
      return hit?.svg ?? null;
    } finally { clearTimeout(timer); }
  }

  private async loadSchedule(team: string, now: Date): Promise<Game[]> {
    const ttl = this.schedule && inLiveWindow(this.schedule.games, now) ? SCHEDULE_TTL_GAME : SCHEDULE_TTL;
    if (this.schedule && this.schedule.team === team && now.getTime() - this.schedule.at < ttl) return this.schedule.games;
    const data = await this.getJson(`${API}/club-schedule-season/${team}/now`);
    const games = (data.games ?? []).map((g: any) => normalizeGame(g, team));
    this.schedule = { at: now.getTime(), team, games };
    return games;
  }

  /** Pendant un match : le tableau des scores du jour donne le score, la période et le chrono à la seconde près. */
  private async overlayLive(team: string, games: Game[], now: Date): Promise<Game[]> {
    if (!inLiveWindow(games, now)) return games;
    const t = now.getTime();
    const dates = [...new Set(games.filter((g) => { const s = new Date(g.startUtc).getTime(); return g.state !== 'PPD' && t >= s - 1800_000 && t <= s + 5 * 3600_000; }).map((g) => g.date))];
    const byId = new Map<number, any>();
    for (const date of dates) {
      let c = this.scores.get(date);
      if (!c || t - c.at > SCORE_TTL) {
        try { c = { at: t, raw: (await this.getJson(`${API}/score/${date}`)).games ?? [] }; this.scores.set(date, c); }
        catch (e: any) { this.logger.debug(`Scores en direct indisponibles (${e?.message ?? e})`); }
      }
      for (const g of c?.raw ?? []) byId.set(Number(g.id), g);
      if (c) this.liveAt = Math.max(this.liveAt, c.at);
    }
    return games.map((g) => {
      const live = byId.get(g.id);
      if (!live) return g;
      const n = normalizeGame(live, team);
      return { ...n, venue: n.venue ?? g.venue, tv: n.tv.length ? n.tv : g.tv, kind: n.kind === 'AUTRE' ? g.kind : n.kind };
    });
  }

  /**
   * Tous les matchs de la ligue pour la semaine qui commence le jour `from` (AAAA-MM-JJ, heure de l'Est), pour les pronostics. En cache (30 secondes quand un match
   * est en cours, sinon 5 minutes) ; si la LNH ne répond pas, la dernière réponse connue est servie, ou une liste vide.
   */
  async leagueGames(from: string): Promise<Game[]> {
    const hit = this.league.get(from);
    const busy = hit?.games.some((g) => g.state === 'LIVE' || g.state === 'PRE');
    if (hit && Date.now() - hit.at < (busy ? 30_000 : 5 * 60_000)) return hit.games;
    try {
      const data = await this.getJson(`${API}/schedule/${from}`);
      const games: Game[] = (data.gameWeek ?? []).flatMap((d: any) => (d.games ?? []).map((g: any) => normalizeGame({ ...g, gameDate: d.date }, '')));
      if (this.league.size > 12) this.league.clear();
      this.league.set(from, { at: Date.now(), games });
      this.nhl.lastOkAt = Date.now();
      return games;
    } catch (e) {
      this.logger.warn(`Calendrier de la LNH indisponible : ${(e as Error).message}`);
      this.nhl.lastErrorAt = Date.now(); this.nhl.lastError = String((e as Error).message).slice(0, 200);
      return hit?.games ?? [];
    }
  }

  /** Fiche de chaque équipe (victoires, défaites, derniers matchs) d'après le classement de la LNH, gardée une heure. Vide si la LNH ne répond pas. */
  async standings(): Promise<Map<string, TeamRecord>> {
    if (this.standingsCache && Date.now() - this.standingsCache.at < 3600_000) return this.standingsCache.map;
    try {
      const data = await this.getJson(`${API}/standings/now`);
      const map = new Map<string, TeamRecord>();
      for (const t of data.standings ?? []) {
        const rec = recordOf(t);
        const abbrev = t?.teamAbbrev?.default;
        if (rec && typeof abbrev === 'string') map.set(abbrev, rec);
      }
      this.standingsCache = { at: Date.now(), map };
      return map;
    } catch (e) {
      this.logger.warn(`Classement de la LNH indisponible : ${(e as Error).message}`);
      return this.standingsCache?.map ?? new Map();
    }
  }

  /** Tous les matchs de la saison du club (calendrier en cache), pour les jeux. Liste vide si la LNH est injoignable. */
  async seasonGames(): Promise<Game[]> {
    const cfg = await this.config();
    try { return await this.loadSchedule(cfg.team, new Date()); } catch { return this.schedule?.games ?? []; }
  }

  /**
   * Pendant un match, le serveur lit lui-même le tableau des scores toutes les 10 secondes : un but est ainsi repéré (et récompensé) même si
   * aucun membre n'a la pastille ouverte, et le score de départ est connu avant la mise au jeu.
   */
  @Interval(10_000)
  async watch() {
    try {
      const cfg = await this.config();
      if (!cfg.enabled || !cfg.goalBonus.enabled) return;
      if (!this.schedule) { await this.canadiens(); return; } // premier chargement du calendrier
      if (!inLiveWindow(this.schedule.games, new Date())) return;
      await this.canadiens();
    } catch { /* la prochaine lecture réessaiera */ }
  }

  /**
   * Avant-match : quelques minutes avant la mise au jeu d'un match du Canadien (calendrier de la LNH), tous les membres reçoivent une notification avec le lien vers
   * « Canadiens en direct » (catégorie « Avant-match du Canadien » : chaque membre peut la couper). Une seule fois par match, et pas quand une diffusion du calendrier
   * du site commence au même moment (son propre avis prévient déjà les membres). Réglable dans Admin > Événements (délai, ou coupé).
   */
  @Interval(30_000)
  async preGame() {
    try {
      const cfg = await this.config();
      if (!cfg.enabled || !cfg.preGame.enabled || cfg.preGame.minutes <= 0) return;
      const games = this.schedule?.games ?? (await this.seasonGames());
      const now = Date.now(), limit = now + cfg.preGame.minutes * 60_000;
      const due = games.filter((g) => (g.state === 'FUT' || g.state === 'PRE') && new Date(g.startUtc).getTime() > now && new Date(g.startUtc).getTime() <= limit);
      if (due.length === 0) return;
      const sent = new Set<string>(((await this.settings.get('sportsPreGameSent')) as string[] | null) ?? []);
      const fresh = due.filter((g) => !sent.has(String(g.id)));
      if (fresh.length === 0) return;
      // On note d'abord : mieux vaut manquer un avis que le répéter toutes les 30 secondes si l'envoi échoue.
      for (const g of fresh) sent.add(String(g.id));
      await this.settings.set('sportsPreGameSent', [...sent].slice(-60));
      for (const g of fresh) {
        const start = new Date(g.startUtc);
        if (await this.live.hasBroadcastNear(start)) continue;
        const opp = g.side === 'home' ? g.away : g.home;
        const mins = Math.max(1, Math.round((start.getTime() - now) / 60_000));
        await this.notifications.notifyAll({
          type: 'ANNOUNCEMENT', category: 'prematch',
          title: `🏒 Canadiens ${g.side === 'home' ? 'contre' : 'à'} ${opp.name} : mise au jeu dans ${mins} min`,
          body: 'Clique pour regarder le match en direct.', link: '/canadiens-en-direct',
        });
      }
    } catch (e) { this.logger.warn(`Avant-match : ${(e as Error).message}`); }
  }

  private bugHistory: { at: number; p: BugPayload }[] = [];
  private logoPngs = new Map<string, { at: number; b64: string }>();

  /** Logo d'une équipe en PNG (fond transparent) encodé en base64, pour l'incrustation dans la vidéo, assez léger pour la limite du relais. Gardé en mémoire une semaine. */
  async logoPng(abbrev: string): Promise<string | null> {
    const hit = this.logoPngs.get(abbrev);
    if (hit && Date.now() - hit.at < 7 * 86400_000) return hit.b64;
    try {
      const svg = await this.logo(abbrev);
      if (!svg) return hit?.b64 ?? null;
      const m: any = await import('sharp');
      const sharp = m.default ?? m;
      // Le relais l'affiche en 86 × 58 : on part de 96 × 64 et on réduit les couleurs, puis la taille, tant que le logo est trop lourd.
      let b64 = '';
      for (const [w, h, colours] of [[96, 64, 128], [96, 64, 48], [96, 64, 16], [72, 48, 16], [48, 32, 8]]) {
        const png: Buffer = await sharp(Buffer.from(svg), { density: 300 }).resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9, palette: true, colours }).toBuffer();
        b64 = png.toString('base64');
        if (b64.length <= LOGO_B64_MAX) break;
      }
      if (this.logoPngs.size > 80) this.logoPngs.clear();
      this.logoPngs.set(abbrev, { at: Date.now(), b64 });
      return b64;
    } catch (e) {
      this.logger.debug(`Logo PNG ${abbrev} : ${(e as Error).message}`);
      return hit?.b64 ?? null;
    }
  }

  /**
   * Logo incrusté dans la vidéo (mode « tout convertir » du direct) : toutes les 5 secondes, on envoie au relais le pointage et le temps restant à écrire dans l'image,
   * avec le retard réglé dans Admin > Direct pour qu'ils correspondent à ce que la télé montre. Sans ce mode, rien n'est envoyé.
   */
  @Interval(5_000)
  async pushBug() {
    try {
      const target = await this.live.bugTarget();
      if (!target) { this.bugHistory = []; return; }
      const test = this.live.bugTest();
      if (test) {
        await this.live.sendBug(bugBody(
          { state: 'live', score: '2 – 1', mine: 'MTL', opp: 'BOS', period: '2e', remaining: Math.max(0, 754 - test.elapsed), running: true, intermission: false, cheer: true, outcome: '', age: 0 },
          { mineLogo: await this.logoPng('MTL'), oppLogo: await this.logoPng('BOS') },
        ));
        return;
      }
      const c: any = await this.canadiens();
      const now = Date.now();
      const age = c?.clockAt && c?.serverNow ? Math.max(0, (Date.parse(c.serverNow) - Date.parse(c.clockAt)) / 1000) : 0;
      this.bugHistory = [...this.bugHistory, { at: now, p: bugPayload(c?.featured ?? null, age) }].filter((h) => now - h.at < 200_000);
      const pick = pickDelayed(this.bugHistory, now, target.delay * 1000);
      if (!pick) return;
      // Les logos des deux équipes (PNG) accompagnent chaque envoi : le relais ne réécrit que ceux qui changent.
      const logos = pick.p.state === 'none' ? {} : { mineLogo: await this.logoPng(pick.p.mine), oppLogo: await this.logoPng(pick.p.opp) };
      await this.live.sendBug(bugBody({ ...pick.p, age: pick.p.age + (now - pick.at) / 1000 }, logos));
    } catch (e) { this.logger.debug(`Logo du direct : ${(e as Error).message}`); }
  }

  private appLive: { at: number; value: Awaited<ReturnType<SportsService['appBroadcast']>> } | null = null;

  /** L'état du direct et les diffusions prévues, communs à tous les membres : recalculés au plus toutes les 5 secondes. */
  private async appBroadcast(now: Date) {
    const [live, notify, slots] = await Promise.all([this.live.forMembers(), this.live.config(), this.live.broadcasts(new Date(now.getTime() - 6 * 3600_000), new Date(now.getTime() + 45 * 86400_000))]);
    return {
      slots,
      broadcastMinutes: notify.notifyMinutes,
      state: { live: live.live, title: live.title, playbackUrl: live.playbackUrl },
    };
  }

  /**
   * « Hockey » dans Seeduction TV : le match du moment (score, période, chrono), les prochains matchs et les résultats, l'état du direct du site,
   * et pour chaque match à venir l'heure du rappel d'après les réglages du site et les préférences du membre.
   */
  async appData(userId: string, now = new Date()) {
    const cfg = await this.config();
    if (!cfg.enabled) return { enabled: false };
    if (!this.appLive || now.getTime() - this.appLive.at >= 5_000) this.appLive = { at: now.getTime(), value: await this.appBroadcast(now) };
    const { slots, broadcastMinutes, state } = this.appLive.value;
    const [summary, games, prefs] = await Promise.all([this.canadiens() as Promise<any>, this.seasonGames(), this.notifications.prefsOf(userId)]);
    const rules = { allowed: prefAllows(prefs, 'prematch'), broadcastMinutes, preGameMinutes: cfg.preGame.enabled ? cfg.preGame.minutes : 0 };
    const dress = (g: Game) => {
      const start = new Date(g.startUtc).getTime();
      const coming = g.state === 'FUT' || g.state === 'PRE';
      const b = g.state === 'PPD' || g.state === 'FINAL' ? null : broadcastFor(start, slots);
      const remind = coming ? remindAt(start, b, rules) : null;
      return { ...g, broadcast: !!b, broadcastStart: b ? new Date(b.start).toISOString() : null, remindAt: remind ? new Date(remind).toISOString() : null };
    };
    const sorted = [...games].sort((a, b) => a.startUtc.localeCompare(b.startUtc));
    return {
      enabled: true,
      team: { abbrev: cfg.team, name: TEAMS[cfg.team] },
      available: summary.available !== false,
      featured: summary.featured ? dress(summary.featured) : null,
      upcoming: sorted.filter((g) => (g.state === 'FUT' || g.state === 'PRE' || g.state === 'PPD') && new Date(g.startUtc).getTime() > now.getTime() - 6 * 3600_000).slice(0, 25).map(dress),
      past: sorted.filter((g) => g.state === 'FINAL').slice(-40).reverse().map(dress),
      remindersAllowed: rules.allowed,
      direct: state,
      clockAt: summary.clockAt ?? null,
      serverNow: new Date().toISOString(),
    };
  }

  async canadiens() {
    const cfg = await this.config();
    if (!cfg.enabled) return { enabled: false };
    const now = new Date();
    if (this.result && this.result.team === cfg.team && now.getTime() - this.result.at < RESULT_TTL) return { ...this.result.payload, serverNow: now.toISOString() };
    if (!this.inflight) {
      this.inflight = (async () => {
        try {
          const games = await this.overlayLive(cfg.team, await this.loadSchedule(cfg.team, now), now);
          const summary: Summary = summarize(games, now);
          this.goals.observe(summary.live, cfg.goalBonus, TEAMS[cfg.team]);
          const payload = { enabled: true, available: true, stale: false, team: { abbrev: cfg.team, name: TEAMS[cfg.team] }, ...summary, updatedAt: now.toISOString(), clockAt: new Date(this.liveAt || now.getTime()).toISOString() };
          this.result = { at: now.getTime(), team: cfg.team, payload };
          return { ...payload, serverNow: new Date().toISOString() };
        } catch (e: any) {
          this.logger.warn(`LNH injoignable : ${e?.message ?? e}`);
          return this.result ? { ...this.result.payload, stale: true } : { enabled: true, available: false };
        } finally { this.inflight = null; }
      })();
    }
    return this.inflight;
  }
}

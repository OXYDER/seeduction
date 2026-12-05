import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../common/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { jobMonitor } from '../common/utils/job-monitor';
import { DEFAULT_INTERACTIONS, InteractionConfig, normalizeInteractions } from '../common/utils/live-room';
import {
  activeAt, dueReminders, LiveConfig, normalizeLiveConfig, occurrencesBetween, Repeat, slotColor, slotImage, SlotLike, upcoming, validStreamUrl, zonedParts, zonedToUtc,
} from '../common/utils/live-schedule';

const KEY = 'liveRelay';
const PUSH_EVERY_MS = 60_000;
/** Durée de vie d'un jeton « Ouvrir dans le lecteur Seeduction » (le clic ouvre le logiciel en quelques secondes). */
const PLAYER_TOKEN_TTL_MS = 2 * 60_000;

export interface RelayStatus {
  /** Dernier envoi au relais. */
  lastPushAt: string | null;
  lastOk: boolean | null;
  lastError: string | null;
  /** Ce que le relais a reçu : un flux (nom) ou « rien ». */
  pushed: string | null;
}

/**
 * Directs planifiés (Admin > Direct) : le membre de l'équipe enregistre ses flux (adresses de son Dispatcharr) et un calendrier ;
 * toutes les 20 secondes, le site calcule le flux qui doit être diffusé et le communique au serveur relais, qui le publie sous une seule adresse.
 * Les adresses des flux ne sont jamais montrées aux membres : ils ne reçoivent que l'adresse publique du relais, et seulement pendant une diffusion.
 */
@Injectable()
export class LiveService {
  private readonly log = new Logger(LiveService.name);
  private lastKey: string | null = null;
  private lastPushAt = 0;
  private status: RelayStatus = { lastPushAt: null, lastOk: null, lastError: null, pushed: null };
  private busy = false;
  /** Jetons à usage unique remis au lecteur desktop (seeduction://live/<jeton>) : il n'a pas de session web. */
  private playerTokens = new Map<string, number>();

  /** Diffusions dont les membres ont déjà été prévenus (clé créneau + début) : gardées en réglage pour ne pas répéter l'avis après un redémarrage. */
  private reminded: Set<string> | null = null;

  constructor(private prisma: PrismaService, private settings: SettingsService, private notifications: NotificationsService) {}

  // ── Réglages du relais ──────────────────────────────────────────────────────

  async config(): Promise<LiveConfig> { return normalizeLiveConfig(await this.settings.get(KEY)); }

  async saveConfig(raw: any): Promise<LiveConfig> {
    const next = normalizeLiveConfig(raw, await this.config());
    if (next.enabled && (!next.controlUrl || !next.secret)) throw new BadRequestException('Pour activer les directs, renseigne l\'adresse de contrôle du relais et son secret.');
    await this.settings.set(KEY, next);
    this.lastKey = null; // on renvoie l'état au relais tout de suite
    void this.sync().catch(() => undefined);
    return next;
  }

  /** Version sans le secret, pour le navigateur. */
  publicConfig(c: LiveConfig) {
    const { secret, ...rest } = c;
    return { ...rest, secretSet: !!secret };
  }

  // ── Interactions (chat, réactions) ──────────────────────────────────────────

  async interactions(): Promise<InteractionConfig> { return normalizeInteractions(await this.settings.get('liveInteractions'), DEFAULT_INTERACTIONS); }

  async saveInteractions(raw: any): Promise<InteractionConfig> {
    const next = normalizeInteractions(raw, await this.interactions());
    await this.settings.set('liveInteractions', next);
    return next;
  }

  // ── Flux ───────────────────────────────────────────────────────────────────

  streams() { return this.prisma.liveStream.findMany({ orderBy: { createdAt: 'asc' } }); }

  private streamData(body: any, partial = false) {
    const data: any = {};
    if (!partial || body?.name !== undefined) {
      const name = String(body?.name ?? '').trim();
      if (!name || name.length > 80) throw new BadRequestException('Donne un nom au flux (80 caractères au plus).');
      data.name = name;
    }
    if (!partial || body?.url !== undefined) {
      if (!validStreamUrl(body?.url)) throw new BadRequestException('Adresse de flux invalide : elle doit commencer par http://, https://, rtmp://, rtsp://, srt:// ou udp://, sans espace ni guillemet.');
      data.url = String(body.url).trim();
    }
    if (body?.description !== undefined) data.description = body.description ? String(body.description).trim().slice(0, 500) || null : null;
    const poster = slotImage(body?.posterUrl);
    if (poster !== undefined) data.posterUrl = poster;
    const c = slotColor(body?.color);
    if (c !== undefined) data.color = c;
    if (body?.enabled !== undefined) data.enabled = !!body.enabled;
    return data;
  }

  async createStream(body: any) {
    const row = await this.prisma.liveStream.create({ data: this.streamData(body) });
    this.lastKey = null;
    return row;
  }

  async updateStream(id: string, body: any) {
    await this.mustStream(id);
    const row = await this.prisma.liveStream.update({ where: { id }, data: this.streamData(body, true) });
    this.lastKey = null;
    return row;
  }

  async deleteStream(id: string) {
    await this.mustStream(id);
    await this.prisma.liveStream.delete({ where: { id } }); // ses créneaux partent avec lui
    this.lastKey = null;
  }

  private async mustStream(id: string) {
    const s = await this.prisma.liveStream.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Flux introuvable');
    return s;
  }

  // ── Calendrier ──────────────────────────────────────────────────────────────

  slots() { return this.prisma.liveSlot.findMany({ orderBy: { startsAt: 'asc' }, include: { stream: { select: { id: true, name: true } } } }); }

  private async slotData(body: any, partial = false) {
    const data: any = {};
    if (!partial || body?.streamId !== undefined) {
      await this.mustStream(String(body?.streamId ?? ''));
      data.streamId = String(body.streamId);
    }
    if (!partial || body?.startsAt !== undefined) {
      const d = new Date(body?.startsAt);
      if (!Number.isFinite(d.getTime())) throw new BadRequestException('Date et heure de début invalides.');
      data.startsAt = d;
    }
    if (!partial || body?.durationMin !== undefined) {
      const n = Math.floor(Number(body?.durationMin));
      if (!Number.isFinite(n) || n < 5 || n > 1440) throw new BadRequestException('La durée doit être de 5 minutes à 24 heures.');
      data.durationMin = n;
    }
    if (!partial || body?.repeat !== undefined) {
      if (!['NONE', 'DAILY', 'WEEKLY'].includes(body?.repeat ?? 'NONE')) throw new BadRequestException('Répétition invalide.');
      data.repeat = body?.repeat ?? 'NONE';
    }
    if (body?.repeatUntil !== undefined) {
      if (body.repeatUntil === null || body.repeatUntil === '') data.repeatUntil = null;
      else {
        const d = new Date(body.repeatUntil);
        if (!Number.isFinite(d.getTime())) throw new BadRequestException('Date de fin de répétition invalide.');
        data.repeatUntil = d;
      }
    }
    if (body?.title !== undefined) data.title = body.title ? String(body.title).trim().slice(0, 120) || null : null;
    if (body?.enabled !== undefined) data.enabled = !!body.enabled;
    return data;
  }

  async createSlot(body: any) {
    const row = await this.prisma.liveSlot.create({ data: await this.slotData(body) });
    this.lastKey = null;
    return row;
  }

  async updateSlot(id: string, body: any) {
    if (!(await this.prisma.liveSlot.findUnique({ where: { id } }))) throw new NotFoundException('Créneau introuvable');
    const row = await this.prisma.liveSlot.update({ where: { id }, data: await this.slotData(body, true) });
    this.lastKey = null;
    return row;
  }

  async deleteSlot(id: string) {
    if (!(await this.prisma.liveSlot.findUnique({ where: { id } }))) throw new NotFoundException('Créneau introuvable');
    await this.prisma.liveSlot.delete({ where: { id } });
    this.lastKey = null;
  }

  private slotLikes(rows: any[]): SlotLike[] {
    return rows.map((r) => ({ id: r.id, streamId: r.streamId, title: r.title, startsAt: r.startsAt, durationMin: r.durationMin, repeat: r.repeat as Repeat, repeatUntil: r.repeatUntil, enabled: r.enabled }));
  }

  /** Ce qui est diffusé à cet instant : le créneau en cours et son flux (null si rien, si le flux est désactivé ou si les directs sont arrêtés). */
  async current(now = new Date()) {
    const cfg = await this.config();
    const [rows, streams] = await Promise.all([this.prisma.liveSlot.findMany(), this.prisma.liveStream.findMany()]);
    const occ = activeAt(this.slotLikes(rows), now, cfg.timezone);
    const stream = occ ? streams.find((s) => s.id === occ.slot.streamId) ?? null : null;
    return { cfg, occ, stream: stream && stream.enabled ? stream : null, streams };
  }

  // ── Page d'administration ───────────────────────────────────────────────────

  async overview() {
    const now = new Date();
    const cfg = await this.config();
    const [rows, streams] = await Promise.all([this.slots(), this.streams()]);
    const occ = activeAt(this.slotLikes(rows), now, cfg.timezone);
    const names = new Map(streams.map((s) => [s.id, s.name]));
    return {
      config: this.publicConfig(cfg),
      interactions: await this.interactions(),
      streams,
      slots: rows,
      now: occ ? { slotId: occ.slot.id, streamId: occ.slot.streamId, streamName: names.get(occ.slot.streamId) ?? '?', title: occ.slot.title ?? null, start: occ.start, end: occ.end } : null,
      next: upcoming(this.slotLikes(rows), now, 14, 12, cfg.timezone).map((o) => ({ slotId: o.slot.id, streamName: names.get(o.slot.streamId) ?? '?', title: o.slot.title ?? null, start: o.start, end: o.end })),
      relay: this.status,
      bug: this.bugStatus,
    };
  }

  // ── Côté membres ────────────────────────────────────────────────────────────

  /**
   * Ce que voit un membre : la diffusion en cours (avec l'adresse du relais), la dernière terminée, les prochaines et le calendrier,
   * plus les réglages d'affichage de la page. Jamais l'adresse d'un flux source.
   */
  async forMembers() {
    const now = new Date();
    const { cfg, occ, stream } = await this.current(now);
    const page = cfg.page;
    const [rows, streams] = await Promise.all([this.prisma.liveSlot.findMany(), this.prisma.liveStream.findMany()]);
    const live = cfg.enabled && !!occ && !!stream && !!cfg.playbackUrl;
    const byId = new Map<string, any>(rows.map((r: any) => [r.id, r]));
    const names = new Map<string, string>(streams.map((s: any) => [s.id, s.name]));
    const visible = cfg.enabled ? this.slotLikes(rows).filter((s) => streams.find((x) => x.id === s.streamId)?.enabled) : [];
    const info = (o: { slot: SlotLike; start: Date; end: Date }) => {
      const r: any = byId.get(o.slot.id) ?? {};
      return {
        title: o.slot.title ?? names.get(o.slot.streamId) ?? 'Direct',
        description: page.showDescription ? r.description ?? null : null,
        posterUrl: r.posterUrl ?? null,
        color: r.color ?? null,
        start: o.start,
        end: o.end,
      };
    };

    // Calendrier : du début du mois précédent (si les diffusions passées sont montrées) jusqu'à l'horizon choisi.
    const z = zonedParts(now, cfg.timezone);
    const from = page.showPast ? zonedToUtc(z.m === 1 ? z.y - 1 : z.y, z.m === 1 ? 12 : z.m - 1, 1, 0, 0, cfg.timezone) : now;
    const to = new Date(now.getTime() + page.horizonDays * 86_400_000);
    const all = visible.flatMap((s) => occurrencesBetween(s, from, to, cfg.timezone)).sort((a, b) => a.start.getTime() - b.start.getTime());
    const isCurrent = (o: { slot: SlotLike; start: Date }) => !!occ && o.slot.id === occ.slot.id && o.start.getTime() === occ.start.getTime();
    const events = all.slice(0, 1500).map((o) => ({ ...info(o), live: live && isCurrent(o) }));

    const next = upcoming(visible, now, page.horizonDays, page.upcomingCount + 1, cfg.timezone)
      .filter((o) => o.start.getTime() > now.getTime() && !isCurrent(o))
      .slice(0, page.upcomingCount)
      .map(info);

    // La dernière diffusion terminée depuis moins de `endedMinutes` (écran « Diffusion terminée »).
    let ended: { title: string; end: Date } | null = null;
    if (!live && page.endedMinutes > 0) {
      const since = new Date(now.getTime() - page.endedMinutes * 60_000);
      const done = visible.flatMap((s) => occurrencesBetween(s, since, now, cfg.timezone))
        .filter((o) => o.end.getTime() <= now.getTime() && o.end.getTime() > since.getTime())
        .sort((a, b) => b.end.getTime() - a.end.getTime())[0];
      if (done) ended = { title: info(done).title, end: done.end };
    }

    const current = live ? info(occ!) : null;
    return {
      live,
      title: current ? occ!.slot.title ?? stream!.name : null,
      description: current?.description ?? null,
      startedAt: live ? occ!.start : null,
      endsAt: live ? occ!.end : null,
      playbackUrl: live ? cfg.playbackUrl : null,
      // Mode « tout convertir » : le relais écrit déjà le logo dans l'image, le lecteur du site n'en ajoute pas un second.
      logoInVideo: cfg.transcode === 'full' && this.logoActive,
      // Calage du chrono, du score et de la sirène du site sur l'image (réglé dans Admin > Canadiens en direct).
      syncOffset: cfg.syncOffset,
      ended,
      next,
      events,
      timezone: cfg.timezone,
      serverTime: now,
      page,
    };
  }

  /** « Ouvrir dans le lecteur Seeduction » : jeton à usage unique, seulement pendant une diffusion. */
  async createPlayerToken() {
    const { live } = await this.forMembers();
    if (!live) throw new NotFoundException('Aucune diffusion en ce moment.');
    const now = Date.now();
    for (const [t, exp] of this.playerTokens) if (exp < now) this.playerTokens.delete(t);
    const token = randomUUID();
    this.playerTokens.set(token, now + PLAYER_TOKEN_TTL_MS);
    return { token };
  }

  /** Consommé une seule fois par le lecteur desktop : l'adresse du relais (jamais celle de la source) et le titre en cours. */
  async resolvePlayerToken(token: string) {
    const exp = this.playerTokens.get(token);
    this.playerTokens.delete(token);
    if (!exp || exp < Date.now()) throw new NotFoundException('Lien expiré : relance « Ouvrir dans le lecteur » depuis la page « Canadiens en direct ».');
    const s = await this.forMembers();
    if (!s.live || !s.playbackUrl) throw new NotFoundException('La diffusion est terminée.');
    return { playbackUrl: s.playbackUrl, title: s.title };
  }

  // ── Envoi au relais ─────────────────────────────────────────────────────────

  /** Toutes les 20 s : calcule le flux voulu et le communique au relais (sans rien renvoyer si rien n'a changé, sauf un rappel par minute). */
  @Interval(20_000)
  async tick() {
    jobMonitor.run('direct.relais', 20_000);
    try { await this.sync(); } catch (e) { jobMonitor.fail('direct.relais', e); this.log.warn(`Direct : ${(e as Error).message}`); }
    try { await this.remind(); } catch (e) { this.log.warn(`Direct, avis de début : ${(e as Error).message}`); }
  }

  /**
   * Prévient tous les membres (notification + notification push) quelques minutes avant le début d'une diffusion du calendrier (un match du Canadien, une émission...),
   * avec le lien vers « Canadiens en direct ». Une seule fois par diffusion ; réglable (ou coupé) dans Admin > Direct ; chaque membre peut le couper dans ses notifications (« Nouvelles et événements »).
   */
  /** Une diffusion du calendrier commence-t-elle autour de cet instant ? (le rappel du direct s'occupe alors d'avertir les membres : pas de doublon avec l'avant-match de la LNH) */
  async hasBroadcastNear(at: Date, windowMin = 45): Promise<boolean> {
    const cfg = await this.config();
    if (!cfg.enabled) return false;
    const [rows, streams] = await Promise.all([this.prisma.liveSlot.findMany(), this.prisma.liveStream.findMany()]);
    const visible = this.slotLikes(rows).filter((s) => streams.find((x) => x.id === s.streamId)?.enabled);
    const from = new Date(at.getTime() - windowMin * 60_000), to = new Date(at.getTime() + windowMin * 60_000);
    return visible.some((s) => occurrencesBetween(s, from, to, cfg.timezone).some((o) => o.start.getTime() >= from.getTime() && o.start.getTime() <= to.getTime()));
  }

  /** Les diffusions prévues entre deux instants (flux et créneaux actifs seulement) : rien si les directs sont arrêtés. */
  async broadcasts(from: Date, to: Date): Promise<{ start: number; end: number }[]> {
    const cfg = await this.config();
    if (!cfg.enabled) return [];
    const [rows, streams] = await Promise.all([this.prisma.liveSlot.findMany(), this.prisma.liveStream.findMany()]);
    const visible = this.slotLikes(rows).filter((s) => streams.find((x) => x.id === s.streamId)?.enabled);
    return visible.flatMap((s) => occurrencesBetween(s, from, to, cfg.timezone)).map((o) => ({ start: o.start.getTime(), end: o.end.getTime() }));
  }

  async remind(now = new Date()) {
    const cfg = await this.config();
    if (!cfg.enabled || !cfg.notifyMinutes) return [];
    const [rows, streams] = await Promise.all([this.prisma.liveSlot.findMany(), this.prisma.liveStream.findMany()]);
    const visible = this.slotLikes(rows).filter((s) => streams.find((x) => x.id === s.streamId)?.enabled);
    if (!this.reminded) this.reminded = new Set(((await this.settings.get('liveReminded')) as string[] | null) ?? []);
    const due = dueReminders(visible, now, cfg.notifyMinutes, cfg.timezone, this.reminded);
    if (!due.length) return [];
    // On note d'abord : mieux vaut manquer un avis que le répéter toutes les 20 secondes si l'envoi échoue.
    for (const o of due) this.reminded.add(`${o.slot.id}:${o.start.getTime()}`);
    this.reminded = new Set([...this.reminded].slice(-100));
    await this.settings.set('liveReminded', [...this.reminded]);
    for (const o of due) {
      const title = o.slot.title ?? streams.find((x) => x.id === o.slot.streamId)?.name ?? 'Direct';
      const mins = Math.max(1, Math.round((o.start.getTime() - now.getTime()) / 60_000));
      await this.notifications.notifyAll({ type: 'ANNOUNCEMENT', title: `📺 ${title} : ça commence dans ${mins} min`, body: 'Clique pour regarder en direct dans « Canadiens en direct ».', link: '/canadiens-en-direct' });
    }
    return due;
  }

  async sync(force = false) {
    if (this.busy) {
      if (!force) return;
      for (let i = 0; i < 100 && this.busy; i++) await new Promise((r) => setTimeout(r, 50)); // un envoi est déjà en cours : on attend qu'il finisse
      if (this.busy) return;
    }
    this.busy = true;
    try {
      const { cfg, stream, occ } = await this.current();
      if (!cfg.controlUrl || !cfg.secret) return;
      // Chaque occurrence planifiée possède sa propre archive, même si personne ne regarde le direct.
      const archive = cfg.enabled && stream && occ ? {
        id: `${occ.slot.id}-${occ.start.getTime()}`,
        title: occ.slot.title ?? stream.name,
        startedAt: occ.start.toISOString(),
        endsAt: occ.end.toISOString(),
      } : null;
      const want = cfg.enabled && stream
        ? { url: stream.url, onDemand: archive ? false : cfg.onDemand, transcode: cfg.transcode, archive }
        : { url: null as string | null, onDemand: cfg.onDemand, transcode: cfg.transcode, archive: null };
      const key = JSON.stringify(want);
      if (!force && key === this.lastKey && Date.now() - this.lastPushAt < PUSH_EVERY_MS) return;
      // Sans rien à diffuser et sans avoir jamais rien envoyé : pas la peine de déranger le relais.
      if (!force && this.lastKey === null && !want.url && !cfg.enabled) { this.lastKey = key; return; }
      await this.pushToRelay(cfg, want);
      this.lastKey = key;
      this.lastPushAt = Date.now();
      this.status = { lastPushAt: new Date().toISOString(), lastOk: true, lastError: null, pushed: want.url ? stream!.name : 'rien (en veille)' };
    } catch (e) {
      this.status = { ...this.status, lastPushAt: new Date().toISOString(), lastOk: false, lastError: String((e as Error).message ?? e).slice(0, 300) };
      this.lastKey = null; // on réessaie au prochain passage
      throw e;
    } finally { this.busy = false; }
  }

  private async relay(cfg: LiveConfig, method: 'GET' | 'PUT', path: string, body?: unknown) {
    const res = await fetch(cfg.controlUrl + path, {
      method,
      headers: { Authorization: `Bearer ${cfg.secret}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) throw new Error(`Le relais a répondu ${res.status}${res.status === 401 ? ' (secret refusé)' : ''}${text ? ` : ${text.slice(0, 120)}` : ''}`);
    try { return JSON.parse(text); } catch { return {}; }
  }

  private pushToRelay(cfg: LiveConfig, want: { url: string | null; onDemand: boolean; transcode: string; archive?: { id: string; title: string; startedAt: string; endsAt: string } | null }) { return this.relay(cfg, 'PUT', '/source', want); }

  /** Archives du relais : l'URL source Dispatcharr n'est jamais renvoyée au navigateur. */
  async archives() {
    const cfg = await this.config();
    if (!cfg.enabled || !cfg.controlUrl || !cfg.secret || !cfg.playbackUrl) return { items: [] };
    const result = await this.relay(cfg, 'GET', '/archives');
    let base: URL;
    try { base = new URL(cfg.playbackUrl); } catch { return { items: [] }; }
    const items = Array.isArray(result?.items) ? result.items : [];
    return {
      items: items.map((item: any) => ({
        id: String(item.id ?? ''),
        title: String(item.title ?? 'Diffusion enregistrée'),
        startedAt: item.startedAt ?? null,
        endedAt: item.endedAt ?? null,
        durationSeconds: Number(item.durationSeconds) || 0,
        sizeBytes: Number(item.sizeBytes) || 0,
        ready: !!item.ready,
        playbackUrl: (() => { const u = new URL(base.toString()); u.pathname = `/archives/${encodeURIComponent(String(item.id ?? ''))}/index.m3u8`; u.search = ''; return u.toString(); })(),
      })).filter((x: any) => /^[a-zA-Z0-9-]{1,100}$/.test(x.id)),
    };
  }

  /**
   * Logo incrusté dans la vidéo : seulement en mode « tout convertir » (le relais réencode alors l'image) et pendant une diffusion. Renvoie le retard du pointage, ou null.
   * Léger : sans ce mode, une seule lecture de la configuration.
   */
  async bugTarget(): Promise<{ delay: number } | null> {
    const cfg = await this.config();
    if (!cfg.enabled || cfg.transcode !== 'full' || !cfg.controlUrl || !cfg.secret) return null;
    const { stream } = await this.current();
    return stream ? { delay: cfg.bugDelay } : null;
  }

  /** Envoie au relais le pointage et le temps restant à écrire dans l'image. */
  async sendBug(payload: unknown) {
    const p = (payload ?? {}) as { state?: string; score?: string; mine?: string; opp?: string };
    try {
      const res = await this.relay(await this.config(), 'PUT', '/bug', payload);
      this.logoActive = !!res?.logo;
      this.bugStatus = { at: new Date().toISOString(), ok: true, error: null, state: p.state ?? 'none', score: p.score ?? '', teams: p.mine && p.opp ? `${p.mine} – ${p.opp}` : '', test: !!this.bugTest() };
    } catch (e) {
      this.logoActive = false;
      this.bugStatus = { at: new Date().toISOString(), ok: false, error: String((e as Error).message ?? e).slice(0, 200), state: p.state ?? 'none', score: '', teams: '', test: !!this.bugTest() };
      throw e;
    }
  }

  /** Dernier envoi du pointage au relais (affiché dans Admin > Canadiens en direct pour comprendre ce que le panneau de la vidéo montre). */
  private bugStatus: { at: string; ok: boolean; error: string | null; state: string; score: string; teams: string; test: boolean } | null = null;

  private bugTestStart = 0;

  /**
   * Bouton « Tester le panneau » : pendant 2 minutes, le relais reçoit un match fictif (Canadiens 2 – 1 Bruins, 2e période, chrono qui avance) pour qu'on voie le panneau dans la vidéo
   * même quand il n'y a pas de match. Il faut le mode « tout convertir » et une diffusion en cours.
   */
  async startBugTest() {
    const { cfg, stream } = await this.current();
    if (!cfg.controlUrl || !cfg.secret) throw new BadRequestException("Renseigne d'abord l'adresse de contrôle du relais et son secret.");
    if (cfg.transcode !== 'full') throw new BadRequestException("Le panneau n'est écrit dans la vidéo qu'en mode « Convertir l'image et le son » (sinon c'est le logo du lecteur du site).");
    if (!stream) throw new BadRequestException("Aucune diffusion en cours : lance le test pendant une diffusion du calendrier.");
    this.bugTestStart = Date.now();
    return { ok: true };
  }

  /** Test du panneau en cours : secondes écoulées depuis son début, sinon null. */
  bugTest(): { elapsed: number } | null {
    return this.bugTestStart && Date.now() - this.bugTestStart < 120_000 ? { elapsed: Math.floor((Date.now() - this.bugTestStart) / 1000) } : null;
  }

  /** Le relais écrit-il le logo dans la vidéo ? (réponse à notre dernier envoi du pointage) */
  private logoActive = false;

  /** Bouton « Tester le relais » : demande son état et vérifie le secret. */
  async testRelay() {
    const cfg = await this.config();
    if (!cfg.controlUrl || !cfg.secret) throw new BadRequestException('Renseigne l\'adresse de contrôle du relais et son secret, puis enregistre.');
    try { return { ok: true, relay: await this.relay(cfg, 'GET', '/etat') }; } catch (e) { return { ok: false, error: String((e as Error).message ?? e).slice(0, 300) }; }
  }
}

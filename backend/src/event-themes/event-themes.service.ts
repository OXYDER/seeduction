import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { EVENTS, EVENT_IDS, EventConfig, EventId, activeEvent, nextNewYear, nextWindow, normalizeEventConfig, vodOpeningNow } from '../common/utils/event-themes';
import { nextOpening, vodEvent, type VodOpening } from '../common/utils/vod-event';

const KEY = 'eventThemes';
/** L'ouverture à tous en cours ou tout juste finie, gardée en base pour survivre à un redémarrage. */
const OPENING_KEY = 'vodOpening';
export interface Actor { userId: string; username: string }

@Injectable()
export class EventThemesService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  constructor(private settings: SettingsService, private audit: AuditService) {}

  private openingLoaded = false;

  /** Tient à jour « Seeduction TV est ouvert à tous » (freeleech du site, ou événement dont l'ouverture est cochée) : au démarrage, chaque minute et à chaque réglage. */
  onModuleInit() {
    void this.refreshVod();
    this.timer = setInterval(() => void this.refreshVod(), 60_000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async refreshVod() {
    try {
      const cfg = await this.config();
      const now = new Date();
      if (!this.openingLoaded) { vodEvent.opening = await this.settings.get<VodOpening>(OPENING_KEY); this.openingLoaded = true; }
      const freeleech = cfg.freeleechVod ? await this.settings.freeleechState() : null;
      const next = nextOpening(vodEvent.opening, vodOpeningNow(now, cfg, freeleech), now);
      if (JSON.stringify(next) !== JSON.stringify(vodEvent.opening)) await this.settings.set(OPENING_KEY, next);
      vodEvent.opening = next;
    } catch { /* on garde l'état précédent : une base lente ne doit pas fermer le catalogue d'un coup */ }
  }

  async config(): Promise<EventConfig> { return normalizeEventConfig(await this.settings.get(KEY)); }

  /** Thème en cours (public : chaque page le demande) : l'identifiant, d'où il vient et si les particules sont activées par défaut. */
  async active() {
    const cfg = await this.config();
    const a = activeEvent(new Date(), cfg);
    const info = a ? EVENTS.find((e) => e.id === a.id) : null;
    const ny = nextNewYear(new Date(), cfg.timezone);
    return {
      id: a?.id ?? null, name: info?.name ?? null, source: a?.source ?? null, until: a?.until ?? null, particles: cfg.particles,
      // Compte à rebours du Jour de l'An : l'instant de minuit et à partir de quand l'afficher (null = désactivé).
      newYear: cfg.enabled && cfg.countdown.enabled ? { at: ny.at.toISOString(), year: ny.year, daysBefore: cfg.countdown.daysBefore } : null,
    };
  }

  /** Écran d'administration : réglages, et pour chaque événement sa période en cours ou à venir. */
  async admin() {
    const cfg = await this.config();
    const now = new Date();
    return {
      config: cfg,
      active: await this.active(),
      events: EVENTS.map((e) => ({ id: e.id, name: e.name, icon: e.icon, blurb: e.blurb, defaults: e.defaults, window: nextWindow(e.id, now, cfg) })),
    };
  }

  async save(actor: Actor, body: any, ip?: string | null) {
    const cur = await this.config();
    const merged = normalizeEventConfig({
      ...cur, ...body,
      events: Object.fromEntries(EVENT_IDS.map((id) => [id, { ...cur.events[id], ...(body?.events?.[id] ?? {}) }])),
      force: cur.force,
      countdown: { ...cur.countdown, ...(body?.countdown ?? {}) },
    }, cur);
    await this.settings.set(KEY, merged);
    await this.refreshVod();
    await this.audit.log(actor.userId, 'EVENT_THEMES_CONFIG', { enabled: merged.enabled, particles: merged.particles, freeleechVod: merged.freeleechVod, events: Object.fromEntries(EVENT_IDS.map((id) => [id, merged.events[id].enabled])), vod: Object.fromEntries(EVENT_IDS.map((id) => [id, merged.events[id].vod])) }, ip);
    return this.admin();
  }

  /** Active un thème tout de suite pour tout le monde (pour `hours` heures, ou jusqu'à ce qu'on l'arrête), ou arrête le forçage (id nul). */
  async force(actor: Actor, id: EventId | null, hours: number | null, ip?: string | null) {
    if (id !== null && !EVENT_IDS.includes(id)) throw new BadRequestException('Événement inconnu');
    const cur = await this.config();
    const until = id && hours && hours > 0 ? new Date(Date.now() + Math.min(hours, 24 * 60) * 3600_000).toISOString() : null;
    await this.settings.set(KEY, { ...cur, force: { id, until } });
    await this.refreshVod();
    await this.audit.log(actor.userId, id ? 'EVENT_THEME_FORCE' : 'EVENT_THEME_FORCE_END', { id, until }, ip);
    return this.admin();
  }
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';

export interface Playing { torrentId: string; fileIndex: number; title: string; subtitle: string | null; cover: string | null; position: number; duration: number; paused: boolean; ageSeconds: number }
export interface Device { id: string; name: string; room?: string | null; kind: 'phone' | 'tablet' | 'tv' | string; appVersion: string | null; online: boolean; lastSeenAt: string; playing: Playing | null; /** En ligne mais application hors écran. */ background?: boolean; /** Peut s'ouvrir toute seule depuis l'arrière-plan (null : inconnu). */ canOpenAlone?: boolean | null }

/** Avant de lancer un titre : Seeduction TV n'est pas à l'écran de cet appareil (quelqu'un s'en sert peut-être). null : rien à signaler. */
export function backgroundWarning(d: Device): string | null {
  if (!d.background) return null;
  const effect = d.canOpenAlone === true ? "La lecture s'ouvrira toute seule, par-dessus ce qui est à l'écran."
    : d.canOpenAlone === false
      ? (d.kind === 'tv' ? "Cet appareil n'autorise pas Seeduction TV à s'ouvrir tout seul : rien ne s'affichera probablement." : "Une notification apparaîtra sur l'appareil : il faudra la toucher pour lancer la lecture.")
      : "Selon ses réglages, la lecture s'ouvrira par-dessus ce qui est à l'écran, ou rien ne s'affichera.";
  // Ce qui se passe dans Seeduction TV : une lecture en cours (ou en pause) se remplace ; sans lecture, quelqu'un se sert peut-être quand même de l'appareil pour autre chose.
  const state = d.playing
    ? `Seeduction TV est en arrière-plan sur « ${deviceLabel(d)} » et ${d.playing.paused ? 'a une lecture en pause' : 'lit quelque chose'} : « ${d.playing.title} ». L'envoi la remplacera.`
    : `Seeduction TV est en arrière-plan sur « ${deviceLabel(d)} » et ne lit rien pour l'instant, mais quelqu'un se sert peut-être de l'appareil.`;
  return `${state} ${effect}`;
}
export interface VodPromo { movies: number; series: number; fresh: number; hoursWeek: number; covers: string[]; watchingNow: number }
export interface VodStatus { eligible: boolean; reason: string | null; label: string | null; rule: string; blocked?: string | null; /** Fin de l'ouverture à tous (accès temporaire seulement). */ until?: string | null; /** Le compte s'est déjà servi de l'application (null : pas d'accès). */ appUsed?: boolean | null; promo: VodPromo | null }

/** Nom de l'appareil suivi de son emplacement s'il en a un : « Télé Google TV Streamer · Salon ». */
export const deviceLabel = (d: { name: string; room?: string | null }) => (d.room ? `${d.name} · ${d.room}` : d.name);

export const KIND_ICON: Record<string, string> = { phone: '📱', tablet: '📲', tv: '📺' };

/** 1:23:45 ou 23:45. */
export function clock(total: number): string {
  const s = Math.max(0, Math.floor(total || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** Durée lisible : « 12 h 05 », « 48 min ». */
export function hoursText(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** Demande partagée (une seule pour tous les boutons d'une liste), gardée 60 s. */
let statusAsk: { at: number; p: Promise<VodStatus | null> } | null = null;
const askStatus = (): Promise<VodStatus | null> => {
  if (!statusAsk || Date.now() - statusAsk.at > 60_000) statusAsk = { at: Date.now(), p: api.get('/vod/status').then((r) => r.data as VodStatus).catch(() => null) };
  return statusAsk.p;
};

export function useVodStatus() {
  const [st, setSt] = useState<VodStatus | null>(null);
  useEffect(() => { let off = false; void askStatus().then((v) => { if (!off) setSt(v); }); return () => { off = true; }; }, []);
  return st;
}

/** Les appareils du compte et ce qui joue, rafraîchis toutes les quelques secondes tant que la page est visible. */
export function useDevices(enabled: boolean, everyMs = 4000) {
  const [items, setItems] = useState<Device[] | null>(null);
  const timer = useRef<number>();
  const load = useCallback(() => api.get('/vod/devices').then((r) => setItems(r.data.items)).catch(() => setItems((cur) => cur ?? [])), []);
  useEffect(() => {
    if (!enabled) return;
    void load();
    const tick = () => { if (document.visibilityState === 'visible') void load(); };
    timer.current = window.setInterval(tick, everyMs);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer.current); document.removeEventListener('visibilitychange', tick); };
  }, [enabled, everyMs, load]);
  return { items, reload: load };
}

/** Position estimée d'une lecture (l'application écrit toutes les 3 s : entre deux messages, on fait avancer la barre). */
export function useTicking(p: Playing | null): number {
  const [, force] = useState(0);
  const at = useRef(Date.now());
  const base = useRef(0);
  useEffect(() => { at.current = Date.now(); base.current = p ? p.position + p.ageSeconds : 0; force((n) => n + 1); }, [p?.position, p?.ageSeconds, p?.torrentId, p?.paused]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!p || p.paused) return;
    const t = window.setInterval(() => force((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [p?.paused, p?.torrentId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return 0;
  const now = p.paused ? base.current : base.current + (Date.now() - at.current) / 1000;
  return p.duration > 0 ? Math.min(now, p.duration) : now;
}

import { useSyncExternalStore } from 'react';

/**
 * Synchronisation du score, de la sirène et des notifications de but avec l'image du direct.
 *
 * Le lecteur de la page « Canadiens en direct » regarde l'image avec un retard (24 s de marge + le temps du relais) : sans correction, le score, la sirène et la
 * notification de but arrivent AVANT le but à l'écran. Tant que l'image joue sur cette page, le lecteur annonce ici son retard réel ; le reste du site (pastille du score,
 * cloche) retarde alors ses annonces d'autant. Hors de cette page (ou si l'image ne joue pas), le retard est nul : rien n'est retardé.
 */

const KEY = 'seeduction:live-sync-offset';
const MIN_OFFSET = -30;
const MAX_OFFSET = 60;

function readOffset(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isFinite(n) ? Math.max(MIN_OFFSET, Math.min(MAX_OFFSET, Math.round(n))) : 0;
  } catch { return 0; }
}

let videoSeconds = 0; // retard mesuré de l'image (0 : l'image ne joue pas ici)
let offsetSeconds = readOffset(); // réglage du membre (le score de la LNH et la télé n'ont pas exactement le même retard)
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** Retard total à appliquer, en millisecondes (0 si l'image ne joue pas sur cette page). */
export function getLiveDelay(): number {
  return videoSeconds > 0 ? Math.max(0, videoSeconds + offsetSeconds) * 1000 : 0;
}

let zeroTimer: number | undefined;

/**
 * Appelé par le lecteur : retard mesuré de l'image en secondes ; 0 quand le lecteur s'arrête ou quitte la page. Arrondi à la seconde pour ne pas agiter l'affichage.
 * Un retour à 0 n'est pris en compte qu'après 8 s sans nouvelle mesure : quand le direct passe de la page au mini-lecteur (ou se recharge un instant), le pointage ne saute pas
 * à l'état le plus récent, ce qui annoncerait un but avant l'image.
 */
export function setVideoDelay(seconds: number) {
  const v = Number.isFinite(seconds) && seconds > 0 ? Math.min(180, Math.round(seconds)) : 0;
  if (v > 0 && zeroTimer !== undefined) { window.clearTimeout(zeroTimer); zeroTimer = undefined; }
  if (v === 0 && videoSeconds > 0) {
    if (zeroTimer === undefined) zeroTimer = window.setTimeout(() => { zeroTimer = undefined; videoSeconds = 0; emit(); }, 8_000);
    return;
  }
  if (v === videoSeconds) return;
  videoSeconds = v;
  emit();
}

export function getSyncOffset(): number { return offsetSeconds; }
export function setSyncOffset(seconds: number) {
  const v = Math.max(MIN_OFFSET, Math.min(MAX_OFFSET, Math.round(seconds)));
  if (v === offsetSeconds) return;
  offsetSeconds = v;
  try { localStorage.setItem(KEY, String(v)); } catch { /* réglage gardé pour cette visite seulement */ }
  emit();
}

/** Retard total (ms) de l'image regardée sur cette page ; 0 ailleurs. */
export function useLiveDelay(): number { return useSyncExternalStore(subscribe, getLiveDelay, () => 0); }
export function useSyncOffset(): number { return useSyncExternalStore(subscribe, getSyncOffset, () => 0); }

import type Hls from 'hls.js';
import type { FragLoadedData } from 'hls.js';
import { setVideoDelay } from './liveSync';

/** Branche le direct (HLS) sur un élément <video> : lecteur de la page « Canadiens en direct » et mini-lecteur qui suit la navigation. */
export interface LiveHandle { hls: () => Hls | null; stop: () => void }

interface AttachOptions {
  muted: boolean;
  onConnecting: (b: boolean) => void;
  /** Message d'erreur affiché à l'utilisateur ('' = plus de problème). */
  onProblem: (message: string) => void;
  /** Chaque morceau reçu (mesure de la qualité du direct). */
  onFragment?: (data: FragLoadedData) => void;
}

const GIVE_UP = 30;

export function attachLive(v: HTMLVideoElement, url: string, o: AttachOptions): LiveHandle {
  o.onProblem('');
  o.onConnecting(false);
  // Les navigateurs bloquent la lecture automatique avec le son : si « démarrer sans le son » est désactivé et que le navigateur refuse,
  // on se rabat sur une lecture muette plutôt que de laisser l'image figée.
  v.muted = o.muted;
  const tryPlay = () => { v.play().catch(() => { v.muted = true; void v.play().catch(() => undefined); }); };
  v.addEventListener('loadedmetadata', tryPlay, { once: true });
  // Le relais met quelques secondes à se connecter au premier spectateur : tant que l'image n'est pas prête, la liste de lecture n'existe pas encore
  // (erreur 404 ou délai dépassé). On réessaie donc nous-mêmes toutes les 1 à 5 s, une minute au plus, au lieu d'abandonner (il fallait recharger la page).
  let tries = 0;
  let timer: number | undefined;
  const giveUp = () => { o.onConnecting(false); o.onProblem("Le direct ne répond pas pour l'instant. Clique sur « Réessayer » ou recharge la page."); };

  if (v.canPlayType('application/vnd.apple.mpegurl')) {
    const start = () => { v.src = url; v.load(); };
    const onError = () => {
      if (++tries > GIVE_UP) { giveUp(); return; }
      o.onConnecting(true);
      timer = window.setTimeout(start, Math.min(1000 * tries, 5000));
    };
    const ready = () => { tries = 0; o.onConnecting(false); };
    v.addEventListener('error', onError);
    v.addEventListener('playing', ready);
    start();
    return { hls: () => null, stop: () => { window.clearTimeout(timer); v.removeEventListener('error', onError); v.removeEventListener('playing', ready); v.removeAttribute('src'); v.load(); } };
  }

  // La bibliothèque vidéo est lourde : elle n'est téléchargée que lorsqu'on regarde vraiment un direct, jamais au chargement du site.
  let hls: Hls | null = null;
  let stopped = false;
  const start = (Hls: typeof import('hls.js').default) => {
  if (stopped) return;
  if (!Hls.isSupported()) { o.onProblem('Ton navigateur ne peut pas lire ce direct.'); return; }
  const h = new Hls({ liveSyncDuration: 24, liveMaxLatencyDuration: 60, manifestLoadingTimeOut: 30_000, manifestLoadingMaxRetry: 6, manifestLoadingRetryDelay: 2_000 });
  const ready = () => { tries = 0; o.onConnecting(false); o.onProblem(''); };
  hls = h;
  h.on(Hls.Events.MANIFEST_PARSED, ready);
  h.on(Hls.Events.FRAG_LOADED, ready);
  h.on(Hls.Events.FRAG_LOADED, (_e, d) => o.onFragment?.(d));
  h.on(Hls.Events.ERROR, (_e, d) => {
    if (!d.fatal) return;
    if (d.type === Hls.ErrorTypes.NETWORK_ERROR) {
      if (++tries > GIVE_UP) { giveUp(); return; }
      o.onConnecting(true);
      const manifest = d.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR || d.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT || d.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR;
      window.clearTimeout(timer);
      // Une liste de lecture qui a échoué ne se recharge pas avec startLoad() : il faut la redemander.
      timer = window.setTimeout(() => { if (manifest) h.loadSource(url); else h.startLoad(); }, Math.min(1000 * tries, 5000));
    } else if (d.type === Hls.ErrorTypes.MEDIA_ERROR) h.recoverMediaError();
    else o.onProblem('La lecture a été interrompue. Clique sur « Réessayer » ou recharge la page.');
  });
  h.loadSource(url);
  h.attachMedia(v);
  };
  o.onConnecting(true);
  import('hls.js').then((m) => start(m.default), () => { if (!stopped) { o.onConnecting(false); o.onProblem('Le lecteur n\'a pas pu être chargé : recharge la page.'); } });
  return { hls: () => hls, stop: () => { stopped = true; window.clearTimeout(timer); hls?.destroy(); } };
}

/**
 * Mesure chaque seconde le retard réel de l'image (voir lib/liveSync) et reconstitue la marge d'avance : quand la source du relais se fige quelques secondes, l'image qui joue
 * « mange » sa marge, et rien ne la reconstitue (la source repart à vitesse normale) ; on ralentit donc très légèrement la lecture (5 %, sans changer la voix) dès que la marge
 * descend sous 12 s, jusqu'à 20 s. Renvoie la fonction d'arrêt.
 */
export function watchLatency(v: HTMLVideoElement, getHls: () => Hls | null): () => void {
  let slow = false;
  const measure = () => {
    if (v.readyState < 2 || v.currentTime <= 0) { setVideoDelay(0); return; }
    let lat = getHls()?.latency ?? 0;
    if (!Number.isFinite(lat) || lat <= 0) { const sk = v.seekable; lat = sk.length ? sk.end(sk.length - 1) - v.currentTime : 0; }
    setVideoDelay(lat);
    if (!v.paused && lat > 0) {
      if (!slow && lat < 12) slow = true;
      else if (slow && lat >= 20) slow = false;
      const want = slow ? 0.95 : 1;
      if (v.playbackRate !== want) v.playbackRate = want;
    }
  };
  const t = window.setInterval(measure, 1000);
  return () => { window.clearInterval(t); setVideoDelay(0); v.playbackRate = 1; };
}

import { useEffect, useRef, useState, type RefObject } from 'react';

/** Mesures du réseau relevées par le lecteur à chaque morceau reçu. */
export interface StreamStats { ttfb: number; load: number; dur: number }
export type Quality = 'good' | 'ok' | 'bad';

/**
 * Qualité de la connexion au flux, en trois niveaux (point vert, jaune, rouge) :
 * - rouge : la lecture attend des données, ou il reste moins de 4 s d'avance, ou le lecteur se reconnecte ;
 * - jaune : moins de 10 s d'avance, un arrêt dans les 20 dernières secondes, un morceau lent à arriver (délai > 1,5 s, ou plus de 80 % de sa durée pour le télécharger) ;
 * - vert : le reste.
 * Fonction pure, pour pouvoir la tester.
 */
export function streamQuality(i: { ahead: number; waiting: boolean; sinceStall: number; connecting: boolean; stats: StreamStats | null }): { level: Quality; tip: string } {
  const { ahead, waiting, sinceStall, connecting, stats } = i;
  const ms = stats ? Math.round(stats.ttfb) : null;
  const detail = `marge d'avance ${Math.max(0, Math.round(ahead))} s${ms !== null ? ` · délai réseau ${ms} ms` : ''}`;
  if (connecting) return { level: 'bad', tip: 'Connexion au flux en cours…' };
  if (waiting || ahead < 4) return { level: 'bad', tip: `Connexion faible : la lecture risque de s'arrêter (${detail})` };
  const slow = !!stats && (stats.ttfb > 1500 || (stats.dur > 0 && stats.load > stats.dur * 800));
  if (ahead < 10 || sinceStall < 20_000 || slow) return { level: 'ok', tip: `Connexion moyenne (${detail})` };
  return { level: 'good', tip: `Connexion excellente (${detail})` };
}

/** Marge de lecture déjà reçue devant la position actuelle, en secondes. */
function bufferedAhead(v: HTMLVideoElement): number {
  const t = v.currentTime;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t + 0.3 && v.buffered.end(i) >= t) return v.buffered.end(i) - t;
  return 0;
}

/**
 * Barre de commande minimale du direct, à la place de celle du navigateur (qui montre une barre de progression et un temps qui n'ont aucun sens en direct) :
 * pause / lecture, son, et « EN DIRECT » avec un point qui indique la qualité de la connexion au flux.
 */
export default function LiveControls({ video, stats, connecting }: { video: RefObject<HTMLVideoElement>; stats: RefObject<StreamStats | null>; connecting: boolean }) {
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [hint, setHint] = useState(true); // invitation à activer le son, tant qu'on n'a pas touché au son
  const [q, setQ] = useState<{ level: Quality; tip: string }>({ level: 'bad', tip: 'Connexion au flux en cours…' });
  const lastStall = useRef(0);
  const connectingRef = useRef(connecting);
  connectingRef.current = connecting;

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const sync = () => { setPaused(v.paused); setMuted(v.muted); setVolume(v.volume); };
    const onWaiting = () => { if (!v.paused) lastStall.current = Date.now(); };
    sync();
    for (const e of ['play', 'pause', 'volumechange', 'playing']) v.addEventListener(e, sync);
    v.addEventListener('waiting', onWaiting);
    const measure = () => {
      const waiting = !v.paused && v.readyState < 3;
      if (waiting) lastStall.current = Date.now();
      setQ(streamQuality({ ahead: bufferedAhead(v), waiting, sinceStall: Date.now() - lastStall.current, connecting: connectingRef.current || v.readyState < 2, stats: stats.current }));
    };
    measure();
    const t = window.setInterval(measure, 1000);
    return () => { window.clearInterval(t); for (const e of ['play', 'pause', 'volumechange', 'playing']) v.removeEventListener(e, sync); v.removeEventListener('waiting', onWaiting); };
  }, [video, stats]);

  const toggle = () => { const v = video.current; if (v) { if (v.paused) void v.play().catch(() => undefined); else v.pause(); } };
  const mute = () => { setHint(false); const v = video.current; if (v) { v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 0.5; } };
  const setVol = (x: number) => { setHint(false); const v = video.current; if (v) { v.volume = x; v.muted = x === 0; } };

  return (
    <div className="live-ctl">
      <button type="button" onClick={toggle} aria-label={paused ? 'Lecture' : 'Pause'} title={paused ? 'Lecture' : 'Pause'}>{paused ? '▶' : '⏸'}</button>
      <button type="button" onClick={mute} aria-label={muted ? 'Activer le son' : 'Couper le son'} title={muted ? 'Activer le son' : 'Couper le son'}>{muted || volume === 0 ? '🔇' : '🔊'}</button>
      {muted && hint && !paused && <span className="live-ctl-hint">Clique pour activer le son</span>}
      <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(e) => setVol(Number(e.target.value))} aria-label="Volume" />
      <span className="live-ctl-spacer" />
      <span className="live-ctl-status" title={q.tip}><i className={`live-ctl-dot ${q.level}`} aria-hidden="true" />EN DIRECT</span>
    </div>
  );
}

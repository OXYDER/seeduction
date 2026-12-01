import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { attachLive, watchLatency } from '../lib/livePlayback';
import { setSyncOffset } from '../lib/liveSync';
import { useMiniLive } from '../store/miniLive';

export const KEEP_WATCHING = 'Voulez-vous continuer à visionner le match durant la navigation sur Seeduction?';
const LIVE_PATH = '/canadiens-en-direct';
const WIDTH_KEY = 'seeduction:mini-live-width';
const MIN_W = 200;
const DEFAULT_W = 320;
const STEPS = [220, 280, 340, 420, 520, 640, 780];
const maxWidth = () => Math.max(MIN_W, Math.min(820, window.innerWidth - 32));
const clampWidth = (w: number) => Math.round(Math.max(MIN_W, Math.min(maxWidth(), w)));
const readWidth = () => { try { const n = Number(localStorage.getItem(WIDTH_KEY)); return Number.isFinite(n) && n > 0 ? clampWidth(n) : clampWidth(window.innerWidth <= 980 ? 240 : DEFAULT_W); } catch { return clampWidth(DEFAULT_W); } };

/**
 * Le direct en petit, en bas à droite, pour continuer à regarder (et à écouter) pendant qu'on navigue sur le site. Monté une seule fois dans la mise en page :
 * il survit aux changements de page. Il s'efface quand on revient sur la page du direct (qui reprend le lecteur) ou quand la diffusion se termine.
 */
export default function MiniLivePlayer() {
  const { mode, url, title, play, close } = useMiniLive();
  const { pathname } = useLocation();
  const onLive = pathname.startsWith(LIVE_PATH);
  const prev = useRef(pathname);
  // En entrant sur la page du direct, le mini-lecteur laisse la place au grand lecteur. (On regarde l'arrivée, pas l'état : au moment où on choisit « continuer » en quittant
  // la page du direct, l'adresse n'a pas encore changé.)
  useEffect(() => {
    const was = prev.current.startsWith(LIVE_PATH);
    prev.current = pathname;
    if (!was && onLive) close();
  }, [pathname, onLive, close]);

  if (mode === 'off' || onLive) return null;
  if (mode === 'ask') {
    return (
      <div className="mini-live ask" role="dialog" aria-label="Continuer à regarder le match">
        <p>📺 {KEEP_WATCHING}</p>
        <div className="mini-live-btns">
          <button type="button" onClick={() => play(url, title)}>Oui, continuer en petit</button>
          <button type="button" className="secondary" onClick={close}>Non</button>
        </div>
      </div>
    );
  }
  return <Mini url={url} title={title} onClose={close} />;
}

function Mini({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const navigate = useNavigate();
  const [connecting, setConnecting] = useState(true);
  const [problem, setProblem] = useState('');
  const [muted, setMuted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [width, setWidth] = useState(readWidth);
  const widthRef = useRef(width);
  widthRef.current = width;

  const save = (w: number) => { try { localStorage.setItem(WIDTH_KEY, String(w)); } catch { /* taille gardée pour cette visite seulement */ } };
  const resize = (w: number, persist = true) => { const c = clampWidth(w); setWidth(c); if (persist) save(c); };
  // Boutons − / + : on passe à la taille prédéfinie suivante.
  const step = (dir: 1 | -1) => {
    const cur = widthRef.current;
    const next = dir > 0 ? STEPS.find((x) => x > cur + 4) ?? maxWidth() : [...STEPS].reverse().find((x) => x < cur - 4) ?? MIN_W;
    resize(next);
  };
  // Poignées : le bord gauche, le bord haut et le coin haut-gauche (le lecteur est ancré en bas à droite), à la souris ou au doigt. Le format 16:9 est gardé.
  const drag = (kind: 'w' | 'n' | 'nw') => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX, y0 = e.clientY, w0 = widthRef.current;
    const move = (ev: PointerEvent) => {
      const byX = w0 - (ev.clientX - x0);
      const byY = w0 - (ev.clientY - y0) * (16 / 9);
      resize(kind === 'w' ? byX : kind === 'n' ? byY : (byX + byY) / 2, false);
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); save(widthRef.current); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  // La fenêtre rétrécit (rotation du téléphone...) : le lecteur ne dépasse jamais de l'écran.
  useEffect(() => {
    const onResize = () => setWidth((w) => clampWidth(w));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const h = attachLive(v, url, { muted: false, onConnecting: setConnecting, onProblem: setProblem });
    const stopWatch = watchLatency(v, h.hls);
    const sync = () => setMuted(v.muted);
    v.addEventListener('volumechange', sync);
    v.addEventListener('playing', sync);
    return () => { v.removeEventListener('volumechange', sync); v.removeEventListener('playing', sync); stopWatch(); h.stop(); };
  }, [url, attempt]);

  // La fenêtre de discussion privée se décale pour ne pas passer sous le mini-lecteur.
  useEffect(() => { document.body.classList.add('has-mini-live'); return () => { document.body.classList.remove('has-mini-live'); document.body.style.removeProperty('--mini-live-w'); }; }, []);
  useEffect(() => { document.body.style.setProperty('--mini-live-w', `${width}px`); }, [width]);

  // Fin de la diffusion : le mini-lecteur se ferme tout seul.
  useEffect(() => {
    const check = () => { api.get('/live').then((r) => { setSyncOffset(r.data?.syncOffset); if (!r.data?.live) onClose(); }).catch(() => undefined); };
    const t = window.setInterval(check, 60_000);
    return () => window.clearInterval(t);
  }, [onClose]);

  return (
    <div className="mini-live" role="region" aria-label="Direct en petit" style={{ width }}>
      <div className="mini-live-grip nw" onPointerDown={drag('nw')} aria-hidden="true" />
      <div className="mini-live-grip w" onPointerDown={drag('w')} aria-hidden="true" />
      <div className="mini-live-grip n" onPointerDown={drag('n')} aria-hidden="true" />
      <div className="mini-live-bar">
        <span className="mini-live-title" title={title}>🔴 {title || 'En direct'}</span>
        <button type="button" onClick={() => { const v = ref.current; if (v) { v.muted = !v.muted; setMuted(v.muted); if (!v.muted && v.paused) void v.play().catch(() => undefined); } }} aria-label={muted ? 'Activer le son' : 'Couper le son'} title={muted ? 'Activer le son' : 'Couper le son'}>{muted ? '🔇' : '🔊'}</button>
        <button type="button" onClick={() => step(-1)} aria-label="Plus petit" title="Plus petit">−</button>
        <button type="button" onClick={() => step(1)} aria-label="Plus grand" title="Plus grand">+</button>
        <button type="button" onClick={() => navigate(LIVE_PATH)} aria-label="Revenir à la page du direct" title="Revenir à la page du direct">↩</button>
        <button type="button" onClick={onClose} aria-label="Fermer" title="Fermer">✕</button>
      </div>
      <video ref={ref} autoPlay playsInline style={{ width: '100%', display: 'block', background: '#000', aspectRatio: '16 / 9' }} />
      {(connecting || problem) && (
        <div className="mini-live-note">
          {problem ? <>{problem} <button type="button" onClick={() => setAttempt((n) => n + 1)}>↻ Réessayer</button></> : '⏳ Connexion au direct…'}
        </div>
      )}
    </div>
  );
}

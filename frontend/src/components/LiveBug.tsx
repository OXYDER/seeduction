import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { getLiveDelay, useLiveDelay } from '../lib/liveSync';
import { clockLeft, mine, other, type Data, type Game } from './CanadiensPill';

/** Le logo apparaît, reste SHOW_MS, disparaît HIDE_MS, puis recommence. */
const FIRST_MS = 4_000;
const SHOW_MS = 8_000;
const HIDE_MS = 30_000;

export interface BugLines { score: string; time: string; cheer: boolean }

/**
 * Ce que le logo affiche pour un match en cours : le pointage, la période et le temps restant, et « Go HABS Go! » quand le Canadien est à égalité ou devant.
 * Renvoie null quand il n'y a pas de match en cours (le logo s'affiche alors seul).
 */
export function bugLines(g: Game | null | undefined, d: Data | null, receivedAt: number, now: number): BugLines | null {
  if (!g || !d || g.state !== 'LIVE') return null;
  const m = mine(g), o = other(g);
  const ms = m.score ?? 0, os = o.score ?? 0;
  const per = g.period ? g.period.replace(' période', '') : '';
  const time = g.clock?.intermission
    ? `Entracte${per ? ` après la ${per}` : ''}`
    : [per, g.clock ? clockLeft(g, d, receivedAt, now, !!g.clock.running) : ''].filter(Boolean).join(' · ');
  return { score: `${m.abbrev} ${ms} – ${os} ${o.abbrev}`, time, cheer: ms >= os };
}

/**
 * Logo de Seeduction dans le coin bas droit du lecteur : toutes les 38 s environ, il apparaît 8 s avec une petite animation, le pointage du match et le temps restant
 * (et « Go HABS Go! » si le Canadien est à égalité ou mène), puis disparaît 30 s. Les chiffres sont retardés comme l'image (voir lib/liveSync), pour ne pas annoncer un but d'avance.
 * Il ne s'affiche que pendant que l'image joue.
 */
export default function LiveBug() {
  const delay = useLiveDelay();
  const playing = delay > 0;
  const queue = useRef<{ at: number; d: Data }[]>([]);
  const [shown, setShown] = useState<{ at: number; d: Data } | null>(null);
  const shownRef = useRef<{ at: number; d: Data } | null>(null);
  const [on, setOn] = useState(false);
  const [now, setNow] = useState(Date.now());
  const last = useRef<BugLines | null>(null);

  // Lectures du score (le serveur les garde quelques secondes en mémoire) ; on montre celle qui correspond à l'image.
  useEffect(() => {
    let timer = 0;
    const release = () => {
      const q = queue.current;
      if (q.length === 0) return;
      const target = Date.now() - getLiveDelay();
      let idx = -1;
      for (let i = 0; i < q.length; i++) if (q[i].at <= target) idx = i;
      if (idx < 0) { if (!shownRef.current) idx = 0; else return; }
      const item = q[idx];
      q.splice(0, idx);
      if (shownRef.current !== item) { shownRef.current = item; setShown(item); }
    };
    const tick = async () => {
      if (!document.hidden) {
        try {
          queue.current.push({ at: Date.now(), d: (await api.get('/sports/canadiens')).data as Data });
          if (queue.current.length > 80) queue.current.splice(0, queue.current.length - 80);
        } catch { /* on garde la dernière lecture */ }
      }
      release();
      timer = window.setTimeout(tick, 5_000);
    };
    void tick();
    const rel = window.setInterval(release, 1_000);
    return () => { clearTimeout(timer); clearInterval(rel); };
  }, []);

  // Le cycle : apparaît, disparaît, recommence, tant que l'image joue.
  useEffect(() => {
    if (!playing) { setOn(false); return; }
    let timer = 0;
    const show = () => { setNow(Date.now()); setOn(true); timer = window.setTimeout(hide, SHOW_MS); };
    const hide = () => { setOn(false); timer = window.setTimeout(show, HIDE_MS); };
    timer = window.setTimeout(show, FIRST_MS);
    return () => clearTimeout(timer);
  }, [playing]);

  // Le temps restant avance pendant que le logo est affiché.
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, [on]);

  const lines = on ? bugLines(shown?.d.live, shown?.d ?? null, shown?.at ?? 0, now - delay) : last.current; // pendant la sortie, on garde le dernier texte
  if (on) last.current = lines;

  return (
    <div className={`lbug${on ? ' on' : ''}`} aria-hidden="true">
      <div className="lbug-card">
        {lines && (
          <div className="lbug-text">
            <strong>{lines.score}</strong>
            {lines.time && <span>{lines.time}</span>}
            {lines.cheer && <em>Go HABS Go!</em>}
          </div>
        )}
        <img src="/logo-icon.png" alt="" className="lbug-logo" draggable={false} />
      </div>
    </div>
  );
}

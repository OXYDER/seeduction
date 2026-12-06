import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { thumb } from '../lib/thumb';

/** Miniature d'une ligne fine ; un pictogramme si le titre n'a pas de pochette. */
export function Thumb({ src }: { src: string | null }) {
  return src ? <img className="fy-th" src={thumb(src, 160)} alt="" loading="lazy" decoding="async" /> : <span className="fy-th none" aria-hidden="true">🎬</span>;
}

/** Une ligne de carte : miniature, titre, barre (facultative), détail et pastille d'état. */
export function Row({ to, cover, title, bar, sub, chip }: { to: string; cover: string | null; title: string; bar?: { pct: number; kind: 'dl' | 'done' | 'seeding' | 'idle' | 'hnr' }; sub: string; chip?: { text: string; tone: 'dl' | 'ok' | 'warn' | 'bad' } }) {
  return (
    <Link to={to} className="fy-row">
      <Thumb src={cover} />
      <span className="fy-t">
        <b title={title}>{title}</b>
        {bar ? <span className="fy-bar"><i className={bar.kind} style={{ width: `${Math.max(0, Math.min(100, Math.round(bar.pct)))}%` }} /></span> : <span className="fy-bar ghost" aria-hidden="true" />}
        <small>{sub}</small>
      </span>
      {chip && <span className={`fy-chip ${chip.tone}`}>{chip.text}</span>}
    </Link>
  );
}

/** Affiches ou liste : un seul choix pour toutes les rangées de l'accueil, retenu sur cet appareil. */
export type RailView = 'posters' | 'list';
const VIEW_KEY = 'seeduction:latest-view';
const VIEW_EVENT = 'seeduction:rail-view';
const readView = (): RailView => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'posters'; } catch { return 'posters'; } };

export function useRailView(): [RailView, (v: RailView) => void] {
  const [view, setState] = useState<RailView>(readView);
  useEffect(() => {
    const on = () => setState(readView());
    window.addEventListener(VIEW_EVENT, on);
    return () => window.removeEventListener(VIEW_EVENT, on);
  }, []);
  const set = (v: RailView) => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* préférence facultative */ } window.dispatchEvent(new Event(VIEW_EVENT)); };
  return [view, set];
}

export function ViewSwitch({ view, onChange }: { view: RailView; onChange: (v: RailView) => void }) {
  return (
    <span className="view-sw" role="group" aria-label="Affichage des rangées">
      <button type="button" className={view === 'posters' ? 'on' : ''} onClick={() => onChange('posters')}>Affiches</button>
      <button type="button" className={view === 'list' ? 'on' : ''} onClick={() => onChange('list')}>Liste</button>
    </span>
  );
}

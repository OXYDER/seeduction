import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { formatBytes } from '../lib/format';
import { CATEGORY_STYLE } from './Layout';
import { TorrentHover } from './TorrentLink';
import { HealthDot } from './TorrentBits';
import CategoryTag from './CategoryTag';
import PosterTags from './PosterTags';
import SectionArt, { type ArtKind } from './SectionArt';
import { thumb } from '../lib/thumb';
import FlTag from './FlTag';
import { Row, ViewSwitch, useRailView } from './RailRow';
import { timeAgo } from '../lib/time';
import { episodeCode } from '../lib/frText';

/** Une carte d'affiche (pochette + titre + infos) avec l'infobulle riche au survol ; `reason` = pourquoi on te la propose. */
export function PosterCard({ t }: { t: any }) {
  const catStyle = t.category?.slug ? CATEGORY_STYLE[t.category.slug] : undefined;
  return (
    <TorrentHover id={t.id} inline={false}>
      <Link to={`/torrents/${t.id}`} className="poster-card rail-card">
        <div className="poster-art">
          {t.coverImage
            ? <img className="poster" src={thumb(t.coverImage, 420)} alt="" loading="lazy" />
            : <div className="poster-fallback">{catStyle?.icon ?? '📦'}</div>}
          <PosterTags t={t} />
          <span className="po-sd" title="Seeders">▲ {t.seeders ?? 0}</span>
        </div>
        <div className="poster-badges">
          <CategoryTag category={t.category} />
          <FlTag t={t} />
          {t.doubleUpload && <span className="badge double">2x</span>}
        </div>
        <div className="poster-body">
          <div className="poster-title">{t.name}</div>
          <div className="muted" style={{ fontSize: 11, marginTop: 4, display: 'flex', alignItems: 'center' }}>
            <HealthDot seeders={t.seeders} />
            <span style={{ color: 'var(--success)' }}>{t.seeders}</span>&nbsp;/&nbsp;<span style={{ color: 'var(--danger)' }}>{t.leechers}</span>
            <span style={{ marginLeft: 'auto' }}>{formatBytes(t.size)}</span>
          </div>
          {t.reason && <div className="tv-reason">✨ {t.reason}</div>}
        </div>
      </Link>
    </TorrentHover>
  );
}

/** Rangée d'affiches défilante, façon plateforme de streaming. */
/** Illustration du fond d'une rangée selon son icône. */
const RAIL_ART: Record<string, ArtKind> = { '🔥': 'trophy', '🆕': 'film', '🎁': 'gift', '✨': 'medal', '⚠️': 'seed' };

export function Rail({ title, to, items, loading, icon = '🎞️', toolbar }: { title: string; to: string; items: any[]; loading?: boolean; icon?: string; /** Contrôles sous le titre (filtres de la rangée). */ toolbar?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useRailView();
  if (items.length === 0 && !loading) return null;
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: 'smooth' });
  // Mode liste : lignes fines sur deux colonnes (même choix pour toutes les rangées de l'accueil).
  if (view === 'list') {
    return (
      <section className="panel ornate rail-section rail-plex fy-slim-list">
        <div className="panel-title">
          <span className="title-icon">{icon}</span><span className="rail-name">{title}</span>
          <div className="row" style={{ gap: 8, marginLeft: 'auto' }}><ViewSwitch view={view} onChange={setView} /><Link to={to} className="rail-all">Tout voir →</Link></div>
        </div>
        {toolbar && <div className="rail-toolbar">{toolbar}</div>}
        {loading && items.length === 0 ? <div className="muted" style={{ padding: 8 }}>Chargement…</div> : (
          <div className="fy-lcols">
            {items.slice(0, 16).map((t) => (
              <Row key={t.id} to={`/torrents/${t.id}`} cover={t.coverImage ?? null} title={t.name}
                sub={[t.category?.name, t.size ? formatBytes(t.size) : '', `${t.seeders ?? 0} ↑`, t.createdAt ? timeAgo(t.createdAt) : ''].filter(Boolean).join(' · ')}
                chip={episodeCode(t.season, t.episode) ? { text: episodeCode(t.season, t.episode)!, tone: 'ok' } : t.year ? { text: String(t.year), tone: 'dl' } : undefined} />
            ))}
          </div>
        )}
      </section>
    );
  }
  return (
    <section className="panel ornate rail-section rail-plex">
      <SectionArt kind={RAIL_ART[icon] ?? 'film'} top />
      <div className="panel-title">
        <span className="title-icon">{icon}</span><span className="rail-name">{title}</span>
        <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
          <ViewSwitch view={view} onChange={setView} />
          <Link to={to} className="rail-all">Tout voir →</Link>
          <button type="button" className="secondary rail-btn" onClick={() => scroll(-1)} aria-label="Précédent">‹</button>
          <button type="button" className="secondary rail-btn" onClick={() => scroll(1)} aria-label="Suivant">›</button>
        </div>
      {toolbar && <div className="rail-toolbar">{toolbar}</div>}
      </div>
      <div className="rail" ref={ref}>
        {loading && items.length === 0 && Array.from({ length: 8 }, (_, i) => <span key={i} className="skeleton-card"><span className="skeleton-poster" /><span className="skeleton-line" /></span>)}
        {items.map((t) => <PosterCard key={t.id} t={t} />)}
      </div>
    </section>
  );
}

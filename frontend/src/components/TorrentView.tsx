import Emo from './Emo';
import MetaChips from './MetaChips';
import PosterTags from './PosterTags';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { formatBytes, formatNumber } from '../lib/format';
import { timeAgo } from '../lib/time';
import { episodeCode, seasonEpisodeOf } from '../lib/frText';
import { useFavorites } from '../lib/favorites';
import { resolveContentKind } from '../lib/categoryKind';
import { downloadTorrent } from '../lib/download';
import { VIEW_MODES, type ViewMode } from '../lib/viewMode';
import { CATEGORY_STYLE } from './Layout';
import CategoryTag from './CategoryTag';
import UserLink from './UserLink';
import { TorrentHover } from './TorrentLink';
import { FavoriteStar, HealthDot } from './TorrentBits';
import TorrentGroups from './TorrentGroups';
import CopyButton from './CopyButton';
import PlayOnTvButton from './PlayOnTvButton';
import { thumb } from '../lib/thumb';

const VIDEO_KINDS = new Set(['FILM', 'SERIE', 'XXX', 'DOCUMENT']);

/** Sélecteur d'affichage (liste / détails / grille / affiches / compact), à mettre dans la barre d'outils d'une liste. */
export function ViewSwitcher({ value, onChange, modes }: { value: ViewMode; onChange: (v: ViewMode) => void; modes?: ViewMode[] }) {
  return (
    <div className="view-toggle" role="group" aria-label="Affichage de la liste">
      {VIEW_MODES.filter((m) => !modes || modes.includes(m.id)).map((m) => (
        <button key={m.id} type="button" className={value === m.id ? 'on' : ''} onClick={() => onChange(m.id)} title={`${m.label} — ${m.hint}`} aria-pressed={value === m.id}>
          <span aria-hidden="true"><Emo e={m.icon} size={16} /></span>
          <span className="view-toggle-label">{m.label}</span>
        </button>
      ))}
    </div>
  );
}

export interface TorrentViewProps {
  items: any[];
  view: ViewMode;
  /** Affichage « liste » : en-têtes triables (champ de tri côté serveur) quand `onSort` est fourni. */
  sort?: string;
  order?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  /** À la place de l'étoile « à télécharger plus tard » (ex. un bouton Retirer sur la page des favoris). */
  leading?: (t: any) => ReactNode;
  /** Infos propres à une page (« Mis de côté », « Ajouté par »...) : colonnes en liste, petites lignes ailleurs. */
  extraColumns?: { header: string; render: (t: any) => ReactNode }[];
  /** Boutons supplémentaires à côté de « Visionner » / « Télécharger ». */
  rowActions?: (t: any) => ReactNode;
  hideUploader?: boolean;
  /** Cache la ligne « N torrents · taille totale » en tête de liste. */
  hideSummary?: boolean;
  /** Toutes les pages : nombre et taille totale des torrents qui correspondent aux filtres, et catalogue complet du site. */
  allResults?: { count: number; size: number } | null;
  catalog?: { count: number; size: number } | null;
  empty?: ReactNode;
}

const COLUMNS: { label: string; sort: string; key: 'cat' | 'name' | 'date' | 'size' | 'cm' | 'dl' | 's' | 'l' | 'up' }[] = [
  { label: 'Catégorie', sort: 'categorie', key: 'cat' },
  { label: 'Nom', sort: 'nom', key: 'name' },
  { label: 'Ajouté', sort: 'date', key: 'date' },
  { label: 'Taille', sort: 'taille', key: 'size' },
  { label: '💬', sort: '', key: 'cm' },
  { label: 'Compl.', sort: '', key: 'dl' },
  { label: 'S', sort: 'seeders', key: 's' },
  { label: 'L', sort: 'leechers', key: 'l' },
  { label: 'Uploader', sort: 'uploader', key: 'up' },
];

/** Icône / couleur de la catégorie du torrent (la sienne si elle en a une, sinon celle de sa catégorie principale). */
const styleOf = (t: any) => CATEGORY_STYLE[t.category?.slug ?? ''] ?? CATEGORY_STYLE[t.category?.parent?.slug ?? ''];

/** `quality` = false : la résolution et le HDR sont déjà dans les pastilles sous le titre (MetaChips), on ne les répète pas. */
function Badges({ t, quality = true }: { t: any; quality?: boolean }) {
  return (
    <>
      {t.freeleech && <span className="badge freeleech">FL</span>}{' '}
      {t.doubleUpload && <span className="badge double">2x</span>}{' '}
      {quality && t.resolution && <span className="badge new">{t.resolution}</span>}{' '}
      {quality && t.hdr && <span className="badge double">HDR</span>}
      {t.status === 'DEAD' && <span className="badge" style={{ background: 'rgba(224,90,90,0.2)', color: 'var(--danger)' }}>☠️ Mort</span>}
    </>
  );
}

function Seeds({ t }: { t: any }) {
  return (
    <>
      <HealthDot seeders={t.seeders ?? 0} />
      <span style={{ color: 'var(--success)' }}>{t.seeders ?? 0}</span>
      <span className="muted">&nbsp;/&nbsp;</span>
      <span style={{ color: 'var(--danger)' }}>{t.leechers ?? 0}</span>
    </>
  );
}

function Cover({ t, className }: { t: any; className?: string }) {
  const catStyle = styleOf(t);
  return t.coverImage
    ? <img className={className ?? 'poster'} src={thumb(t.coverImage, 420)} alt="" loading="lazy" />
    : <div className="poster-fallback">{catStyle?.icon ?? '📦'}</div>;
}

/**
 * La liste de torrents du site, dans l'affichage choisi par le membre (voir lib/viewMode.ts) : un seul composant pour
 * Parcourir, les favoris, les collections, les fiches membres... afin qu'un torrent s'affiche pareil partout.
 * Chaque champ est facultatif : une liste qui n'a pas (encore) tous les détails s'affiche quand même proprement.
 */
export default function TorrentView(props: TorrentViewProps) {
  const total = props.items.reduce((n, t) => n + (Number(t.size) || 0), 0);
  return (
    <>
      {props.items.length > 0 && !props.hideSummary && (
        <div className="tv-summary" role="status">
          <span><strong>{props.items.length}</strong> torrent{props.items.length > 1 ? 's' : ''} affiché{props.items.length > 1 ? 's' : ''}</span>
          <span>Taille totale : <strong>{formatBytes(total)}</strong></span>
          {props.allResults && props.allResults.count > props.items.length && props.allResults.count !== props.catalog?.count && (
            <span title="Tous les torrents qui correspondent à ta recherche et à tes filtres, sur toutes les pages">Tous les résultats : <strong>{formatNumber(props.allResults.count)}</strong> · <strong>{formatBytes(props.allResults.size)}</strong></span>
          )}
          {props.catalog && (
            <span title="Tous les torrents du site que tu peux voir">Catalogue complet : <strong>{formatNumber(props.catalog.count)}</strong> torrent{props.catalog.count > 1 ? 's' : ''} · <strong>{formatBytes(props.catalog.size)}</strong></span>
          )}
        </div>
      )}
      <TorrentViewBody {...props} />
    </>
  );
}

function TorrentViewBody(props: TorrentViewProps) {
  const { items, view, empty } = props;
  const favorites = useFavorites();
  const isStaff = ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(useAuthStore((s) => s.user?.role) ?? '');

  const star = (t: any) => props.leading
    ? props.leading(t)
    : favorites.enabled ? <FavoriteStar active={favorites.ids.has(t.id)} onToggle={() => favorites.toggle(t.id)} /> : null;

  const actions = (t: any) => (
    <>
      {VIDEO_KINDS.has(resolveContentKind(t.category, t.category?.parent) ?? '') && (t.fileList || t.fileCount > 0) && <PlayOnTvButton compact torrentId={t.id} fileList={t.fileList} title={t.name} />}
      <button type="button" className="icon-btn icon-btn-sq" title="Télécharger le .torrent" onClick={() => downloadTorrent(t.id, t.name)}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M5 21h14" />
        </svg>
      </button>
      {props.rowActions?.(t)}
    </>
  );

  const titleLink = (t: any) => (
    <TorrentHover id={t.id}>
      <Link to={`/torrents/${t.id}`}>{t.name}</Link>
    </TorrentHover>
  );

  const extras = (t: any) => props.extraColumns?.map((c) => (
    <span key={c.header} className="tv-extra"><span className="muted">{c.header} :</span> {c.render(t)}</span>
  ));

  if (items.length === 0) return <div className="muted tv-empty">{empty ?? 'Aucun résultat.'}</div>;

  // ------------------------------------------------------------------ groupé (releases d'un même contenu réunies)
  if (view === 'grouped') {
    return (
      <TorrentGroups
        items={items}
        star={(t) => <span className="vg-star">{star(t)}</span>}
        actions={(t) => (
          <>
            {VIDEO_KINDS.has(resolveContentKind(t.category, t.category?.parent) ?? '') && (t.fileList || t.fileCount > 0) && <PlayOnTvButton compact torrentId={t.id} fileList={t.fileList} title={t.name} />}
            {props.rowActions?.(t)}
          </>
        )}
      />
    );
  }

  // ------------------------------------------------------------------ liste (tableau)
  if (view === 'list') {
    const cols = COLUMNS.filter((c) => !(c.key === 'up' && props.hideUploader));
    return (
      <div style={{ overflowX: 'auto' }}>
        <table className="tv-table">
          <thead>
            <tr>
              {cols.map((c) => (
                <th
                  key={c.key}
                  className={props.onSort && c.sort ? `sortable${props.sort === c.sort ? ' sorted' : ''}` : undefined}
                  onClick={props.onSort && c.sort ? () => props.onSort!(c.sort) : undefined}
                  title={c.key === 'cm' ? 'Commentaires' : c.key === 'dl' ? 'Téléchargements complétés' : props.onSort && c.sort ? `Trier par ${c.label.toLowerCase()}` : undefined}
                  // Toutes les colonnes sauf « Nom » se réduisent à leur contenu : « Nom » absorbe l'espace restant.
                  style={c.key === 'name' ? undefined : { width: '1%', whiteSpace: 'nowrap' }}
                >
                  {c.label}{props.onSort && c.sort && <span className="sort-arrow">{props.sort === c.sort ? (props.order === 'asc' ? '▲' : '▼') : '⇅'}</span>}
                </th>
              ))}
              {props.extraColumns?.map((c) => <th key={c.header} style={{ width: '1%', whiteSpace: 'nowrap' }}>{c.header}</th>)}
              <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((t) => {
              const catStyle = styleOf(t);
              return (
                <tr key={t.id} data-tv-item>
                  <td className="cat-cell" style={{ whiteSpace: 'nowrap' }}>
                    {t.category?.imageUrl
                      ? <img loading="lazy" decoding="async" src={thumb(t.category.imageUrl, 160)} alt={t.category.name} title={t.category.name} style={{ height: 22, maxWidth: 80, objectFit: 'contain' }} />
                      : <CategoryTag category={t.category} />}
                  </td>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      {star(t)}
                      {t.coverImage
                        ? <img loading="lazy" decoding="async" src={thumb(t.coverImage, 420)} alt="" style={{ width: 32, height: 44, objectFit: 'cover', borderRadius: 3, flexShrink: 0 }} />
                        : <span className="category-swatch" style={{ background: `${(catStyle?.color ?? '#e0b84a')}26` }}>{catStyle?.icon ?? '📦'}</span>}
                      <span>
                        {isStaff && <Link to={`/torrents/${t.id}?edit=1`} title="Modifier / supprimer (staff)" style={{ marginRight: 6 }}>✏️</Link>}
                        {titleLink(t)}<CopyButton text={t.name} title="Copier le nom de la release" />{' '}
                        <Badges t={t} quality={false} />
                        <MetaChips t={t} className="tv-meta-chips" />
                        {t.reason && <div className="tv-reason">✨ {t.reason}</div>}
                      </span>
                    </div>
                  </td>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>{t.createdAt ? timeAgo(t.createdAt) : ''}</td>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>{formatBytes(t.size)}</td>
                  <td className="muted" style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>{t._count?.comments ?? 0}</td>
                  <td className="muted" style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>{t.completedCount ?? 0}</td>
                  <td style={{ color: 'var(--success)', whiteSpace: 'nowrap' }}><HealthDot seeders={t.seeders ?? 0} />{t.seeders ?? 0}</td>
                  <td style={{ color: 'var(--danger)' }}>{t.leechers ?? 0}</td>
                  {!props.hideUploader && <td className="muted">{t.anonymousUpload ? 'Anonyme' : t.uploader ? <UserLink user={t.uploader} /> : '—'}</td>}
                  {props.extraColumns?.map((c) => <td key={c.header} className="muted" style={{ whiteSpace: 'nowrap' }}>{c.render(t)}</td>)}
                  <td style={{ whiteSpace: 'nowrap' }}><div className="row" style={{ gap: 4 }}>{actions(t)}</div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  // ------------------------------------------------------------------ confortable (lignes aérées : titre, saison / épisode, note, qualité, santé, téléchargement)
  if (view === 'comfortable') {
    return (
      <div className="tv-comfy">
        {items.map((t) => {
          const se = seasonEpisodeOf(t);
          const ep = episodeCode(se.season, se.episode);
          const title: string | null = t.displayTitle ?? null;
          const seeders = t.seeders ?? 0, leechers = t.leechers ?? 0;
          const total = seeders + leechers;
          const seedPct = total > 0 ? Math.round((seeders / total) * 100) : 0;
          return (
            <article key={t.id} className="tv-comfy-row" data-tv-item>
              <Link to={`/torrents/${t.id}`} className="tv-comfy-poster" tabIndex={-1} aria-hidden="true"><Cover t={t} /></Link>
              <div className="tv-comfy-main">
                <div className="tv-comfy-line1">
                  {star(t)}
                  <CategoryTag category={t.category} />
                  {title ? <TorrentHover id={t.id}><Link to={`/torrents/${t.id}`} className="tv-comfy-title">{title}</Link></TorrentHover> : <span className="tv-comfy-title">{titleLink(t)}</span>}
                  {ep && <span className="tv-chip tv-chip-ep" title="Saison / épisode">{ep}</span>}
                  {t.year && <span className="tv-comfy-year">{t.year}</span>}
                  {t.rating && <span className="tv-chip tv-chip-star" title="Note de la fiche">★ {Number(t.rating).toFixed(1).replace('.', ',')}<small>/{t.ratingMax ?? 10}</small></span>}
                  {isStaff && <Link to={`/torrents/${t.id}?edit=1`} title="Modifier / supprimer (staff)">✏️</Link>}
                </div>
                {title && <div className="tv-comfy-release"><TorrentHover id={t.id}><Link to={`/torrents/${t.id}`}>{t.name}</Link></TorrentHover><CopyButton text={t.name} title="Copier le nom de la release" /></div>}
                <div className="tv-comfy-tags"><MetaChips t={t} className="tv-meta-chips" omit={title ? ['ep', 'ep2', 'yr'] : []} /> <Badges t={t} quality={false} /></div>
                {t.reason && <div className="tv-reason">✨ {t.reason}</div>}
                {props.extraColumns && props.extraColumns.length > 0 && <div className="muted tv-detail-foot">{extras(t)}</div>}
              </div>
              <div className="tv-comfy-stats">
                <div className="tv-comfy-size">{formatBytes(t.size)}</div>
                <div className="muted tv-comfy-age">{t.createdAt ? timeAgo(t.createdAt) : ''}</div>
                <div className="tv-comfy-sl" title="Seeders · leechers"><span className="up">↑ {seeders}</span> <span className="down">↓ {leechers}</span></div>
                <div className="muted tv-comfy-done" title="Téléchargements complétés">{t.completedCount ?? 0} compl.</div>
                <div className="tv-bar" role="img" aria-label={`${seeders} seeders, ${leechers} leechers`} title={`${seeders} seeders · ${leechers} leechers`}><span className="seed" style={{ width: `${seedPct}%` }} /><span className="leech" style={{ width: `${total > 0 ? 100 - seedPct : 0}%` }} /></div>
                <div className="muted tv-comfy-foot"><span title="Commentaires">💬 {t._count?.comments ?? 0}</span>{!props.hideUploader && <> · par {t.anonymousUpload ? 'Anonyme' : t.uploader ? <UserLink user={t.uploader} /> : '—'}</>}</div>
              </div>
              <div className="tv-comfy-actions">{actions(t)}</div>
            </article>
          );
        })}
      </div>
    );
  }

  // ------------------------------------------------------------------ détails (grandes lignes)
  if (view === 'details') {
    return (
      <div className="tv-details">
        {items.map((t) => (
          <article key={t.id} className="tv-detail-card" data-tv-item>
            <Link to={`/torrents/${t.id}`} className="tv-detail-poster" tabIndex={-1} aria-hidden="true"><Cover t={t} /></Link>
            <div className="tv-detail-main">
              <div className="tv-detail-title">{star(t)}{titleLink(t)}<CopyButton text={t.name} title="Copier le nom de la release" /></div>
              <div className="tv-detail-badges"><CategoryTag category={t.category} /> <Badges t={t} quality={false} /></div>
              <MetaChips t={t} className="tv-meta-chips" />
              {t.synopsis && <p className="tv-detail-synopsis">{t.synopsis}</p>}
              {t.reason && <div className="tv-reason">✨ {t.reason}</div>}
              <div className="muted tv-detail-foot">
                {!props.hideUploader && <>{t.anonymousUpload ? 'Anonyme' : t.uploader ? <UserLink user={t.uploader} /> : null}{(t.anonymousUpload || t.uploader) && t.createdAt ? ' · ' : ''}</>}
                {t.createdAt && timeAgo(t.createdAt)}
                {extras(t)}
              </div>
            </div>
            <div className="tv-detail-side">
              <div className="tv-detail-stats"><Seeds t={t} /></div>
              <div className="muted">{formatBytes(t.size)}</div>
              <div className="muted" style={{ fontSize: 12 }} title="Commentaires · téléchargements complétés">💬 {t._count?.comments ?? 0} · ✔ {t.completedCount ?? 0}</div>
              <div className="row" style={{ gap: 4 }}>{actions(t)}</div>
            </div>
          </article>
        ))}
      </div>
    );
  }

  // ------------------------------------------------------------------ compact (une ligne fine)
  if (view === 'compact') {
    const hd = (field: string, label: string, cls: string, title?: string) => (
      <span
        className={`${cls}${props.onSort ? ' sortable' : ''}${props.sort === field ? ' sorted' : ''}`}
        title={props.onSort ? `Trier par ${label.toLowerCase()}` : title}
        onClick={props.onSort ? () => props.onSort!(field) : undefined}
      >
        {label}{props.onSort && <span className="sort-arrow">{props.sort === field ? (props.order === 'asc' ? '▲' : '▼') : '⇅'}</span>}
      </span>
    );
    return (
      <div className="tv-compact">
        <div className="tv-compact-row tv-compact-head" aria-hidden="true">
          <span className="tv-compact-lead" />
          <span className="tv-compact-icon" />
          {hd('nom', 'Nom / Qualité', 'tv-compact-main')}
          {props.extraColumns?.map((c) => <span key={c.header} className="tv-compact-extra">{c.header}</span>)}
          {hd('taille', 'Taille', 'tv-compact-size')}
          <span className="tv-compact-counts" title="Commentaires · téléchargements complétés">💬 / Compl.</span>
          {hd('seeders', 'S / L', 'tv-compact-seeds', 'Seeders / leechers')}
          {hd('date', 'Ajouté', 'tv-compact-age')}
          <span className="tv-compact-actions">Actions</span>
        </div>
        {items.map((t) => {
          return (
            <div key={t.id} className="tv-compact-row" data-tv-item>
              <span className="tv-compact-lead">{star(t)}</span>
              <span className="tv-compact-icon" title={t.category?.name}>{styleOf(t)?.icon || '📦'}</span>
              <span className="tv-compact-main">
                <span className="tv-compact-name">{titleLink(t)}<CopyButton text={t.name} title="Copier le nom de la release" /></span>
                <span className="tv-compact-badges"><Badges t={t} quality={false} /><MetaChips t={t} limit={6} className="tv-meta-chips tv-compact-chips" /></span>
              </span>
              {/* Sur ordinateur ce conteneur « disparaît » (display: contents) : les colonnes restent alignées. Sur téléphone, il forme la 2e ligne. */}
              <span className="tv-compact-meta">
                {props.extraColumns?.map((c) => <span key={c.header} className="muted tv-compact-extra">{c.render(t)}</span>)}
                <span className="muted tv-compact-size">{formatBytes(t.size)}</span>
                <span className="muted tv-compact-counts" title="Commentaires · complétés">💬{t._count?.comments ?? 0} ✔{t.completedCount ?? 0}</span>
                <span className="tv-compact-seeds"><Seeds t={t} /></span>
                <span className="muted tv-compact-age">{t.createdAt ? timeAgo(t.createdAt) : ''}</span>
              </span>
              <span className="row tv-compact-actions" style={{ gap: 4 }}>{actions(t)}</span>
            </div>
          );
        })}
      </div>
    );
  }

  // ------------------------------------------------------------------ grille (cartes) / affiches (images seules)
  const postersOnly = view === 'posters';
  return (
    <div className={`poster-grid ${postersOnly ? 'tv-posters' : 'tv-grid'}`}>
      {items.map((t) => (
        <TorrentHover key={t.id} id={t.id} inline={false}>
          <Link to={`/torrents/${t.id}`} className="poster-card" data-tv-item>
            <div className="poster-art"><Cover t={t} /><PosterTags t={t} /></div>
            <div className="poster-badges">
              <CategoryTag category={t.category} />
              {t.freeleech && <span className="badge freeleech">FL</span>}
              {t.doubleUpload && <span className="badge double">2x</span>}
            </div>
            {favorites.enabled && !props.leading && (
              <div className="poster-fav"><FavoriteStar active={favorites.ids.has(t.id)} onToggle={() => favorites.toggle(t.id)} /></div>
            )}
            {props.leading && <div className="poster-fav">{props.leading(t)}</div>}
            <div className="poster-body">
              <div className="poster-title">{t.name}</div>
              <div className="muted" style={{ fontSize: 11, marginTop: 4, display: 'flex', alignItems: 'center' }}>
                <Seeds t={t} />
                <span style={{ marginLeft: 'auto' }}>{formatBytes(t.size)}</span>
              </div>
              {t.reason && <div className="tv-reason tv-reason-card">✨ {t.reason}</div>}
              {extras(t)}
            </div>
          </Link>
        </TorrentHover>
      ))}
    </div>
  );
}

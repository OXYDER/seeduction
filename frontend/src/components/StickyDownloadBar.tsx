import { RefObject, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatBytes } from '../lib/format';
import CategoryTag from './CategoryTag';
import PlayOnTvButton from './PlayOnTvButton';
import { FavoriteStar } from './TorrentBits';
import { thumb } from '../lib/thumb';

/**
 * Barre collée sous l'en-tête (affiche, titre, taille, seeders, visionner, favori, télécharger) qui apparaît quand les boutons principaux de la fiche
 * (repérés par `anchorRef`) sortent de l'écran en défilant. Placée d'après la hauteur et la largeur réelles de l'en-tête : elle ne peut plus passer derrière.
 */
export default function StickyDownloadBar({
  torrent, anchorRef, onDownload, favoriteEnabled, favorite, onToggleFavorite, playable,
}: {
  torrent: { id: string; name: string; category?: any; coverImage?: string | null; size?: number | string; seeders?: number; leechers?: number; resolution?: string | null; language?: string | null; fileList?: { path: string; size: number }[] | null };
  anchorRef: RefObject<HTMLElement>;
  onDownload: () => void;
  favoriteEnabled: boolean;
  favorite: boolean;
  onToggleFavorite: () => void;
  /** Vidéo : on propose aussi de la visionner. */
  playable?: boolean;
}) {
  const [box, setBox] = useState<{ show: boolean; top: number; left: number; right: number }>({ show: false, top: 0, left: 0, right: 0 });

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const anchor = anchorRef.current;
      if (!anchor) return;
      const head = document.querySelector('.shell .top-sticky, .shell-main > .side-topbar');
      const h = head?.getBoundingClientRect();
      const top = Math.max(0, Math.round(h?.bottom ?? 0)); // un en-tête qui n'est pas collé finit par sortir de l'écran : la barre va alors tout en haut
      const next = { show: anchor.getBoundingClientRect().bottom < top, top, left: Math.max(0, Math.round(h?.left ?? 0)), right: Math.max(0, Math.round(h ? document.documentElement.clientWidth - h.right : 0)) };
      setBox((c) => (c.show === next.show && c.top === next.top && c.left === next.left && c.right === next.right ? c : next));
    };
    const ask = () => { if (!frame) frame = requestAnimationFrame(measure); };
    measure();
    window.addEventListener('scroll', ask, { passive: true });
    window.addEventListener('resize', ask);
    // L'en-tête se compacte au défilement : on suit sa hauteur pour que la barre reste collée à lui.
    const head = document.querySelector('.shell .top-sticky, .shell-main > .side-topbar');
    const watch = head && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(ask) : null;
    if (head) watch?.observe(head);
    return () => { watch?.disconnect(); window.removeEventListener('scroll', ask); window.removeEventListener('resize', ask); if (frame) cancelAnimationFrame(frame); };
  }, [anchorRef]);

  const facts = [torrent.resolution, torrent.language, torrent.size != null ? formatBytes(torrent.size) : null].filter(Boolean).join(' · ');

  return createPortal(
    <div className={`sticky-dl-bar${box.show ? ' show' : ''}`} style={{ top: box.top, left: box.left, right: box.right }} aria-hidden={!box.show}>
      <div className="sticky-dl-inner">
        {torrent.coverImage && <img className="sticky-dl-poster" loading="lazy" decoding="async" src={thumb(torrent.coverImage, 160)} alt="" />}
        <CategoryTag category={torrent.category} />
        <span className="sticky-dl-title">
          <strong>{torrent.name}</strong>
          <small>{facts}{torrent.seeders != null && <> · <span style={{ color: 'var(--success)' }}>▲ {torrent.seeders}</span> <span style={{ color: 'var(--danger)' }}>▼ {torrent.leechers ?? 0}</span></>}</small>
        </span>
        {box.show && (
          <div className="row sticky-dl-actions">
            {favoriteEnabled && <FavoriteStar active={favorite} onToggle={onToggleFavorite} size={22} />}
            {playable && <PlayOnTvButton torrentId={torrent.id} fileList={torrent.fileList} title={torrent.name} compact label="▶ Visionner" />}
            <button type="button" className="download-btn" onClick={onDownload}>⬇ Télécharger</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

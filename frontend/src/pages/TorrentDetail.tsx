import ReleaseTags from '../components/ReleaseTags';
import FacetChips from '../components/FacetChips';
import QuebecBadge from '../components/QuebecBadge';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import UserLink from '../components/UserLink';
import Avatar from '../components/Avatar';
import { releaseGroup, teamSlug } from '../lib/releaseGroup';
import { timeAgo } from '../lib/time';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import StaffTorrentPanel from '../components/StaffTorrentPanel';
import TorrentPeers from '../components/TorrentPeers';
import TorrentCompletion from '../components/TorrentCompletion';
import TorrentFixes from '../components/TorrentFixes';
import SeriesFollowButton from '../components/SeriesFollowButton';
import StaffQueueBanner from '../components/StaffQueueBanner';
import OwnerReviewBanner from '../components/OwnerReviewBanner';
import CopyButton from '../components/CopyButton';
import TorrentComments from '../components/TorrentComments';
import TorrentSocial from '../components/TorrentSocial';
import ReportButton from '../components/ReportButton';
import { ShareToWall } from '../components/Wall';
import { api } from '../api/client';
import { useAuthStore } from '../store/auth';
import { bbcodeToHtml } from '../lib/bbcode';
import TorrentVersions from '../components/TorrentVersions';
import NfoPanel from '../components/NfoPanel';
import InstallNotes from '../components/InstallNotes';
import StickyDownloadBar from '../components/StickyDownloadBar';
import PlayOnTvButton from '../components/PlayOnTvButton';
import SubtitlesPanel from '../components/SubtitlesPanel';
import { CATEGORY_STYLE } from '../components/Layout';
import { applyCategoryAccent } from '../lib/theme';
import TorrentHero from '../components/TorrentHero';
import WhereToWatch from '../components/WhereToWatch';
import TorrentRelated from '../components/TorrentRelated';
import Recommended from '../components/Recommended';
import { FavoriteStar, HealthDot } from '../components/TorrentBits';
import { useFavorites } from '../lib/favorites';
import { usePageBackdrop } from '../lib/backdrop';
import TrailerPlayer, { hasTrailer } from '../components/TrailerPlayer';
import { useTheme } from '../lib/theme';
import { formatBytes } from '../lib/format';
import FileTree from '../components/FileTree';
import { resolveContentKind } from '../lib/categoryKind';
import { useCrumbTitle } from '../store/crumbs';
import Loading from '../components/Loading';
import TorrentGallery from '../components/TorrentGallery';
import { thumb } from '../lib/thumb';
import { FlNotice } from '../components/FlTag';

// Types de contenu pour lesquels « Ouvrir dans le lecteur Seeduction » a un sens (vidéo à regarder).
const VIDEO_KINDS = new Set(['FILM', 'SERIE', 'XXX', 'DOCUMENT']);

export default function TorrentDetail() {
  const { id } = useParams();
  const justUploaded = (useLocation().state as { justUploaded?: boolean } | null)?.justUploaded;
  const [torrent, setTorrent] = useState<any>(null);
  const [loadError, setLoadError] = useState('');
  const theme = useTheme();
  const [tab, setTab] = useState<'overview' | 'files' | 'comments' | 'related' | 'nfo' | 'peers' | 'completion'>('overview');
  const [trailerOpen, setTrailerOpen] = useState(false);
  const downloadAnchorRef = useRef<HTMLDivElement>(null);
  usePageBackdrop(torrent ? (torrent.metadata?.backdrop ?? torrent.coverImage ?? null) : null);
  const bannerUrl = torrent ? ((torrent.metadata?.backdrop ?? torrent.coverImage ?? '') as string).replace(/["'()\s]/g, '') : '';
  const user = useAuthStore((s) => s.user);
  const favorites = useFavorites();
  const [searchParams] = useSearchParams();
  const isStaff = ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(user?.role ?? '');
  const [editSignal, setEditSignal] = useState(0);
  const [myCollections, setMyCollections] = useState<any[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [addedTo, setAddedTo] = useState<Set<string>>(new Set());
  const [tokenUntil, setTokenUntil] = useState<string | null>(null);
  const [tokenMsg, setTokenMsg] = useState('');

  useEffect(() => {
    setLoadError('');
    api.get(`/torrents/${id}`).then((r) => setTorrent(r.data)).catch((err) => setLoadError(err.response?.data?.message ?? 'Torrent introuvable'));
  }, [id]);

  useEffect(() => {
    if (!user || !id) return;
    api.get(`/bonus/token/${id}`).then((r) => setTokenUntil(r.data.activeUntil)).catch(() => {});
  }, [user, id]);

  async function spendToken() {
    setTokenMsg('');
    try {
      const { data } = await api.post(`/bonus/token/${id}`);
      setTokenUntil(data.expiresAt);
    } catch (err: any) {
      setTokenMsg(err.response?.data?.message ?? 'Impossible d\'utiliser un jeton');
    }
  }

  useEffect(() => {
    if (!user) return;
    api.get('/collections/mine').then((r) => setMyCollections(r.data)).catch(() => {});
  }, [user]);

  // « L'accent suit la catégorie » (option cochable, voir ThemeSwitcher) : sans effet si elle est désactivée.
  const topCategorySlug = torrent?.category?.parent?.slug ?? torrent?.category?.slug ?? null;
  useCrumbTitle(torrent?.name, [torrent?.category?.parent, torrent?.category].filter(Boolean).map((c: any) => ({ label: c.name, to: `/browse?categoryId=${c.id}` })));
  useEffect(() => {
    applyCategoryAccent(topCategorySlug ? CATEGORY_STYLE[topCategorySlug]?.color ?? null : null);
    return () => applyCategoryAccent(null);
  }, [topCategorySlug]);

  async function addToCollection(collectionId: string) {
    await api.post(`/collections/${collectionId}/items`, { torrentId: id });
    setAddedTo((prev) => new Set(prev).add(collectionId));
  }

  async function download() {
    const res = await api.get(`/torrents/${id}/download`, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${torrent.name}.torrent`;
    a.click();
  }

  if (loadError) {
    return (
      <div className="panel">
        <p>{loadError}</p>
        <Link to="/profile"><button type="button">Aller à mon profil</button></Link>{' '}
        <Link to="/browse" className="muted">← Retour au catalogue</Link>
      </div>
    );
  }
  if (!torrent) return <Loading />;


  const synopsis: string | null = torrent.metadata?.overview ?? null;
  // Catégorie principale déduite de l'inclusion du parent (voir torrents.service.ts) : nécessaire au repli d'une
  // sous-catégorie qui n'a pas son propre type de contenu.
  const contentKind = resolveContentKind(torrent.category, torrent.category?.parent);
  const isVideoKind = VIDEO_KINDS.has(contentKind ?? '');
  // Cote d'âge (TMDB) des films et séries : « G », « 8+ », « 13+ »… ; rien quand aucune cote n'est connue.
  const minAge = torrent.metadata?.minAge;
  const ageBadge = isVideoKind && typeof minAge === 'number' && minAge >= 0 ? <span className="badge age" title="Cote d'âge">{minAge === 0 ? 'G' : `${minAge}+`}</span> : null;

  const uploadedBanner = justUploaded && (
    <div className="panel ornate">
      <strong>✅ Torrent envoyé — en attente d'approbation du staff.</strong>
      <p className="muted" style={{ margin: '6px 0 0' }}>
        Seeduction a nettoyé ton fichier : trackers externes retirés, torrent marqué privé. L'empreinte du torrent a changé,
        donc <strong>télécharge-le ci-dessous depuis Seeduction</strong> (il contient ton announce avec ta passkey) et ajoute-le
        à ton client pour le seeder — ton fichier .torrent d'origine ne fonctionnera pas ici.
      </p>
    </div>
  );

  // Boutons d'action : téléchargement/lecture en haut (même hauteur que Bande-annonce), le reste (note, merci,
  // jeton, collection, signaler, favoris) sur une deuxième rangée — les mêmes dans les deux mises en page.
  const primaryActions = user && (
    <>
      <button onClick={download} className="download-btn">⬇ Télécharger le .torrent</button>
      {isVideoKind && <PlayOnTvButton torrentId={torrent.id} fileList={torrent.fileList} title={torrent.name} />}
    </>
  );
  const secondaryActions = user && (
    <div className="row" style={{ gap: 8, position: 'relative', flexWrap: 'wrap' }}>
      <TorrentSocial torrentId={torrent.id} seeders={torrent.seeders} isUploader={torrent.uploader?.id === user.id} />
      {!torrent.freeleech && (tokenUntil
        ? <span className="badge freeleech" title="Jeton freeleech actif">🎟️ Freeleech pour toi jusqu'au {new Date(tokenUntil).toLocaleDateString('fr-FR')}</span>
        : <button className="secondary" onClick={spendToken} title="Son téléchargement ne compte pas dans ton ratio pendant 7 jours">🎟️ Utiliser un jeton</button>)}
      <button className="secondary" onClick={() => setAddOpen((v) => !v)}>📚 Collection</button>
      <SeriesFollowButton torrentId={torrent.id} />
      {torrent.uploader?.id !== user.id && <ReportButton targetType="torrent" targetId={torrent.id} />}
      {torrent.status === 'APPROVED' && <ShareToWall torrentId={torrent.id} />}
      {addOpen && (
        <div className="panel ornate" style={{ position: 'absolute', left: 0, top: '110%', width: 260, zIndex: 30, padding: 10, background: 'var(--bg-panel-raised)' }}>
          {myCollections.length === 0 && <p className="muted" style={{ margin: 0 }}>Crée d'abord une collection.</p>}
          {myCollections.map((c) => (
            <button
              key={c.id}
              className="secondary"
              style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 4 }}
              disabled={addedTo.has(c.id)}
              onClick={() => addToCollection(c.id)}
            >
              {addedTo.has(c.id) ? '✓ ' : ''}{c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const staffBanner = isStaff && <StaffQueueBanner key={`q-${torrent.id}`} torrent={torrent} onPatch={(patch) => setTorrent((t: any) => ({ ...t, ...patch }))} onEdit={() => setEditSignal((n) => n + 1)} />;

  const ownerEdit = !isStaff && !!torrent.isMine;
  const ownerBanner = ownerEdit && <OwnerReviewBanner key={`o-${torrent.id}`} torrent={torrent} onEdit={() => setEditSignal((n) => n + 1)} onPatch={(patch) => setTorrent((t: any) => ({ ...t, ...patch }))} />;
  const staffPanel = (isStaff || ownerEdit) && (
    <StaffTorrentPanel key={`staff-${torrent.id}`} owner={ownerEdit} torrent={torrent} startOpen={searchParams.get('edit') === '1'} openSignal={editSignal} onSaved={(patch) => setTorrent((t: any) => ({ ...t, ...patch }))} />
  );

  const descriptionPanel = torrent.description && (
    <div className="panel">
      <div className="bbcode-content" dangerouslySetInnerHTML={{ __html: bbcodeToHtml(torrent.description) }} />
    </div>
  );

  const filesPanel = (
    <>
      <div className="panel">
        <h3>Fichiers</h3>
        <FileTree files={torrent.fileList ?? []} />
      </div>
      {isVideoKind && user && <SubtitlesPanel torrentId={torrent.id} />}
    </>
  );

  const tokenError = tokenMsg && <div className="muted" style={{ color: 'var(--danger)' }}>{tokenMsg} — <a href="/bonus">boutique bonus</a></div>;

  // ---- Thème Prestige : page façon plateforme (grande affiche, actions, onglets) ----
  if (theme === 'prestige') {
    const hasRelated = torrent.metaSource === 'tmdb';
    const tabs = [
      { id: 'overview', label: 'Aperçu' },
      { id: 'files', label: `Fichiers${torrent.fileList?.length ? ` (${torrent.fileList.length})` : ''}` },
      { id: 'comments', label: 'Commentaires' },
      ...(hasRelated ? [{ id: 'related', label: 'Saga & épisodes' }] : []),
      { id: 'nfo', label: 'NFO' },
      ...(isStaff ? [{ id: 'peers', label: `Peers (${(torrent.seeders ?? 0) + (torrent.leechers ?? 0)})` }, { id: 'completion', label: `Complétés / non complétés (${torrent.completedCount ?? 0})` }] : []),
    ] as { id: typeof tab; label: string }[];

    return (
      <div className="detail-plex">
        {user && (
          <StickyDownloadBar
            torrent={torrent}
            anchorRef={downloadAnchorRef}
            playable={isVideoKind}
            onDownload={download}
            favoriteEnabled={favorites.enabled}
            favorite={favorites.ids.has(torrent.id)}
            onToggleFavorite={() => favorites.toggle(torrent.id)}
          />
        )}
        {staffBanner}
        {ownerBanner}
        {uploadedBanner}
        <section className="detail-head" style={{ ['--bd' as string]: bannerUrl ? `url("${bannerUrl}")` : 'none' }}>
          <div className="detail-poster">
            {torrent.coverImage ? <img src={thumb(torrent.coverImage, 840)} alt="" /> : <div className="poster-fallback">🎬</div>}
          </div>
          <div className="detail-info">
            <div className="hero-kicker">{torrent.category?.name}{torrent.status === 'PENDING' ? ' · en attente de validation' : ''}{torrent.status === 'DEAD' ? ' · ☠️ mort' : ''}</div>
            <h1>{torrent.name} <CopyButton text={torrent.name} title="Copier le nom de la release" /></h1>
            {torrent.quebecProduction && <QuebecBadge />}
            {torrent.infoHash && <div className="detail-hash" title="Empreinte (info-hash) du torrent"><span className="muted">Hash :</span> <code>{torrent.infoHash}</code> <CopyButton text={torrent.infoHash} title="Copier le hash" /></div>}
            <ReleaseTags torrent={torrent} />
            <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {torrent.doubleUpload && <span className="badge double">DOUBLE UPLOAD</span>}
              {ageBadge}
              {torrent.metadata?.tagline && <span className="muted" style={{ fontStyle: 'italic' }}>« {torrent.metadata.tagline} »</span>}
            </div>
            <FlNotice t={torrent} tokenUntil={tokenUntil} />
            <FacetChips attrs={torrent.attrs} categoryId={torrent.categoryId ?? torrent.category?.id} audioTracks={torrent.audioLanguages} />
            {synopsis && <p className="hero-synopsis">{synopsis}</p>}
            {(() => {
              const team = releaseGroup(String(torrent.name ?? '')) || torrent.releaseGroup || null;
              return (
                <div className="detail-credits">
                  <div className="dc-who" title="Membre qui a mis ce torrent en ligne">
                    {torrent.anonymousUpload ? <span className="dcw-av anon" aria-hidden="true">?</span> : <Avatar user={torrent.uploader} size={38} />}
                    <span className="dcw-txt"><small>Uploadé par</small><strong>{torrent.anonymousUpload ? 'Anonyme' : <UserLink user={torrent.uploader} />}</strong></span>
                  </div>
                  {torrent.createdAt && (
                    <div className="dc-date" title={`Mis en ligne sur Seeduction le ${new Date(torrent.createdAt).toLocaleString('fr-FR')}`}>
                      <span className="dcw-av date" aria-hidden="true">📅</span>
                      <span className="dcw-txt"><small>Partagé le</small><strong>{new Date(torrent.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</strong><em>{new Date(torrent.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · {timeAgo(torrent.createdAt)}</em></span>
                    </div>
                  )}
                  {team && (
                    <Link to={`/team/${teamSlug(team)}`} className="dc-team" title={`Team ${team} : voir toutes ses releases`}>
                      <span className="dcw-av team" aria-hidden="true">🛡️</span>
                      <span className="dcw-txt"><small>Team</small><strong>{team}</strong></span>
                    </Link>
                  )}
                </div>
              );
            })()}
            <div className="detail-stats">
              <span><HealthDot seeders={torrent.seeders} /><strong>{torrent.seeders}</strong> seeders</span>
              <span title="Membres qui téléchargent ce torrent en ce moment sans l'avoir terminé"><strong>{torrent.leechers}</strong> téléchargements non complétés</span>
              <span title="Téléchargements terminés"><strong>{torrent.completedCount}</strong> complétés</span>
              <span title="Commentaires"><strong>{torrent._count?.comments ?? 0}</strong> commentaires</span>
              {torrent.streamCompletedCount > 0 && <span><strong>{torrent.streamCompletedCount}</strong> lectures complétées</span>}
              <span><strong>{formatBytes(torrent.size)}</strong></span>
            </div>
            <div className="detail-actions-primary" ref={downloadAnchorRef}>
              {hasTrailer(torrent.metadata?.trailer) && (
                <button type="button" className="secondary" onClick={() => setTrailerOpen(true)}>▶ Bande-annonce</button>
              )}
              {primaryActions}
            </div>
            <div className="detail-actions" style={{ marginTop: 8 }}>
              {secondaryActions}
              {favorites.enabled && (
                <button type="button" className="secondary" onClick={() => favorites.toggle(torrent.id)}>
                  {favorites.ids.has(torrent.id) ? '★ Dans ma liste' : '☆ Ma liste'}
                </button>
              )}
            </div>
            {tokenError}
          </div>
        </section>

        {trailerOpen && hasTrailer(torrent.metadata?.trailer) && createPortal(
          <div className="trailer-modal" onClick={() => setTrailerOpen(false)}>
            <button type="button" className="secondary trailer-close" onClick={() => setTrailerOpen(false)}>✕ Fermer</button>
            <div className="trailer-modal-inner" onClick={(e) => e.stopPropagation()}>
              <TrailerPlayer trailer={torrent.metadata.trailer} />
            </div>
          </div>
        ,
          document.body,
        )}

        {staffPanel}

        <nav className="tabs" aria-label="Sections du torrent">
          {tabs.map((t) => <button key={t.id} type="button" className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}
        </nav>

        {tab === 'overview' && (
          <div className="grid" style={{ gap: 18 }}>
            <TorrentHero torrent={torrent} />
            {isVideoKind && <WhereToWatch torrentId={torrent.id} />}
            <TorrentGallery trailer={torrent.metadata?.trailer} images={[...new Set([torrent.metadata?.backdrop, ...(torrent.metadata?.gallery ?? [])].filter((u: unknown): u is string => typeof u === 'string' && !!u))]} title={['JEU', 'LOGICIEL'].includes(contentKind ?? '') ? "Captures d'écran" : contentKind === 'MUSIQUE' ? 'Jaquette et livret' : 'Images'} />
            <TorrentVersions torrentId={torrent.id} />
            {descriptionPanel}
            {['LOGICIEL', 'JEU'].includes(contentKind ?? '') && <InstallNotes torrentId={torrent.id} onOpenNfo={() => setTab('nfo')} />}
          </div>
        )}
        {tab === 'files' && filesPanel}
        {tab === 'nfo' && <NfoPanel key={`nfo-${torrent.id}`} torrentId={torrent.id} alwaysOpen />}
        {tab === 'peers' && isStaff && <TorrentPeers key={`peers-${torrent.id}`} torrentId={torrent.id} />}
        {tab === 'completion' && isStaff && <TorrentCompletion key={`completion-${torrent.id}`} torrentId={torrent.id} />}
        {tab === 'comments' && <TorrentComments torrentId={torrent.id} />}
        {tab === 'related' && hasRelated && <TorrentRelated torrentId={torrent.id} seriesTitle={torrent.metadata?.originalTitle ?? torrent.name} />}

        {user && <Recommended key={torrent.id} title="✨ Dans la même veine" subtitle="Selon cette fiche et ton historique" basedOn={torrent.id} />}
      </div>
    );
  }

  return (
    <div className="grid">
      {user && (
        <StickyDownloadBar
          torrent={torrent}
          anchorRef={downloadAnchorRef}
          playable={isVideoKind}
          onDownload={download}
          favoriteEnabled={favorites.enabled}
          favorite={favorites.ids.has(torrent.id)}
          onToggleFavorite={() => favorites.toggle(torrent.id)}
        />
      )}
      {staffBanner}
      {ownerBanner}
      {uploadedBanner}
      <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
        {torrent.coverImage && (
          <img src={thumb(torrent.coverImage, 840)} alt="" style={{ width: 100, height: 140, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
        )}
        <div>
          <h1>
            {favorites.enabled && <FavoriteStar active={favorites.ids.has(torrent.id)} onToggle={() => favorites.toggle(torrent.id)} size={26} />}
            {torrent.name}
          </h1>
          {torrent.quebecProduction && <QuebecBadge />}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {torrent.doubleUpload && <span className="badge double">DOUBLE UPLOAD</span>}
            {ageBadge}
          </div>
          <FlNotice t={torrent} tokenUntil={tokenUntil} />
          <ReleaseTags torrent={torrent} />
          <FacetChips audioTracks={torrent.audioLanguages} />
        </div>
      </div>
      {staffPanel}
      <TorrentHero torrent={torrent} />
      {isVideoKind && <WhereToWatch torrentId={torrent.id} />}
      {torrent.metaSource === 'tmdb' && (
        <TorrentRelated torrentId={torrent.id} seriesTitle={torrent.metadata?.originalTitle ?? torrent.name} />
      )}
      <div className="panel grid">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }} ref={downloadAnchorRef}>
          <div>
            <div className="muted">Catégorie : {torrent.category?.name}</div>
            <div className="muted">Uploader : {torrent.anonymousUpload ? 'Anonyme' : <UserLink user={torrent.uploader} />}</div>
            {torrent.createdAt && <div className="muted">Partagé le : {new Date(torrent.createdAt).toLocaleString('fr-FR')} ({timeAgo(torrent.createdAt)})</div>}
            {torrent.infoHash && <div className="muted">Hash : <code>{torrent.infoHash}</code> <CopyButton text={torrent.infoHash} title="Copier le hash" /></div>}
            <div className="muted">
              <HealthDot seeders={torrent.seeders} />Seeders {torrent.seeders} / Téléchargements non complétés {torrent.leechers} / Complétés {torrent.completedCount}
              {torrent.streamCompletedCount > 0 && ` / Lectures complétées ${torrent.streamCompletedCount}`}
            </div>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>{primaryActions}{secondaryActions}</div>
        </div>
        {torrent.description && (
          <div className="bbcode-content" dangerouslySetInnerHTML={{ __html: bbcodeToHtml(torrent.description) }} />
        )}
      </div>
      {tokenError}
      <TorrentFixes key={'fixes-' + torrent.id} torrent={torrent} />
      <TorrentVersions torrentId={torrent.id} />
      {['LOGICIEL', 'JEU'].includes(contentKind ?? '') && <InstallNotes torrentId={torrent.id} />}
      <NfoPanel torrentId={torrent.id} />
      <TorrentComments torrentId={torrent.id} />
      {filesPanel}
      {isStaff && <TorrentPeers key={`peers-${torrent.id}`} torrentId={torrent.id} />}
    </div>
  );
}

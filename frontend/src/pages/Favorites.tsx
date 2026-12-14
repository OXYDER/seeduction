import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { timeAgo } from '../lib/time';
import { FavoriteStar } from '../components/TorrentBits';
import { TYPE_LABEL } from '../lib/entityLabels';
import { useViewMode } from '../lib/viewMode';
import TorrentView, { ViewSwitcher } from '../components/TorrentView';
import Recommended from '../components/Recommended';
import Loading from '../components/Loading';
import { ClientLots } from '../components/InfiniteList';
import EmptyState from '../components/EmptyState';
import FavoriteMedia, { Media, MediaTab } from '../components/FavoriteMedia';

type Tab = 'all' | 'FILM' | 'SERIE' | MediaTab;
const TABS: [Tab, string][] = [['all', 'Tous les torrents'], ['FILM', 'Films'], ['SERIE', 'Séries'], ['episodes', 'Épisodes'], ['radios', 'Radios'], ['podcasts', 'Balados'], ['podcastEpisodes', 'Épisodes de balados']];
const kindOf = (t: any): string => t.category?.contentKind ?? t.category?.parent?.contentKind ?? '';

export default function Favorites() {
  const [items, setItems] = useState<any[] | null>(null);
  const [follows, setFollows] = useState<any[]>([]);
  const [view, setView] = useViewMode('favorites');
  const [tab, setTab] = useState<Tab>('all');
  const [media, setMedia] = useState<Media>({ episodes: [], radios: [], podcasts: [], podcastEpisodes: [] });
  const loadMedia = useCallback(() => { api.get('/favorites/media').then((r) => setMedia(r.data)).catch(() => {}); }, []);

  useEffect(() => {
    api.get('/favorites').then((r) => setItems(r.data)).catch(() => setItems([]));
    api.get('/social/follows').then((r) => setFollows(r.data)).catch(() => {});
    loadMedia();
  }, [loadMedia]);

  async function remove(id: string) {
    setItems((prev) => (prev ?? []).filter((t) => t.id !== id));
    await api.delete(`/favorites/${id}`).catch(() => {});
  }

  const torrentTab = tab === 'all' || tab === 'FILM' || tab === 'SERIE';
  const list = items && (tab === 'FILM' || tab === 'SERIE') ? items.filter((t) => kindOf(t) === tab) : items;
  const count = (key: Tab) => (key === 'all' ? items?.length ?? 0 : key === 'FILM' || key === 'SERIE' ? (items ?? []).filter((t) => kindOf(t) === key).length : media[key].length);

  return (
    <div className="grid">
      <h1>⭐ Mes favoris</h1>
      <div className="row tabs" style={{ flexWrap: 'wrap' }}>
        {TABS.map(([key, label]) => (
          <button key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label} <span className="muted">{count(key)}</span></button>
        ))}
      </div>
      {torrentTab ? (
        <>
        {follows.length > 0 && (
          <div className="panel">
            <h3>🔔 Mes abonnements</h3>
            <p className="muted">Tu es prévenu à chaque nouveau torrent approuvé qui les concerne.</p>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {follows.map((f) => (
                <Link key={f.id} to={`/entities/${f.id}`} className="entity-chip" title={TYPE_LABEL[f.type] ?? f.type}>{f.name}</Link>
              ))}
            </div>
          </div>
        )}
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 }}>
            <span className="muted">{list ? `${list.length} torrent${list.length > 1 ? 's' : ''}` : ''}</span>
            <ViewSwitcher value={view} onChange={setView} />
          </div>
          {list === null && <Loading />}
          {list?.length === 0 && (
            <EmptyState icon="⭐" title="Rien de côté pour l'instant" action={<Link to="/browse" className="icon-btn">Parcourir le catalogue →</Link>}>
              Clique sur l'étoile ☆ à côté d'un torrent (dans le catalogue ou sur sa fiche) pour le mettre de côté et le retrouver ici.
            </EmptyState>
          )}
          {list && list.length > 0 && (
            <ClientLots key={tab} items={list}>
              {(shown) => (
                <TorrentView
                  items={shown}
                  view={view}
                  hideUploader
                  leading={(t) => <FavoriteStar active onToggle={() => remove(t.id)} />}
                  extraColumns={[{ header: 'Ajouté', render: (t) => (t.favoritedAt ? timeAgo(t.favoritedAt) : '') }]}
                />
              )}
            </ClientLots>
          )}
        </div>
        </>
      ) : (
        <FavoriteMedia tab={tab as MediaTab} media={media} onChange={loadMedia} />
      )}

      <Recommended title="✨ Dans la même veine que tes favoris" />
    </div>
  );
}

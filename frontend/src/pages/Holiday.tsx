import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api/client';
import CatalogTabs from '../components/CatalogTabs';
import TorrentView, { ViewSwitcher } from '../components/TorrentView';
import { InfiniteFooter } from '../components/InfiniteList';
import { useViewMode } from '../lib/viewMode';

interface Page { title: string; total: number; items: any[] }

/** Tout ce que le catalogue a pour une fête en cours. Hors de la fête, la page le dit. */
export default function Holiday() {
  const { key = '' } = useParams();
  const [items, setItems] = useState<any[]>([]);
  const [info, setInfo] = useState<{ title: string; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [wanted, setWanted] = useState({ key, page: 1 });
  const page = wanted.key === key ? wanted.page : 1;
  const [view, setView] = useViewMode('fetes');
  const seq = useRef(0);

  useEffect(() => {
    const id = ++seq.current;
    setLoading(true);
    if (page === 1) { setItems([]); setInfo(null); }
    api.get(`/torrents/mine/fetes/${encodeURIComponent(key)}`, { params: { page } })
      .then((r) => {
        if (id !== seq.current) return;
        const data = (r.data || null) as Page | null;
        setInfo(data ? { title: data.title, total: data.total } : null);
        setItems((cur) => (page === 1 ? data?.items ?? [] : [...cur, ...(data?.items ?? [])]));
        setLoading(false);
      })
      .catch(() => { if (id === seq.current) setLoading(false); });
  }, [key, page]);

  return (
    <div className="dc">
      <header className="dc-head">
        <div>
          <h1>{info?.title ?? 'Fête'}</h1>
          {info && <p className="muted">{info.total} torrent{info.total > 1 ? 's' : ''} · tous les épisodes des séries sont là, à la suite</p>}
        </div>
      </header>
      <CatalogTabs active={`fete-${key}`} />
      <div className="dc-filters">
        <div className="dc-tools"><ViewSwitcher value={view} onChange={setView} modes={['list', 'comfortable', 'details', 'grid', 'posters', 'compact']} /></div>
      </div>
      {items.length > 0 && <div className="dc-list" key={`${key}-${view}`}><TorrentView items={items} view={view} hideSummary /></div>}
      {loading && items.length === 0 && <div className="dc-grid">{Array.from({ length: 12 }, (_, i) => <span key={i} className="skeleton-card"><span className="skeleton-poster" /><span className="skeleton-line" /></span>)}</div>}
      {!loading && !info && <div className="dc-empty panel"><strong>Cette fête n’est pas en cours</strong><span className="muted">Sa sélection reviendra le moment venu.</span></div>}
      {info && items.length > 0 && <InfiniteFooter shown={items.length} total={info.total} loading={loading} onMore={() => setWanted({ key, page: page + 1 })} />}
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { timeAgo } from '../lib/time';
import { fmtClock, progressLabel } from '../lib/watchHistory';
import Avatar from './Avatar';
import Loading from './Loading';

export interface Watched {
  id: string; at: string; torrentId: string; title: string; episode: string | null; cover: string | null;
  percent: number | null; seen: boolean; positionSeconds: number; durationSeconds: number | null;
  member: { id: string; accountId: string; account: string; profile: string | null; avatarUrl: string | null };
}

/** La liste d'un historique de visionnement (famille ou administration), chargée par pages. `params` : les filtres envoyés au serveur. */
export default function WatchHistoryList({ url, params, showAccount }: { url: string; params: Record<string, string | undefined>; showAccount?: boolean }) {
  const [items, setItems] = useState<Watched[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const key = JSON.stringify(params);

  const fetchPage = useCallback(async (before?: string) => {
    setLoading(true); setError('');
    try {
      const { data } = await api.get(url, { params: { ...JSON.parse(key), before } });
      setItems((prev) => (before && prev ? [...prev, ...data.items] : data.items));
      setNext(data.next);
    } catch (err: any) { setError(err.response?.data?.message ?? 'Chargement impossible'); } finally { setLoading(false); }
  }, [url, key]);
  useEffect(() => { setItems(null); void fetchPage(); }, [fetchPage]);

  if (items === null) return <Loading error={error} />;
  if (items.length === 0) return <p className="muted">Rien à afficher. L'historique se remplit quand un titre est regardé dans Seeduction TV.</p>;
  return (
    <>
      {error && <div style={{ color: 'var(--danger)' }}>{error}</div>}
      <div className="wh-list">
        {items.map((w) => (
          <div key={w.id} className="wh-row">
            <Link to={`/torrents/${w.torrentId}`} className="wh-cover" aria-hidden="true" tabIndex={-1}>{w.cover ? <img src={w.cover} alt="" loading="lazy" decoding="async" /> : <span>🎬</span>}</Link>
            <div className="wh-text">
              <div><Link to={`/torrents/${w.torrentId}`}><strong>{w.title}</strong></Link>{w.episode && <span className="muted"> · {w.episode}</span>}</div>
              <div className="wh-who">
                <Avatar user={{ username: w.member.profile ?? w.member.account, avatarUrl: w.member.avatarUrl }} size={22} />
                <span>{showAccount ? <><strong>{w.member.account}</strong>{w.member.profile && ` · profil ${w.member.profile}`}</> : <strong>{w.member.profile ?? w.member.account}</strong>}</span>
              </div>
              <div className="wh-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={w.percent ?? 0}><i style={{ width: `${w.percent ?? 0}%` }} /></div>
              <div className="muted wh-meta">{progressLabel(w)} · arrêt à {fmtClock(w.positionSeconds)} · {timeAgo(w.at)} ({new Date(w.at).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' })})</div>
            </div>
          </div>
        ))}
      </div>
      {next && <div style={{ marginTop: 12 }}><button type="button" className="secondary" disabled={loading} onClick={() => void fetchPage(next)}>Plus ancien</button></div>}
    </>
  );
}

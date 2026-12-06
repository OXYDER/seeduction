import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import Loading from '../components/Loading';
import { Row, epCode, type NextEp } from '../components/HomeBits';
import { timeAgo } from '../lib/time';

type Item = NextEp & { updatedAt?: string };
type Sort = 'recent' | 'title' | 'episode';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Tous les épisodes suivants de mes séries (téléchargées ou regardées) : à chercher, filtrer et trier. */
export default function NextEpisodes() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [how, setHow] = useState<'' | 'regardé' | 'téléchargé'>('');
  useEffect(() => { api.get('/stream/continue', { params: { next: 'all' } }).then((r) => setItems(r.data.next ?? [])).catch(() => setItems([])); }, []);

  const shown = useMemo(() => {
    const needle = norm(q.trim());
    const list = (items ?? []).filter((t) => (!needle || norm(`${t.title} ${t.name}`).includes(needle)) && (!how || t.how === how));
    return [...list].sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title, 'fr') : sort === 'episode' ? b.season * 10_000 + b.episode - (a.season * 10_000 + a.episode) : String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
  }, [items, q, sort, how]);

  return (
    <div className="grid" style={{ gap: 12 }}>
      <h1 style={{ margin: 0 }}>📺 Épisodes suivants</h1>
      <p className="muted" style={{ margin: 0 }}>Quand tu as téléchargé ou fini de regarder un épisode d'une série, le suivant à sortir sur Seeduction s'affiche ici : tu ne manques rien de tes séries. <Link to="/series">Mes séries suivies →</Link></p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 Chercher une série" style={{ flex: '1 1 240px' }} />
        <select value={how} onChange={(e) => setHow(e.target.value as typeof how)} style={{ width: 'auto' }} title="D'où vient la série">
          <option value="">Téléchargées et regardées</option>
          <option value="téléchargé">Téléchargées</option>
          <option value="regardé">Regardées</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} style={{ width: 'auto' }} title="Trier">
          <option value="recent">Plus récentes d'abord</option>
          <option value="title">Titre (A → Z)</option>
          <option value="episode">Saison et épisode</option>
        </select>
      </div>
      {items === null && <Loading />}
      {items && <div className="muted" style={{ fontSize: 12.5 }}>{shown.length} série{shown.length > 1 ? 's' : ''} avec un épisode à voir{shown.length !== items.length ? ` (sur ${items.length})` : ''}</div>}
      {items && items.length === 0 && <div className="panel">Rien de nouveau pour le moment : le prochain épisode de tes séries apparaîtra ici dès qu'il sera disponible.</div>}
      <div className="fy-grid fy-2 fy-page">
        <section className="fy-card" style={{ gridColumn: '1 / -1' }}>
          {shown.map((t) => <Row key={t.torrentId} to={`/torrents/${t.torrentId}`} cover={t.cover} title={t.title} sub={`${t.afterSeason && t.afterEpisode ? `Après ${epCode(t.afterSeason, t.afterEpisode)} ${t.how}` : 'Disponible'}${t.updatedAt ? ` · ${timeAgo(t.updatedAt)}` : ''}`} chip={{ text: epCode(t.season, t.episode), tone: 'ok' }} />)}
        </section>
      </div>
    </div>
  );
}

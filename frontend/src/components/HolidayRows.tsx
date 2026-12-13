import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { PosterCard } from './TorrentRail';

interface Row { key: string; title: string; more: string; items: any[] }

function HolidayRow({ row }: { row: Row }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: 'smooth' });
  return (
    <section className="rail-section rail-plex">
      <div className="rail-head">
        <h2>{row.title}</h2>
        <div className="row" style={{ gap: 6, alignItems: 'center' }}>
          <Link to={`/fetes/${row.key}`} style={{ marginRight: 6, whiteSpace: 'nowrap' }}>{row.more} →</Link>
          <button type="button" className="secondary rail-btn" onClick={() => scroll(-1)} aria-label="Précédent">‹</button>
          <button type="button" className="secondary rail-btn" onClick={() => scroll(1)} aria-label="Suivant">›</button>
        </div>
      </div>
      <div className="rail" ref={ref}>{row.items.map((t) => <PosterCard key={t.id} t={t} />)}</div>
    </section>
  );
}

/** Films et séries selon la fête en cours (Noël, Halloween...). Rien ne s'affiche hors des fêtes. Voir backend/src/common/utils/event-picks.ts. */
export default function HolidayRows() {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => { api.get('/torrents/mine/fetes').then((r) => setRows(r.data)).catch(() => {}); }, []);
  return <>{rows.filter((r) => r.items.length > 0).map((r) => <HolidayRow key={r.key} row={r} />)}</>;
}

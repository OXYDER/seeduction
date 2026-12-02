import { useEffect, useState } from 'react';
import { api } from '../api/client';

interface Entry { version: string; date: string; notes: string[] }

/** Nouveautés de l'application Seeduction TV : la version la plus récente en évidence, les précédentes repliées. Source : android-player/CHANGELOG.json (tenu à jour à chaque modification de l'application). */
export default function AppChangelog({ title = 'Nouveautés' }: { title?: string }) {
  const [list, setList] = useState<Entry[] | null>(null);
  useEffect(() => { api.get('/downloads/players/changelog').then((r) => setList(r.data)).catch(() => setList([])); }, []);
  if (!list || list.length === 0) return null;
  const [last, ...older] = list;
  const day = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-CA', { dateStyle: 'long' }) : '');
  return (
    <div style={{ textAlign: 'left', display: 'grid', gap: 8, margin: '0 0 12px' }}>
      <strong style={{ fontSize: 14 }}>{title} · version {last.version}{last.date ? <span className="muted" style={{ fontWeight: 400 }}> · {day(last.date)}</span> : null}</strong>
      <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 3, fontSize: 13.5 }}>{last.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
      {older.length > 0 && (
        <details>
          <summary className="muted" style={{ cursor: 'pointer', fontSize: 13 }}>Versions précédentes</summary>
          <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
            {older.map((e) => (
              <div key={e.version}>
                <strong style={{ fontSize: 13 }}>Version {e.version}{e.date ? <span className="muted" style={{ fontWeight: 400 }}> · {day(e.date)}</span> : null}</strong>
                <ul style={{ margin: '2px 0 0', paddingLeft: 20, fontSize: 13 }}>{e.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

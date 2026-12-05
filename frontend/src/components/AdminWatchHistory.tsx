import { useEffect, useState } from 'react';
import WatchHistoryList from './WatchHistory';

/** Administration > Visionnement : ce que tous les membres (et les profils de leur famille) ont regardé, hors contenu adulte. */
export default function AdminWatchHistory() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 350); return () => clearTimeout(t); }, [text]);

  return (
    <div className="panel" style={{ display: 'grid', gap: 12 }}>
      <h3 style={{ margin: 0 }}>🎞 Historique de visionnement des membres</h3>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Le dernier visionnement de chaque film ou épisode, le plus récent d'abord. Le contenu adulte n'y figure jamais. Réservé aux administrateurs et au propriétaire.</p>
      <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Chercher un membre ou un profil" aria-label="Chercher un membre" style={{ maxWidth: 320 }} />
      <div><WatchHistoryList url="/admin/watch-history" params={{ q: q || undefined }} showAccount /></div>
    </div>
  );
}

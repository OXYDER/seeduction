import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuthStore } from '../store/auth';
import WatchHistoryList from '../components/WatchHistory';

/**
 * « Mon historique » : ce que j'ai regardé dans Seeduction TV, le plus récent d'abord. Un membre sans profil voit seulement ses propres visionnements ; avec un compte
 * famille, le profil principal voit ceux de tous ses profils (filtre par profil) et un profil voit les siens.
 */
export default function MyHistory() {
  const user = useAuthStore((s) => s.user);
  const master = !user?.profile || user.profile.isMaster;
  const [profiles, setProfiles] = useState<{ id: string; name: string }[]>([]);
  const [profileId, setProfileId] = useState('');
  useEffect(() => {
    if (!user?.profile?.isMaster) return;
    api.get('/family').then((r) => setProfiles((r.data?.profiles ?? []).map((p: any) => ({ id: p.id, name: p.name })))).catch(() => undefined);
  }, [user?.profile?.isMaster]);
  return (
    <div className="grid" style={{ gap: 12 }}>
      <h1 style={{ margin: 0 }}>🎬 Mon historique</h1>
      <div className="panel">
        {master && profiles.length > 1 && (
          <div className="row" style={{ gap: 8, marginBottom: 12 }}>
            <select value={profileId} onChange={(e) => setProfileId(e.target.value)} aria-label="Profil">
              <option value="">Tous les profils</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}
        <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>Les films et les épisodes que tu as regardés dans Seeduction TV, le plus récent d'abord. Le contenu adulte n'y figure pas.</p>
        <WatchHistoryList url="/watch-history" params={{ profileId: profileId || undefined }} />
      </div>
    </div>
  );
}

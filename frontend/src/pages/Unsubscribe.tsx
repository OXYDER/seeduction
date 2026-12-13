import { useState } from 'react';
import { api } from '../api/client';
import { useNoIndex } from '../lib/useNoIndex';

/** « Me désabonner » au bas des courriels facultatifs. Un bouton à toucher : les logiciels de courriel visitent les liens tout seuls. */
export default function Unsubscribe() {
  useNoIndex();
  const [userId, key] = window.location.hash.slice(1).split('.');
  const [state, setState] = useState<'ask' | 'done' | 'bad'>(userId && key ? 'ask' : 'bad');
  return (
    <div className="auth-form-side" style={{ minHeight: '100vh' }}>
      <div className="panel ornate" style={{ maxWidth: 420, width: '100%' }}>
        {state === 'bad' ? <p className="muted">Page introuvable.</p> : state === 'done' ? (
          <p style={{ color: 'var(--success)' }}>✓ C’est fait : tu ne recevras plus les conseils, les bilans ni les annonces d’événements. Les messages importants sur ton compte continuent d’arriver.</p>
        ) : (
          <div className="grid">
            <h2>Me désabonner</h2>
            <p className="muted">Ne plus recevoir les conseils de démarrage, le bilan mensuel ni les annonces d’événements.</p>
            <button type="button" onClick={() => api.post('/mail-link/unsubscribe', { userId, key }).then(() => setState('done')).catch(() => setState('bad'))}>Me désabonner</button>
          </div>
        )}
      </div>
    </div>
  );
}

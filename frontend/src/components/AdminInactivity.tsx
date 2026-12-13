import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';

interface Account { userId: string; username: string; points: number; disabledAt: string; times: number; reactivateAt: string | null; request: string | null; requestAt: string | null; refusedAt: string | null }

const date = (d: string) => new Date(d).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' });

/** Comptes désactivés après 90 jours sans visite, et demandes de réactivation à traiter. */
export default function AdminInactivity() {
  const [data, setData] = useState<{ sending: boolean; warned: number; accounts: Account[] } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/admin/inactivity').then((r) => setData(r.data)).catch((e) => setError(e.response?.data?.message ?? 'Chargement impossible')), []);
  useEffect(() => { void load(); }, [load]);

  async function act(url: string, body: object = {}) {
    setError('');
    try { await api.post(url, body); } catch (e: any) { setError(e.response?.data?.message ?? 'Action impossible'); }
    await load();
  }

  if (!data) return <div className="panel muted">{error || 'Chargement…'}</div>;
  return (
    <div className="panel">
      <h3 style={{ marginTop: 0 }}>Comptes désactivés pour inactivité ({data.accounts.length})</h3>
      {!data.sending && <p style={{ color: 'var(--danger)' }}>L’envoi de courriels n’est pas configuré : aucun avertissement ne part, et personne n’est désactivé.</p>}
      <p className="muted">{data.warned} membre(s) averti(s), pas encore désactivé(s).</p>
      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}
      {data.accounts.length === 0 && <p className="muted">Aucun compte désactivé.</p>}
      {data.accounts.map((a) => (
        <div key={a.userId} style={{ borderTop: '1px solid var(--border)', padding: '10px 0' }}>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <b>{a.username}</b> <span className="muted">· désactivé le {date(a.disabledAt)} · {a.times}ᵉ fois · {a.points} points{a.reactivateAt ? ` · réactivation prévue le ${date(a.reactivateAt)}` : ''}{a.refusedAt ? ` · demande refusée le ${date(a.refusedAt)}` : ''}</span>
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {a.request && <button type="button" onClick={() => window.confirm(`Accepter la demande de ${a.username} ? 50 % de ses points bonus seront retirés.`) && void act(`/admin/inactivity/${a.userId}/approve`)}>Accepter</button>}
              {a.request && <button type="button" onClick={() => { const reason = window.prompt('Motif du refus (envoyé au membre, facultatif)'); if (reason !== null) void act(`/admin/inactivity/${a.userId}/refuse`, { reason }); }}>Refuser</button>}
              <button type="button" onClick={() => window.confirm(`Réactiver ${a.username} maintenant, avec le retrait de points prévu ?`) && void act(`/admin/inactivity/${a.userId}/reactivate`)}>Réactiver</button>
              <button type="button" onClick={() => window.confirm(`Réactiver ${a.username} sans retirer de points ?`) && void act(`/admin/inactivity/${a.userId}/reactivate`, { keepPoints: true })}>Sans pénalité</button>
            </div>
          </div>
          {a.request && <blockquote style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{a.request}</blockquote>}
        </div>
      ))}
    </div>
  );
}

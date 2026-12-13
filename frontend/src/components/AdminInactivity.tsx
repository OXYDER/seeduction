import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';

interface Account { userId: string; username: string; points: number; disabledAt: string; times: number; reactivateAt: string | null; request: string | null; requestAt: string | null; refusedAt: string | null }

const date = (d: string) => new Date(d).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' });

interface Upcoming { userId: string; username: string; lastVisitAt: string | null; deadline: string | null; warnings: number }
interface Protected { userId: string; username: string; by: string | null; note: string | null; at: string }

/** Comptes désactivés après 90 jours sans visite, demandes de réactivation, comptes qui approchent et comptes protégés. */
export default function AdminInactivity() {
  const [data, setData] = useState<{ sending: boolean; warned: number; accounts: Account[]; upcoming: Upcoming[]; protected: Protected[] } | null>(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/admin/inactivity').then((r) => setData(r.data)).catch((e) => setError(e.response?.data?.message ?? 'Chargement impossible')), []);
  useEffect(() => { void load(); }, [load]);

  async function act(url: string, body: object = {}) {
    setError('');
    try { await api.post(url, body); } catch (e: any) { setError(e.response?.data?.message ?? 'Action impossible'); }
    await load();
  }

  async function protect(username: string, why: string) {
    await act('/admin/inactivity/protect', { username, note: why });
    setName(''); setNote('');
  }
  async function unprotect(userId: string) {
    setError('');
    try { await api.delete(`/admin/inactivity/${userId}/protect`); } catch (e: any) { setError(e.response?.data?.message ?? 'Action impossible'); }
    await load();
  }

  if (!data) return <div className="panel muted">{error || 'Chargement…'}</div>;
  return (
    <div className="panel">
      <h3 style={{ marginTop: 0 }}>Comptes désactivés pour inactivité ({data.accounts.length})</h3>
      {!data.sending && <p style={{ color: 'var(--danger)' }}>L’envoi de courriels n’est pas configuré : aucun avertissement ne part, et personne n’est désactivé.</p>}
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

      <h3>Protéger un compte ({data.protected.length})</h3>
      <p className="muted">Un compte protégé n’est jamais averti ni désactivé pour inactivité. Le protéger le réactive aussi, sans retirer de points, s’il l’est déjà. Le robot d’import, l’équipe, les fondateurs, les donateurs actifs et les membres qui partagent le sont déjà d’office.</p>
      <form className="row" style={{ gap: 6, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) void protect(name, note); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Pseudo du compte" aria-label="Pseudo du compte" />
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Raison (facultatif)" aria-label="Raison" style={{ flex: 1, minWidth: 180 }} />
        <button type="submit" disabled={!name.trim()}>🛡️ Protéger</button>
      </form>
      {data.protected.map((a) => (
        <div key={a.userId} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderTop: '1px solid var(--border)', padding: '8px 0' }}>
          <div><b>{a.username}</b> <span className="muted">· depuis le {date(a.at)}{a.by ? ` par ${a.by}` : ''}{a.note ? ` · ${a.note}` : ''}</span></div>
          <button type="button" onClick={() => window.confirm(`Retirer la protection de ${a.username} ?`) && void unprotect(a.userId)}>Retirer</button>
        </div>
      ))}

      <h3>Bientôt désactivés ({data.upcoming.length})</h3>
      {data.upcoming.length === 0 && <p className="muted">Aucun compte averti pour le moment.</p>}
      {data.upcoming.map((a) => (
        <div key={a.userId} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderTop: '1px solid var(--border)', padding: '8px 0' }}>
          <div><b>{a.username}</b> <span className="muted">· {a.warnings} avertissement(s) sur 3{a.deadline ? ` · désactivation le ${date(a.deadline)}` : ''}{a.lastVisitAt ? ` · dernière visite le ${date(a.lastVisitAt)}` : ''}</span></div>
          <button type="button" onClick={() => void protect(a.username, '')}>🛡️ Protéger</button>
        </div>
      ))}
    </div>
  );
}

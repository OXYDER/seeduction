import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { notifyChanged } from '../lib/notifications';
import Loading from './Loading';

interface Category { key: string; label: string; icon: string; hint: string; locked: boolean }
const STAFF_KEYS = ['staff', 'admin'];

/**
 * Réglage des notifications : un interrupteur général, puis une case par type. Les types réservés à l'équipe (modération, administration) n'apparaissent
 * que pour ceux qui les reçoivent. Utilisé dans Profil > Compte (lien « Paramètres » de la cloche) et dans la page Notifications.
 */
export default function NotificationPrefs() {
  const [cats, setCats] = useState<Category[] | null>(null);
  const [prefs, setPrefs] = useState<Record<string, boolean> | null>(null);
  const [status, setStatus] = useState('');
  const { hash } = useLocation();

  useEffect(() => {
    api.get('/notifications/preferences').then((r) => { setCats(r.data.categories); setPrefs(r.data.prefs); }).catch(() => setStatus('Chargement impossible'));
  }, []);
  useEffect(() => {
    if (hash !== '#notif-prefs' || !cats) return;
    const t = setTimeout(() => document.getElementById('notif-prefs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    return () => clearTimeout(t);
  }, [hash, cats]);

  async function save(next: Record<string, boolean>) {
    setPrefs(next);
    try { await api.put('/notifications/preferences', { prefs: next }); setStatus('✓ Enregistré'); notifyChanged(); } catch { setStatus('Enregistrement impossible : réessaie'); }
  }

  const all = prefs?.all !== false;
  const row = (c: Category) => (
    <label key={c.key} className="row" style={{ gap: 10, alignItems: 'flex-start', opacity: all || c.locked ? 1 : 0.5 }}>
      <input type="checkbox" style={{ width: 'auto', marginTop: 4 }} checked={c.locked || (all && prefs?.[c.key] !== false)} disabled={c.locked || !all}
        onChange={(e) => prefs && save({ ...prefs, [c.key]: e.target.checked })} />
      <span><strong>{c.icon} {c.label}</strong><br /><span className="muted" style={{ fontSize: 12.5 }}>{c.hint}</span></span>
    </label>
  );
  const general = (cats ?? []).filter((c) => !STAFF_KEYS.includes(c.key));
  const staff = (cats ?? []).filter((c) => STAFF_KEYS.includes(c.key));

  return (
    <div className="panel" id="notif-prefs">
      <h3 style={{ marginTop: 0 }}>🔔 Notifications</h3>
      {!prefs || !cats ? (status ? <p className="muted">{status}</p> : <Loading />) : (
        <div className="grid" style={{ gap: 10 }}>
          <label className="row" style={{ gap: 10, alignItems: 'center', padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={all} onChange={(e) => save({ ...prefs, all: e.target.checked })} />
            <span><strong>Recevoir des notifications</strong><br /><span className="muted" style={{ fontSize: 12.5 }}>Interrupteur général : coupé, plus rien n'arrive dans la cloche ni en notification du navigateur ou de l'application, sauf les sanctions et la sécurité du compte, qui ne se coupent pas.</span></span>
          </label>
          <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Choisis les types à afficher. Un type décoché n'envoie plus rien, ni dans la cloche ni dans la page Notifications.</p>
          {general.map(row)}
          {staff.length > 0 && (<>
            <div style={{ borderTop: '1px solid var(--border, rgba(255,255,255,0.1))', paddingTop: 10 }}><strong>Réservé à l'équipe</strong></div>
            {staff.map(row)}
          </>)}
          {status && <span className="muted" style={{ fontSize: 12.5 }}>{status}</span>}
        </div>
      )}
    </div>
  );
}

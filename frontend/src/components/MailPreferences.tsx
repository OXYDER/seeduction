import { useEffect, useState } from 'react';
import { api } from '../api/client';

/** Les courriels facultatifs du membre ; ceux qui concernent le compte sont toujours envoyés. */
export default function MailPreferences() {
  const [prefs, setPrefs] = useState<{ tips: boolean; report: boolean; events: boolean; sending: boolean } | null>(null);
  useEffect(() => { api.get('/mail-preferences').then((r) => setPrefs(r.data)).catch(() => {}); }, []);
  if (!prefs?.sending) return null;
  const set = (body: { tips?: boolean; report?: boolean; events?: boolean }) => api.put('/mail-preferences', body).then((r) => setPrefs(r.data)).catch(() => {});
  return (
    <div className="panel">
      <h3 style={{ marginTop: 0 }}>Courriels</h3>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={prefs.tips} onChange={(e) => void set({ tips: e.target.checked })} />Conseils de démarrage</label>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={prefs.report} onChange={(e) => void set({ report: e.target.checked })} />Bilan mensuel</label>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={prefs.events} onChange={(e) => void set({ events: e.target.checked })} />Annonces de freeleech et d’événements</label>
      <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>Les messages importants sur ton compte (sécurité, avertissements, inactivité) sont toujours envoyés.</p>
    </div>
  );
}

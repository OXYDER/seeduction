import { useEffect, useState } from 'react';
import { api } from '../api/client';

/** NIP de la section « XXX » de Seeduction TV : quatre chiffres, « 0000 » au départ. Le changer ici demande le mot de passe du compte (sert aussi quand le NIP est oublié). */
export default function AdultTvPin() {
  const [defaultPin, setDefaultPin] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { api.get('/vod/adult').then((r) => setDefaultPin(!!r.data?.defaultPin)).catch(() => setDefaultPin(null)); }, []);

  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4);
  const ready = pin.length === 4 && again.length === 4 && password.length > 0 && !busy;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pin !== again) { setMsg({ ok: false, text: 'Les deux NIP ne sont pas identiques.' }); return; }
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.post('/vod/adult/pin', { newPin: pin, password });
      setDefaultPin(!!r.data?.defaultPin);
      setPin(''); setAgain(''); setPassword('');
      setMsg({ ok: true, text: 'NIP enregistré. Tes appareils le demanderont à la prochaine ouverture de la section.' });
    } catch (err: any) {
      setMsg({ ok: false, text: err.response?.data?.message ?? 'Modification impossible' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--line, rgba(255,255,255,.1))', display: 'grid', gap: 8 }}>
      <strong>🔒 NIP de la section XXX dans Seeduction TV</strong>
      <span className="muted" style={{ fontSize: 13 }}>
        Dans l'application, le contenu pour adultes a sa propre section, ouverte avec un NIP à quatre chiffres.
        {defaultPin === true && <> Ton NIP est encore <strong>0000</strong> : change-le pour que personne d'autre ne puisse l'ouvrir.</>}
      </span>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value))} placeholder="Nouveau NIP" aria-label="Nouveau NIP à quatre chiffres" style={{ width: 140 }} />
        <input type="password" inputMode="numeric" autoComplete="off" value={again} onChange={(e) => setAgain(digits(e.target.value))} placeholder="Répète le NIP" aria-label="Répète le nouveau NIP" style={{ width: 140 }} />
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mot de passe du compte" aria-label="Mot de passe du compte" style={{ width: 210 }} />
        <button type="submit" disabled={!ready}>{busy ? '…' : 'Changer le NIP'}</button>
      </div>
      {msg && <span style={{ fontSize: 13, color: msg.ok ? 'var(--ok, #34d399)' : 'var(--danger, #f87171)' }}>{msg.text}</span>}
    </form>
  );
}

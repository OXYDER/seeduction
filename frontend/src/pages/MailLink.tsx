import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useNoIndex } from '../lib/useNoIndex';

/**
 * La page ouverte par le bouton d'un courriel (contact ou réactivation), sans connexion. Le secret est après le « # » de l'adresse :
 * sans lui, rien n'est montré. Elle n'est liée nulle part sur le site et demande aux moteurs de recherche de l'ignorer.
 */
type Info = { kind: 'contact'; name: string; reply: boolean } | { kind: 'reactivate'; name: string; step: 'confirm' | 'request' };

export default function MailLink() {
  useNoIndex();
  const token = window.location.hash.slice(1);
  const [info, setInfo] = useState<Info | null | 'none'>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) { setInfo('none'); return; }
    api.post('/mail-link/check', { token }).then((r) => setInfo(r.data)).catch(() => setInfo('none'));
  }, [token]);

  async function post(url: string, body: object, ok: (data: any) => string) {
    setError(''); setBusy(true);
    try { setDone(ok((await api.post(url, { token, ...body })).data)); }
    catch (err: any) { setError(err.response?.data?.message ?? 'Envoi impossible pour le moment'); }
    finally { setBusy(false); }
  }

  if (info === null) return null;
  return (
    <div className="auth-form-side" style={{ minHeight: '100vh' }}>
      <div className="panel ornate" style={{ maxWidth: 460, width: '100%' }}>
        {info === 'none' ? (
          <p className="muted">Page introuvable. Si tu as suivi le bouton d’un courriel, ce lien a déjà servi ou a expiré.</p>
        ) : done ? (
          <p style={{ color: 'var(--success)' }}>✓ {done}</p>
        ) : info.kind === 'contact' ? (
          <form className="grid" onSubmit={(e) => { e.preventDefault(); void post('/mail-link/contact', { subject, message }, () => 'Message envoyé. La réponse de l’équipe arrivera par courriel.'); }}>
            <h2>{info.reply ? 'Répondre à l’équipe' : 'Contacter l’équipe'}</h2>
            <p className="muted">Tu écris en tant que <b>{info.name}</b>.</p>
            {!info.reply && <input placeholder="Titre" value={subject} onChange={(e) => setSubject(e.target.value)} minLength={4} maxLength={140} required />}
            <textarea placeholder="Ton message" rows={7} value={message} onChange={(e) => setMessage(e.target.value)} minLength={10} maxLength={4000} required />
            {error && <div style={{ color: 'var(--danger)' }} className="muted">{error}</div>}
            <button type="submit" disabled={busy}>Envoyer</button>
          </form>
        ) : info.step === 'confirm' ? (
          <div className="grid">
            <h2>Réactiver mon compte</h2>
            <p className="muted">Ton compte <b>{info.name}</b> sera de nouveau actif 48 heures après ta confirmation. 25 % de tes points bonus seront retirés.</p>
            {error && <div style={{ color: 'var(--danger)' }} className="muted">{error}</div>}
            <button type="button" disabled={busy} onClick={() => void post('/mail-link/reactivate', {}, (d) => `C’est confirmé : ton compte sera actif le ${new Date(d.when).toLocaleString('fr-CA', { dateStyle: 'long', timeStyle: 'short' })}.`)}>Confirmer la réactivation</button>
          </div>
        ) : (
          <form className="grid" onSubmit={(e) => { e.preventDefault(); void post('/mail-link/request', { message }, () => 'Demande envoyée. L’équipe te répondra par courriel.'); }}>
            <h2>Demande de réactivation</h2>
            <p className="muted">Explique pourquoi l’équipe devrait réactiver le compte <b>{info.name}</b>. Si elle accepte, 50 % de tes points bonus seront retirés.</p>
            <textarea placeholder="Ta demande (30 caractères minimum)" rows={8} value={message} onChange={(e) => setMessage(e.target.value)} minLength={30} maxLength={4000} required />
            {error && <div style={{ color: 'var(--danger)' }} className="muted">{error}</div>}
            <button type="submit" disabled={busy}>Envoyer ma demande</button>
          </form>
        )}
      </div>
    </div>
  );
}

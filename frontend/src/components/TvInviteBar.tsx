import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useVodStatus } from '../lib/vodLive';
import './PotBoostBar.css';

const KEY = 'seeduction:tv-invite';
const REMIND_MS = 14 * 24 * 3600 * 1000;

const read = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };
const write = (v: Record<string, number>) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* préférence facultative */ } };

const when = (iso: string) => new Date(iso).toLocaleString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

/**
 * Invite à essayer Seeduction TV :
 *  - pendant une ouverture à tous (freeleech global, événement) : annonce pour chaque membre qui peut en profiter, une fois par ouverture ;
 *  - toute l'année : aux membres qui y ont droit (donateurs, fondateurs, uploaders) mais n'ont jamais connecté l'application, rappel au plus tous les 14 jours.
 * Un clic sur « Fermer » la cache ; elle ne s'affiche jamais sur la page de l'application elle-même.
 */
export default function TvInviteBar() {
  const st = useVodStatus();
  const { pathname } = useLocation();
  const [, bump] = useState(0);
  if (!st?.eligible || pathname.startsWith('/application') || pathname.startsWith('/appareils')) return null;

  const temporary = st.reason === 'freeleech' || st.reason === 'event';
  if (!temporary && st.appUsed !== false) return null; // accès permanent : seulement ceux qui n'ont jamais essayé
  if (temporary && st.until && new Date(st.until).getTime() <= Date.now()) return null;

  const id = temporary ? `open:${st.until ?? st.label ?? ''}` : 'never-tried';
  const seen = read()[id];
  if (seen && (temporary || Date.now() - seen < REMIND_MS)) return null;
  const close = () => { write({ ...read(), [id]: Date.now() }); bump((n) => n + 1); };

  return (
    <section className="pot-bar" aria-label="Seeduction TV">
      <div className="pot-bar-line" style={{ cursor: 'default', flexWrap: 'wrap' }}>
        <span className="pot-bar-ic" aria-hidden="true">📺</span>
        {temporary ? (
          <>
            <b className="pot-bar-title">Seeduction TV est ouvert à tous{st.label ? ` (${st.label.replace(/^[^:]*:\s*/, '')})` : ''}</b>
            <span className="pot-bar-left">{st.until ? `jusqu'au ${when(st.until)}` : 'pour un temps limité'} · sans rien compter dans ton ratio</span>
          </>
        ) : (
          <>
            <b className="pot-bar-title">Tu as accès à Seeduction TV</b>
            <span className="pot-bar-left">Films, séries, musique, radios et balados sur ton téléphone ou ta télé Android. Tu ne l'as pas encore essayée.</span>
          </>
        )}
        <Link to="/application" className="pot-bar-more">{temporary ? "Voir l'application" : 'Essayer'} <span aria-hidden="true">›</span></Link>
        <button type="button" className="secondary" onClick={close} aria-label="Fermer" style={{ marginLeft: 'auto', padding: '2px 10px' }}>Fermer</button>
      </div>
    </section>
  );
}

import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useVodStatus } from '../lib/vodLive';
import { useCountdown } from './FreeleechCalendar';
import './PotBoostBar.css';

interface Boost { name: string; icon: string; fromPot: boolean; message: string | null; freeleechUntil: string | null; doubleUploadUntil: string | null; gifts: string[] }

const when = (iso: string) => new Date(iso).toLocaleString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

/** Fine barre en haut du site pendant un freeleech de tout le site (pot ou équipe) ou un double upload du pot : elle reste tant que ça dure ; un clic en donne le détail. */
export default function PotBoostBar() {
  const [boost, setBoost] = useState<Boost | null>(null);
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const vod = useVodStatus();

  useEffect(() => {
    let off = false;
    const load = () => { if (!document.hidden) api.get('/pot/boost').then((r) => { if (!off) setBoost(r.data?.boost ?? null); }).catch(() => undefined); };
    load();
    const t = window.setInterval(load, 60_000);
    document.addEventListener('visibilitychange', load);
    return () => { off = true; window.clearInterval(t); document.removeEventListener('visibilitychange', load); };
  }, []);
  // Changer de page referme le détail.
  useEffect(() => setOpen(false), [pathname]);

  const until = boost?.freeleechUntil ?? boost?.doubleUploadUntil ?? null;
  const left = useCountdown(until);
  if (!boost || !until || new Date(until).getTime() <= Date.now()) return null;

  const fl = boost.freeleechUntil;
  const du = boost.doubleUploadUntil;
  const title = fl && du ? 'Freeleech global et double upload' : fl ? 'Freeleech global' : 'Double upload global';
  const viaOpening = vod?.reason === 'freeleech' || vod?.reason === 'event';

  return (
    <section className={`pot-bar${open ? ' open' : ''}`} aria-label={title}>
      <button type="button" className="pot-bar-line" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="pot-bar-ic" aria-hidden="true">{boost.icon}</span>
        <b className="pot-bar-title">{title}</b>
        <span className="pot-bar-left">encore {left}</span>
        <span className="pot-bar-more">{open ? 'Fermer' : 'Détails'} <span aria-hidden="true">{open ? '▴' : '▾'}</span></span>
      </button>
      {open && (
        <div className="pot-bar-body">
          {boost.fromPot
            ? <p>C'est la récompense du pot commun (<b>{boost.name}</b>), grâce aux membres qui y ont mis des points. Voici ce qu'elle comprend :</p>
            : <p><b>{boost.name}</b>{boost.message ? <> : {boost.message}</> : null}<br />Voici ce que ça comprend :</p>}
          <ul>
            {fl && <li><b>🎁 Freeleech global</b> jusqu'au {when(fl)} : ce que tu télécharges ne compte pas dans ton ratio, et le ratio minimum ne bloque pas tes téléchargements. Ce que tu envoies compte toujours. Les règles de seed (hit &amp; run) restent les mêmes.</li>}
            {du && <li><b>⏫ Double upload</b> jusqu'au {when(du)} : tout ce que tu envoies compte en double.</li>}
            {viaOpening && <li><b>📺 Seeduction TV</b> t'est ouvert pendant ce temps. <Link to="/application">Voir l'application</Link></li>}
            {vod?.blocked && <li><b>📺 Seeduction TV</b> est ouvert pendant ce temps, mais pas à ton compte pour le moment. <Link to="/hit-and-run">Voir mes Hit &amp; run</Link></li>}
            {boost.gifts.map((g) => <li key={g}><b>✨ Cadeau</b> : {g}.</li>)}
          </ul>
          <p className="pot-bar-links">{boost.fromPot && <Link to="/pot">Voir le pot commun</Link>}<Link to="/freeleech">Calendrier freeleech</Link></p>
        </div>
      )}
    </section>
  );
}

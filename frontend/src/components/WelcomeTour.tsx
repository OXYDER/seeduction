import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuthStore } from '../store/auth';

/**
 * Visite guidée de bienvenue : quelques écrans qui mettent en surbrillance les vraies zones du site. Elle s'ouvre toute seule une fois (comptes récents, voir
 * UsersService.tourPending) et peut être relancée depuis le menu du compte (événement « seeduction:start-tour »). Toujours ignorable : Échap ou « Passer ».
 */
export const START_TOUR_EVENT = 'seeduction:start-tour';
export const ACCOUNT_MENU_EVENT = 'seeduction:account-menu';

interface Step { targets: string[]; k: string; t: string; body: React.ReactNode; menu?: boolean }
export interface TourRules { seedHours: number; ratio: number; minRatio: number }

const fmt = (n: number) => String(n).replace('.', ',');

function stepsFor(name: string, r: TourRules): Step[] {
  return [
    { targets: [], k: 'Bienvenue', t: `Bienvenue sur Seeduction, ${name} !`, body: <p>Une visite express d'<b>une minute</b> : seulement ce qu'il faut savoir pour bien démarrer. Tu pourras la revoir quand tu veux depuis le <b>menu de ton compte</b>.</p> },
    { targets: ['.side-search'], k: '1 / 5 · Trouver', t: 'Chercher et télécharger', body: <><p>Tape un titre ici, ou ouvre <b>Parcourir</b> pour filtrer par catégorie, qualité ou langue. Sur la fiche d'un torrent, un clic suffit pour télécharger.</p><p className="wt-dim">Les filtres sont repliés au début : le bouton <b>🔎 Filtres</b> est là si tu en as besoin.</p></> },
    { targets: ['.hb-wrap', '.side-user-card'], k: '2 / 5 · Important', t: "Ton ratio et l'obligation de seed", body: <><p>Le ratio compare ce que tu envoies à ce que tu reçois. Garde-le <b>au-dessus de {fmt(r.minRatio)}</b>.</p><div className="wt-note">Après un téléchargement, <b>laisse le torrent en seed {r.seedHours} h</b> ou jusqu'à un ratio de {fmt(r.ratio)}. C'est la règle qui fait vivre le site.</div><p className="wt-dim">La carte « Obligation de seeds » de l'accueil te montre ce qu'il reste à terminer.</p></> },
    { targets: ['.fy-grid .fy-card', '.fy-grid'], k: '3 / 5 · Ton accueil', t: 'Tout ce qui te concerne', body: <p>Tes derniers téléchargements, tes seeds à terminer et le prochain épisode de tes séries sont ici, en lignes fines. Chaque carte a un lien <b>« Tout voir »</b> pour la page complète, avec tri et recherche.</p> },
    { targets: ['.account-menu', '.side-user-card'], menu: true, k: '4 / 5 · Ton espace', t: 'Ton menu personnel', body: <><p>Clique sur ton nom (ou sur <b>☰</b>) : c'est ici que se règlent <b>tes options personnelles</b>.</p><ul><li>Tes chiffres : ratio, upload, marge, points, seeds</li><li>Ton profil, ton statut et tes réglages</li><li>La personnalisation de l'accueil et du menu</li><li>La <b>famille</b> et le changement de profil</li><li><b>Revoir cette visite</b></li></ul></> },
    { targets: ['.top-menu', '.side-nav .side-links', '.side-nav'], k: '5 / 5 · S\'orienter', t: 'Où trouver le reste', body: <ul><li><b>Envoyer</b> : partager tes propres releases</li><li><b>Forum</b> et messagerie : poser tes questions</li><li><b>Wiki</b> et <b>Support</b> : les réponses et de l'aide</li><li><b>Jeux</b> et <b>Soutenir</b> : le reste de la communauté</li></ul> },
    { targets: [], k: "C'est tout !", t: 'Bon visionnement', body: <p>Tu peux revoir cette visite : <b>menu de ton compte → Revoir la visite</b>. Les autres sections te présenteront leurs fonctions quand tu les ouvriras.</p> },
  ];
}

const visible = (el: Element | null): el is HTMLElement => !!el && (el as HTMLElement).getBoundingClientRect().width > 0 && (el as HTMLElement).getBoundingClientRect().height > 0;
const findTarget = (sels: string[]): HTMLElement | null => { for (const s of sels) { const el = document.querySelector(s); if (visible(el)) return el; } return null; };

export default function WelcomeTour({ rules }: { rules: TourRules }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const scope = useAuthStore((s) => s.scope);
  const username = useAuthStore((s) => s.user?.username ?? '');
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [auto, setAuto] = useState(false); // ouverte d'office (donc à marquer comme vue) ou relancée par le membre
  const [i, setI] = useState(0);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const steps = stepsFor(username || 'toi', rules);
  const step = steps[i];

  // Ouverture d'office : une fois par compte récent, sur la page d'accueil, une fois que le profil est choisi.
  useEffect(() => {
    if (!accessToken || scope !== 'profile') return;
    let off = false;
    api.get('/users/me/tour').then((r) => { if (!off && r.data?.pending) { setAuto(true); setI(0); setOpen(true); } }).catch(() => undefined);
    return () => { off = true; };
  }, [accessToken, scope]);
  useEffect(() => {
    const on = () => { setAuto(false); setI(0); setOpen(true); };
    window.addEventListener(START_TOUR_EVENT, on);
    return () => window.removeEventListener(START_TOUR_EVENT, on);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent(ACCOUNT_MENU_EVENT, { detail: false }));
    if (auto) { setAuto(false); api.post('/users/me/tour-done').catch(() => undefined); }
  }, [auto]);

  // La page d'accueil est le décor des étapes 3 : on y revient au besoin.
  useEffect(() => { if (open && location.pathname !== '/') navigate('/'); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Positionne le trou lumineux et la carte (recalculé au défilement, au redimensionnement et à l'ouverture du menu du compte).
  const measure = useCallback(() => {
    if (!open) return;
    const el = findTarget(step.targets);
    if (!el) { setBox(null); return; }
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    setBox({ left: r.left, top: r.top, width: r.width, height: r.height });
  }, [open, step]);
  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent(ACCOUNT_MENU_EVENT, { detail: !!step.menu }));
    const t = [60, 300, 800].map((ms) => window.setTimeout(measure, ms)); // le menu du compte et l'accueil mettent un instant à apparaître
    measure();
    window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true);
    return () => { t.forEach(clearTimeout); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [open, step, measure]);

  useLayoutEffect(() => {
    if (!open) return;
    const c = cardRef.current; if (!c) return;
    const W = window.innerWidth, H = window.innerHeight, cw = c.offsetWidth, ch = c.offsetHeight;
    if (!box || W < 700) { setPos({ left: Math.max(12, (W - cw) / 2), top: box && W < 700 ? Math.max(12, H - ch - 16) : Math.max(12, (H - ch) / 2) }); return; }
    let top = box.top + box.height + 16; if (top + ch > H - 12) top = Math.max(12, box.top - ch - 16);
    let left = Math.min(Math.max(12, box.left), W - cw - 12);
    if (box.left + box.width > W - 40 || top + ch > H - 12) { left = Math.max(12, box.left - cw - 16); top = Math.max(12, Math.min(box.top, H - ch - 12)); }
    setPos({ left, top });
  }, [box, open, i]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') setI((n) => Math.min(steps.length - 1, n + 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, close, steps.length]);

  if (!open) return null;
  const last = i === steps.length - 1;
  const pad = 6;
  return (
    <div className="wt-root" role="presentation">
      {box
        ? <div className="wt-spot" style={{ left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2 }} />
        : <div className="wt-dim-all" />}
      <div className="wt-card" ref={cardRef} role="dialog" aria-modal="true" aria-label="Visite guidée" style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}>
        <div className="wt-k">{step.k}</div>
        <h4>{step.t}</h4>
        <div className="wt-body">{step.body}</div>
        <div className="wt-foot">
          <div className="wt-dots" aria-hidden="true">{steps.map((_, n) => <i key={n} className={n === i ? 'on' : ''} />)}</div>
          {!last && <button type="button" className="secondary wt-ghost" onClick={close}>Passer</button>}
          {i > 0 && <button type="button" className="secondary" onClick={() => setI(i - 1)}>Retour</button>}
          <button type="button" onClick={() => (last ? close() : setI(i + 1))}>{last ? 'Terminer' : i === 0 ? 'Commencer' : 'Suivant'}</button>
        </div>
      </div>
    </div>
  );
}

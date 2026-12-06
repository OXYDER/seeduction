import TelegramLogo from './TelegramLogo';
import { START_TOUR_EVENT } from './WelcomeTour';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { formatBytes, formatNumber } from '../lib/format';
import { downloadMargin } from '../lib/margin';
import type { EconInfo } from './HeaderStats';

interface Props {
  userId?: string;
  profile: any;
  open: boolean;
  onClose: () => void;
  onStatus: () => void;
  /** Le sélecteur de profil est affiché ailleurs ; ici seulement les liens du compte. */
  canUpload?: boolean;
  /** Boîte courriel configurée pour ce membre de l'équipe (null : aucune, le lien n'est pas affiché). */
  mail?: { unread: number } | null;
  econ?: EconInfo | null;
  /** Compte famille : le lien de gestion est pour le profil principal (ou un compte pas encore en famille) ; « changer de profil » quand la famille est active. */
  family?: { manage: boolean; onSwitch: (() => void) | null };
  onLogout: () => void;
}

/** Menu du compte : ouvert en cliquant sur son nom en haut du menu. Chiffres du compte et liens vers tout ce qui est à soi. */
export default function AccountMenu({ userId, profile, open, onClose, onStatus, canUpload = true, mail = null, econ = null, family, onLogout }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // Le menu du côté s'ouvre en dehors de la colonne (qui peut défiler) : on le place sous le nom, en position fixe.
  // Selon la résolution : la hauteur disponible sous le nom décide si le menu tient sur une colonne ; sinon il passe sur deux colonnes (et défile au besoin), sans jamais sortir de l'écran.
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number; compact: boolean } | null>(null);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = document.querySelector('.side-user-card')?.getBoundingClientRect();
      if (!r) return;
      const available = window.innerHeight - (r.bottom + 6) - 10;
      // Une colonne demande ~ 880 px ; en dessous, deux colonnes (si la largeur le permet).
      const compact = available < 880 && window.innerWidth >= 520;
      const width = compact ? 460 : 300;
      let top = r.bottom + 6;
      let maxHeight = available;
      // Écran vraiment court : on remonte le menu pour lui donner plus de place plutôt que de le laisser minuscule.
      if (maxHeight < 320) { top = Math.max(8, window.innerHeight - 330 - 10); maxHeight = window.innerHeight - top - 10; }
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top, maxHeight, compact });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('.side-user-card')) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc); };
  }, [open, onClose]);

  if (!open) return null;
  const links: [string, ReactNode, string][] = [
    ['/profile', '👤', 'Mon profil'],
    ...(family?.manage ? [['/family', '👨‍👩‍👧', 'Famille (profils)'] as [string, ReactNode, string]] : []),
    ['/referrals', '🎟️', 'Inviter un ami (invitations)'],
    ...(canUpload && userId ? [[`/browse?uploaderId=${userId}`, '⬆️', 'Mes uploads'] as [string, ReactNode, string]] : []),
    ['/activity', '📈', 'Mes torrents'],
    ['/historique', '🎬', 'Mon historique (Seeduction TV)'],
    ['/recap', '📅', 'Mon récap du mois'],
    ['/recap?semaine=', '📅', 'Ma semaine'],
    ['/series', '🔔', 'Mes séries suivies'],
    ['/seeds', '🌱', 'Mes seeds'],
    ['/hit-and-run', '⚠️', 'Hit & run'],
    ['/favorites', '⭐', 'Favoris'],
    ['/collections', '📚', 'Collections'],
    ['/messages', '✉️', 'Messages'],
    ['/requests', '💬', 'Mes demandes'],
    ['/bonus', '🎁', 'Boutique bonus'],
    ['/friends', '👫', 'Amis'],
    ['/integrations', '🔌', 'API & flux RSS'],
    ['/telegram', <TelegramLogo size={16} />, 'Telegram'],
    ['/achievements', '🏅', 'Mes réalisations'],
    ['/alerts', '🔔', 'Mes alertes'],
    ['/wiki', '📖', 'Wiki'],
  ];
  const mailLink: [string, ReactNode, string] = ['/courriel', '📬', 'Courriel'];

  // Tous les chiffres du compte (ils ne sont plus en pastilles dans la barre du haut). L'équipe n'est pas comptabilisée : points et seeds seulement.
  const staff = !!profile && ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(profile.role);
  const up = Number(profile?.uploaded ?? 0), down = Number(profile?.downloaded ?? 0);
  const minRatio = econ?.minRatio ?? 0.5;
  const margin = downloadMargin(up, down, minRatio, (econ?.graceGb ?? 5) * 1e9);
  const low = !!profile && profile.ratio != null && profile.ratio < 1;
  const stats: { to: string; label: string; value: string; color?: string; title?: string }[] = !profile ? [] : [
    ...(staff ? [] : [
      { to: '/profile', label: 'Ratio', value: profile.ratio != null ? profile.ratio.toFixed(2) : '∞', color: low ? 'var(--danger)' : 'var(--success)', title: `Upload divisé par le téléchargé (minimum du site : ${minRatio})` },
      { to: '/bonus', label: 'Marge', value: margin === null ? '∞' : formatBytes(margin), color: margin === null || margin > 0 ? 'var(--success)' : 'var(--danger)', title: 'Volume que tu peux encore télécharger avant blocage' },
      { to: '/seeds', label: 'Upload', value: formatBytes(profile.uploaded), color: 'var(--success)' },
      { to: '/freeleech', label: 'Téléchargé', value: formatBytes(profile.downloaded), color: 'var(--danger)', title: 'Les torrents freeleech ne comptent pas' },
    ]),
    { to: '/bonus', label: econ && econ.perHour > 0 ? `Points (+${formatNumber(Math.round(econ.perHour))}/h)` : 'Points bonus', value: formatNumber(Math.round(profile.bonusPoints)), color: '#fbbf24', title: 'À dépenser dans la boutique bonus' },
    ...(econ ? [{ to: '/seeds', label: 'En seed', value: String(econ.seeding), color: 'var(--success)' }] : []),
    ...(econ && !staff ? [{ to: '/hit-and-run', label: 'Hit & run', value: `${econ.hnr} / ${econ.hnrLimit}`, color: econ.hnr > 0 ? 'var(--danger)' : undefined, title: 'Torrents non régularisés / limite avant blocage' }] : []),
  ];

  // Dans <body> : la colonne du menu coupe tout ce qui dépasse (et un parent transformé casse la position fixe).
  return createPortal(
    <div className={`account-menu${pos?.compact ? ' compact' : ''}`} ref={ref} role="menu" aria-label="Menu du compte" style={pos ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight } : { visibility: 'hidden' }}>
      {stats.length > 0 && (
        <div className="account-stats">
          {stats.map((x) => <Link key={x.label} to={x.to} onClick={onClose} title={x.title}><span className="muted">{x.label}</span><strong style={x.color ? { color: x.color } : undefined}>{x.value}</strong></Link>)}
        </div>
      )}
      {staff && <p className="muted" style={{ margin: 0, fontSize: 12 }}>🛡️ Équipe : tes transferts ne sont pas comptabilisés.</p>}
      <div className="account-links">
        {mail && (
          <Link to={mailLink[0]} role="menuitem" onClick={onClose}><span aria-hidden>{mailLink[1]}</span>{mailLink[2]}{mail.unread > 0 && <span className="side-badge red" style={{ marginLeft: 'auto' }} title={`${mail.unread} courriel${mail.unread > 1 ? 's' : ''} non lu${mail.unread > 1 ? 's' : ''}`}>{mail.unread > 99 ? '99+' : mail.unread}</span>}</Link>
        )}
        {links.map(([to, icon, label]) => (
          <Link key={to} to={to} role="menuitem" onClick={onClose}><span aria-hidden>{icon}</span>{label}</Link>
        ))}
        {family?.onSwitch && <button type="button" role="menuitem" onClick={() => { onClose(); family.onSwitch?.(); }}><span aria-hidden>↔</span>Changer de profil</button>}
        <button type="button" role="menuitem" onClick={() => { onClose(); window.dispatchEvent(new Event(START_TOUR_EVENT)); }}><span aria-hidden>🧭</span>Revoir la visite guidée</button>
        <button type="button" role="menuitem" onClick={onStatus}><span aria-hidden>🟢</span>Changer mon statut</button>
        <button type="button" role="menuitem" onClick={onLogout}><span aria-hidden>⎋</span>Se déconnecter</button>
      </div>
    </div>,
    document.body,
  );
}

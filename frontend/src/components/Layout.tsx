import { useSnapshot } from '../lib/snapshot';
import Nick from './Nick';
import Emo from './Emo';
import Ic, { GROUP_IC } from './Ic';
import { PageArt } from './SectionArt';
import { applyDefaultView } from '../lib/viewMode';
import { applyTipStyle } from '../lib/tipStyle';
import { useEventTheme } from '../store/eventTheme';
import { applyOrder, classicSort, NAV_CLASSIC_LABELS, NAV_DEFAULT_PINNED, useNavPrefs } from '../lib/navPrefs';
import { useHomeLayout } from '../lib/homeLayout';
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, FormEvent } from 'react';
import { Outlet, Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { api } from '../api/client';
import { dueOnNav } from '../lib/navFresh';
import { formatBytes, formatNumber } from '../lib/format';
import HeaderStats, { type EconInfo } from './HeaderStats';
import MessageRequestDialog from './MessageRequestDialog';
import NotificationsBell from './NotificationsBell';
import TelegramHeaderLink from './TelegramHeaderLink';
import InstallPrompt from './InstallPrompt';
import ThemeSwitcher from './ThemeSwitcher';
import SearchBox from './SearchBox';
import { addSearch } from '../lib/searchHistory';
import Avatar from './Avatar';
import QuickSearch from './QuickSearch';
import ChatDock from './ChatDock';
import BackToTop from './BackToTop';
import MiniLivePlayer from './MiniLivePlayer';
import BrowserNotifications from './BrowserNotifications';
import IdleWatcher from './IdleWatcher';
import NotificationAutoRead from './NotificationAutoRead';
import { EventIcon, EventRoot, EventStrip } from './EventDecor';
import NewYearCountdown from './NewYearCountdown';
import CanadiensPill from './CanadiensPill';
import MyUploadsIcon from './MyUploadsIcon';
import { useMyUploads } from '../store/myUploads';
import FriendsMenu from './FriendsMenu';
import MessagesMenu from './MessagesMenu';
import { useDonors } from '../store/donors';
import { useDeleted } from '../store/deleted';
import { useRanks } from '../store/ranks';
import ChatRail from './ChatRail';
import StatusSwitcher from './StatusSwitcher';
import { useDmStore } from '../store/dm';
import { useMessenger, privateUnreadOf, publicUnreadOf } from '../store/messenger';
import { useQueue } from '../store/queue';
import { useSupport } from '../store/support';
import { useNewsUnseen } from '../lib/news';
import { ProfileName } from './UserLink';
import Breadcrumbs from './Breadcrumbs';
import HelpButton from './HelpButton';
import { trackPage, trackSettings } from '../lib/usage';
import Staff2faBanner from './Staff2faBanner';
import { useMailStore } from '../store/mail';
import { PageLoading } from './Loading';
import AccountMenu from './AccountMenu';
import SeedObligations from './SeedObligations';
import PotBoostBar from './PotBoostBar';
import TvInviteBar from './TvInviteBar';
import WelcomeTour, { ACCOUNT_MENU_EVENT } from './WelcomeTour';
import { useTheme } from '../lib/theme';
import { useHolidays } from '../lib/holidays';
import { PRESENCE_OPTIONS } from '../lib/presence';

export interface Profile {
  id: string;
  username: string;
  role: string;
  uploaded: string;
  downloaded: string;
  bonusPoints: number;
  ratio: number | null;
  createdAt: string;
  avatarUrl?: string | null;
  presenceStatus?: 'ONLINE' | 'AWAY' | 'BUSY' | 'INVISIBLE';
  statusText?: string | null;
  watching?: string | null;
  _count: { torrentsUploaded: number; invitees: number };
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  imageUrl?: string | null;
  _count?: { torrents: number };
  children?: { id: string; _count?: { torrents: number } }[];
}

export interface LayoutContext {
  profile: Profile | null;
  categories: Category[];
}

export const CATEGORY_STYLE: Record<string, { icon: string; color: string }> = {
  films: { icon: '🎬', color: '#7aa0ff' },
  'series-tv': { icon: '📺', color: '#c084fc' },
  musique: { icon: '🎵', color: '#f472b6' },
  jeux: { icon: '🎮', color: '#4caf50' },
  applications: { icon: '💻', color: '#e0b84a' },
  animes: { icon: '🌸', color: '#ef6c4a' },
  livres: { icon: '📚', color: '#2dd4bf' },
  xxx: { icon: '🔞', color: '#9fb8a0' },
  jeunesse: { icon: '🧸', color: '#facc15' },
  'spectacles-et-humour': { icon: '🎭', color: '#fb923c' },
  sports: { icon: '🏆', color: '#38bdf8' },
  'formations-et-cours': { icon: '🎓', color: '#a3e635' },
  autres: { icon: '📁', color: '#94a3b8' },
  'films-videos': { icon: '🎬', color: '#7aa0ff' },
  ebook: { icon: '📚', color: '#2dd4bf' },
  audio: { icon: '🎵', color: '#f472b6' },
  'jeux-video': { icon: '🎮', color: '#4caf50' },
  emulation: { icon: '🕹️', color: '#f59e0b' },
  gps: { icon: '🧭', color: '#22d3ee' },
  nulled: { icon: '🧩', color: '#a78bfa' },
  'imprimante-3d': { icon: '🧊', color: '#fb7185' },
};

type NavGroupId = 'accueil' | 'catalogue' | 'bibliotheque' | 'communaute' | 'jeux' | 'perso' | 'aide' | 'equipe';
export interface NavItem { to: string; icon: string; cls: string; label: string; match: (path: string) => boolean; group: NavGroupId; staffOnly?: boolean; adminOnly?: boolean; /** Visible seulement pendant une diffusion en direct. */ liveOnly?: boolean; /** Seulement dans le menu latéral groupé (pas dans la barre du haut du thème classique). */ sideOnly?: boolean }

/** Les sections du menu latéral : chacune se replie d'un clic (celle de la page courante s'ouvre tout seul ; les quatre premières sont ouvertes au départ). */
export const NAV_GROUPS: { id: NavGroupId; icon: string; label: string; color: string }[] = [
  { id: 'accueil', icon: '🏠', label: 'Accueil', color: '#f59e0b' },
  { id: 'catalogue', icon: '🎬', label: 'Catalogue', color: '#38bdf8' },
  { id: 'bibliotheque', icon: '📚', label: 'Ma bibliothèque', color: '#34d399' },
  { id: 'communaute', icon: '👥', label: 'Communauté', color: '#f472b6' },
  { id: 'jeux', icon: '🎲', label: 'Jeux', color: '#a78bfa' },
  { id: 'perso', icon: '👤', label: 'Personnel', color: '#fb923c' },
  { id: 'aide', icon: '❓', label: 'Aide', color: '#2dd4bf' },
  { id: 'equipe', icon: '🛡️', label: 'Équipe', color: '#f87171' },
];
const DEFAULT_OPEN_GROUPS = ['accueil', 'catalogue', 'bibliotheque', 'communaute'];

const starts = (prefix: string) => (p: string) => p === prefix || p.startsWith(`${prefix}/`);

/** Le lien de la section en cours est surligné (les pages de détail comptent dans leur section : un torrent → Parcourir). */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', icon: '🏠', cls: 'c-home', label: 'Tableau de bord', match: (p) => p === '/', group: 'accueil' },
  { to: '/news', icon: '📰', cls: 'c-rules', label: 'Nouvelles', match: starts('/news'), group: 'accueil' },
  { to: '/browse', icon: '🔍', cls: 'c-search', label: 'Parcourir', match: (p) => (starts('/browse')(p) && !window.location.search.includes('categoryId=') && !window.location.search.includes('quebec=')) || starts('/torrents')(p) || starts('/entities')(p), group: 'catalogue' },
  { to: '/browse?quebec=all', icon: '⚜️', cls: 'c-search', label: 'Québec Only', match: (p) => starts('/browse')(p) && window.location.search.includes('quebec='), group: 'catalogue' },
  { to: '/decouvrir', icon: '🆕', cls: 'c-search', label: 'Nouveautés', match: (p) => starts('/decouvrir')(p) && (!window.location.search.includes('s=') || window.location.search.includes('s=nouveautes')), group: 'catalogue' },
  { to: '/decouvrir?s=populaires', icon: '🔥', cls: 'c-search', label: 'Plus populaires', match: (p) => starts('/decouvrir')(p) && window.location.search.includes('s=populaires'), group: 'catalogue' },
  { to: '/decouvrir?s=pour-toi', icon: '✨', cls: 'c-search', label: 'Recommandé pour toi', match: (p) => starts('/decouvrir')(p) && window.location.search.includes('s=pour-toi'), group: 'catalogue' },
  { to: '/decouvrir?s=freeleech', icon: '🎁', cls: 'c-search', label: 'Freeleech', match: (p) => starts('/decouvrir')(p) && window.location.search.includes('s=freeleech'), group: 'catalogue' },
  { to: '/application', icon: '🎬', cls: 'c-search', label: 'Seeduction TV', match: (p) => starts('/application')(p) || starts('/player')(p), group: 'catalogue' },
  { to: '/appareils', icon: '🎛️', cls: 'c-search', label: 'Mon espace Seeduction TV', match: starts('/appareils'), group: 'bibliotheque' },
  { to: '/suggestions', icon: '💡', cls: 'c-forum', label: 'Suggestions', match: starts('/suggestions'), group: 'communaute' },
  { to: '/dead', icon: '☠️', cls: 'c-forum', label: 'Réanimation', match: starts('/dead'), group: 'catalogue' },
  { to: '/activity', icon: '📈', cls: 'c-search', label: 'Mes torrents', match: (p) => starts('/activity')(p) && !window.location.search.includes('statut='), group: 'bibliotheque', sideOnly: true },
  { to: '/series', icon: '📺', cls: 'c-search', label: 'Mes séries', match: starts('/series'), group: 'bibliotheque', sideOnly: true },
  { to: '/activity?statut=leeching', icon: '⬇️', cls: 'c-search', label: 'Téléchargements en cours', match: (p) => starts('/activity')(p) && window.location.search.includes('statut=leeching'), group: 'bibliotheque', sideOnly: true },
  { to: '/activity?statut=completed', icon: '✅', cls: 'c-search', label: 'Téléchargements complétés', match: (p) => starts('/activity')(p) && window.location.search.includes('statut=completed'), group: 'bibliotheque', sideOnly: true },
  { to: '/activity?statut=own', icon: '📤', cls: 'c-search', label: 'Mes envois', match: (p) => starts('/activity')(p) && window.location.search.includes('statut=own'), group: 'bibliotheque', sideOnly: true },
  { to: '/activity?statut=seeding', icon: '🌱', cls: 'c-search', label: 'Mes seeds', match: (p) => starts('/seeds')(p) || starts('/hit-and-run')(p) || (starts('/activity')(p) && window.location.search.includes('statut=seeding')), group: 'bibliotheque', sideOnly: true },
  { to: '/favorites', icon: '⭐', cls: 'c-collections', label: 'Favoris', match: starts('/favorites'), group: 'bibliotheque' },
  { to: '/collections', icon: '📚', cls: 'c-collections', label: 'Collections', match: starts('/collections'), group: 'bibliotheque' },
  { to: '/requests', icon: '💬', cls: 'c-chat', label: 'Demandes', match: starts('/requests'), group: 'bibliotheque' },
  { to: '/upload', icon: '⬆️', cls: 'c-upload', label: 'Envoyer', match: starts('/upload'), group: 'bibliotheque' },
  { to: '/chat', icon: '🗨️', cls: 'c-livechat', label: 'Chat', match: starts('/chat'), group: 'communaute' },
  { to: '/forum', icon: '👥', cls: 'c-forum', label: 'Forums', match: starts('/forum'), group: 'communaute' },
  { to: '/fil', icon: '🧱', cls: 'c-collections', label: 'Fil des membres', match: starts('/fil'), group: 'communaute' },
  { to: '/friends', icon: '👫', cls: 'c-collections', label: 'Amis', match: starts('/friends'), group: 'communaute' },
  { to: '/teams', icon: '🏴', cls: 'c-forum', label: 'Teams', match: starts('/teams'), group: 'communaute' },
  { to: '/fondateurs', icon: '🏅', cls: 'c-collections', label: 'Fondateurs', match: starts('/fondateurs'), group: 'communaute', sideOnly: true },
  { to: '/canadiens-en-direct', icon: '🔴', cls: 'c-livechat', label: 'Canadiens en direct', match: starts('/canadiens-en-direct'), liveOnly: true, group: 'communaute' },
  { to: '/stats', icon: '📊', cls: 'c-search', label: 'Stats et classements', match: (p) => starts('/stats')(p) || starts('/leaderboard')(p) || starts('/hall-of-fame')(p), group: 'communaute' },
  { to: '/jeux', icon: '🎲', cls: 'c-chat', label: 'Tous les jeux', match: (p) => p === '/jeux', group: 'jeux' },
  { to: '/jeux/mise-o-jeu', icon: '🏒', cls: 'c-chat', label: 'Mise-O-jeu', match: starts('/jeux/mise-o-jeu'), group: 'jeux', sideOnly: true },
  { to: '/jeux/duels', icon: '⚔️', cls: 'c-chat', label: 'Duels', match: starts('/jeux/duels'), group: 'jeux', sideOnly: true },
  { to: '/jeux/defis', icon: '🏆', cls: 'c-chat', label: 'Défis', match: starts('/jeux/defis'), group: 'jeux', sideOnly: true },
  { to: '/jeux/quiz', icon: '❓', cls: 'c-chat', label: 'Quiz', match: starts('/jeux/quiz'), group: 'jeux', sideOnly: true },
  { to: '/profile', icon: '🪪', cls: 'c-home', label: 'Mon profil', match: starts('/profile'), group: 'perso', sideOnly: true },
  { to: '/historique', icon: '🎬', cls: 'c-home', label: 'Mon historique', match: starts('/historique'), group: 'perso', sideOnly: true },
  { to: '/bonus', icon: '✦', cls: 'c-rules', label: 'Points bonus', match: starts('/bonus'), group: 'perso', sideOnly: true },
  { to: '/referrals', icon: '🎟️', cls: 'c-rules', label: 'Inviter un ami', match: starts('/referrals'), group: 'perso', sideOnly: true },
  { to: '/wiki', icon: '📖', cls: 'c-rules', label: 'Wiki', match: (p) => starts('/wiki')(p) || starts('/rules')(p), group: 'aide' },
  { to: '/support', icon: '🛟', cls: 'c-livechat', label: 'Support', match: starts('/support'), group: 'aide' },
  { to: '/soutenir', icon: '❤️', cls: 'c-rules', label: 'Soutenir', match: starts('/soutenir'), group: 'aide' },
  { to: '/staff-board', icon: '📋', cls: 'c-staff', label: 'Tableau de bord', match: starts('/staff-board'), staffOnly: true, group: 'equipe' },
  { to: '/moderation', icon: '🛡️', cls: 'c-staff', label: 'Modération', match: starts('/moderation'), staffOnly: true, group: 'equipe' },
  { to: '/equipe', icon: '🏅', cls: 'c-staff', label: 'Équipe et rangs', match: starts('/equipe'), staffOnly: true, group: 'equipe' },
  { to: '/admin', icon: '👑', cls: 'c-staff', label: 'Staff', match: starts('/admin'), staffOnly: true, group: 'equipe' },
];

/**
 * Compte famille : tant que le profil n'est pas choisi (jeton « de compte »), aucune page du site ne s'affiche ni ne fait
 * d'appel — on va droit à l'écran « Qui est-ce ? ».
 */
export default function Layout() {
  const token = useAuthStore((s) => s.accessToken);
  const scope = useAuthStore((s) => s.scope);
  if (token && scope === 'account') return <Navigate to="/profiles" replace />;
  return <LayoutInner />;
}

function LayoutInner() {
  const { user, accessToken, logout, login } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [profile, setProfile] = useSnapshot<Profile | null>('profile', null);
  const navPrefs = useNavPrefs((st) => st.prefs); // style, taille et liens du menu de gauche (Profil > Compte > Menu de gauche)
  // Grand écran (menu latéral ou barre du haut) ou petit écran (tiroir) : la limite est celle de la mise en page mobile (980 px).
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 981px)').matches);
  useEffect(() => { const m = window.matchMedia('(min-width: 981px)'); const h = () => setWide(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h); }, []);
  // Statistiques anonymes (Admin > Tendances) : pages ouvertes et, une fois par jour, réglages choisis.
  useEffect(() => { trackPage(location.pathname); }, [location.pathname]);
  useEffect(() => { trackSettings(); }, []);
  // Style « Deux niveaux » : la section choisie ; style « Épinglés » : le menu complet ouvert ou non ; barre du haut : le menu déroulant ouvert.
  const [railGroup, setRailGroup] = useState(() => { try { return localStorage.getItem('side-rail-group') ?? ''; } catch { return ''; } });
  const pickRail = (id: string) => { setRailGroup(id); try { localStorage.setItem('side-rail-group', id); } catch { /* préférence facultative */ } };
  const [allOpen, setAllOpen] = useState(() => { try { return localStorage.getItem('side-pinned-all') === '1'; } catch { return false; } });
  const toggleAll = () => setAllOpen((v) => { const n = !v; try { localStorage.setItem('side-pinned-all', n ? '1' : '0'); } catch { /* idem */ } return n; });
  const [topOpen, setTopOpen] = useState<string | null>(null);
  // Barre du haut : elle reste collée en haut de l'écran et se compacte dès qu'on défile (menu, recherche et infos du membre restent visibles).
  const [compact, setCompact] = useState(false);
  // La barre du haut s'adapte à la largeur sans jamais sauter de ligne : si elle déborde, elle se resserre par paliers (0 = complète ; 1 = sans nom du site ni chevrons ;
  // 2 = icônes seules ; 3 = encore plus serrée). On repart du palier 0 quand la fenêtre ou le contenu change.
  const topRef = useRef<HTMLElement | null>(null);
  const [topFit, setTopFit] = useState(0);
  const topOn = navPrefs.style === 'top' && wide;
  const fitKey = [compact, topOn, navPrefs.size, navPrefs.icons, navPrefs.spacing, navPrefs.hidden.join(','), navPrefs.order.join(','), profile?.statusText ?? '', profile?.watching ?? '', user?.username ?? ''].join('|');
  const [fitTick, setFitTick] = useState(0);
  useEffect(() => { const r = () => { setTopFit(0); setFitTick((t) => t + 1); }; window.addEventListener('resize', r); return () => window.removeEventListener('resize', r); }, []);
  // La barre change aussi de largeur sans que la fenêtre bouge (la barre de défilement de la page apparaît une fois le contenu chargé) : on re-mesure alors, sans réagir aux changements de hauteur.
  useEffect(() => {
    const el = topRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w) { w = el.clientWidth; setTopFit(0); setFitTick((t) => t + 1); }
      else if (el.scrollWidth > el.clientWidth + 1) setTopFit((f) => (f < 3 ? f + 1 : f)); // un contenu qui grandit après coup (statistiques chargées) : on resserre d'un cran
    });
    ro.observe(el);
    el.querySelectorAll(':scope > *, :scope > * > *').forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [topOn]);
  useEffect(() => { setTopFit(0); }, [fitKey]);
  // Mesure après chaque palier (et non à chaque rendu) : pas de boucle possible.
  useLayoutEffect(() => {
    const el = topRef.current;
    if (topOn && el && topFit < 3 && el.scrollWidth > el.clientWidth + 1) setTopFit((f) => f + 1);
  }, [topFit, topOn, fitKey, fitTick]);
  useEffect(() => {
    const h = () => setCompact(window.scrollY > 48);
    h();
    window.addEventListener('scroll', h, { passive: true });
    return () => window.removeEventListener('scroll', h);
  }, []);
  useEffect(() => { setTopOpen(null); }, [location.pathname]);
  useEffect(() => {
    if (!topOpen) return;
    const h = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.top-grp')) setTopOpen(null); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [topOpen]);
  const [categories, setCategories] = useSnapshot<Category[]>('categories', []);
  // Torrents sans seeder que ce membre a déjà téléchargés : la pastille « Réanimation » l'invite à les remettre en seed.
  const [deadMine, setDeadMine] = useState(0);
  const [search, setSearch] = useState('');
  // Le texte du champ de recherche ne suit pas le membre d'une section à l'autre : il n'est conservé que tant qu'on affiche les résultats de cette recherche.
  useEffect(() => {
    setSearch(location.pathname === '/browse' ? new URLSearchParams(location.search).get('search') ?? '' : '');
  }, [location.pathname, location.search]);
  const [statusOpen, setStatusOpen] = useState(false);
  const theme = useTheme();
  const holidays = useHolidays(!!accessToken);
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('sideCollapsed') === '1'; } catch { return false; }
  });
  // Les donateurs (❤️ à côté de leur pseudo, partout) : chargés une fois connecté, rafraîchis toutes les 10 minutes.
  useEffect(() => {
    if (!profile) return;
    void useDonors.getState().load();
    void useDeleted.getState().load();
    void useRanks.getState().load();
    const t = window.setInterval(() => { void useDonors.getState().load(); void useDeleted.getState().load(); void useRanks.getState().load(); }, 10 * 60_000);
    return () => window.clearInterval(t);
  }, [profile?.id]);
  // Les @pseudo écrits dans du texte formaté (forum, commentaires...) sont des liens simples : on les ouvre sans recharger le site.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a.mention') as HTMLAnchorElement | null;
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      navigate(a.getAttribute('href') ?? '/');
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [navigate]);
  // Menu réduit : les bulles de discussion et les fenêtres se recollent à ses icônes (voir index.css, body.side-collapsed).
  useEffect(() => {
    document.body.classList.toggle('side-collapsed', collapsed);
    return () => document.body.classList.remove('side-collapsed');
  }, [collapsed]);
  // Les bulles de discussion et les fenêtres de chat se placent d'après le menu choisi : --nav-l / --nav-r = la place prise par le menu à gauche / à droite
  // (sa largeur réelle, réduite ou réglée par le membre ; rien avec la barre du haut ni sur petit écran), lues par index.css.
  useEffect(() => {
    const top = navPrefs.style === 'top' && wide;
    const side = top || !wide ? 0 : collapsed ? 82 : navPrefs.width || (navPrefs.style === 'rail' ? 340 : 252);
    const b = document.body;
    b.style.setProperty('--nav-l', navPrefs.side === 'left' ? `${side}px` : '0px');
    b.style.setProperty('--nav-r', navPrefs.side === 'right' ? `${side}px` : '0px');
    return () => { b.style.removeProperty('--nav-l'); b.style.removeProperty('--nav-r'); };
  }, [navPrefs.style, navPrefs.side, navPrefs.width, collapsed, wide]);
  function toggleCollapsed() {
    setCollapsed((v) => {
      try { localStorage.setItem('sideCollapsed', v ? '0' : '1'); } catch { /* stockage indisponible */ }
      return !v;
    });
  }
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [pendingFriendRequests, setPendingFriendRequests] = useState(0);
  const [forumUnread, setForumUnread] = useState(0);
  const [friendIds, setFriendIds] = useState<string[]>([]);
  const onlineMap = useMessenger((s) => s.online);
  const friendsOnline = friendIds.filter((id) => (onlineMap[id] ?? 'OFFLINE') !== 'OFFLINE').length;
  const [econ, setEcon] = useState<EconInfo | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => { api.get('/roadmap/version').then((r) => setVersion(r.data.version)).catch(() => {}); }, []);
  const dmConnect = useDmStore((s) => s.connect);
  const dmDisconnect = useDmStore((s) => s.disconnect);
  const dmBump = useDmStore((s) => s.friendRequestBump);
  const msgrConnect = useMessenger((s) => s.connect);
  const msgrDisconnect = useMessenger((s) => s.disconnect);
  const privUnread = useMessenger((s) => privateUnreadOf(s.conversations));
  const pubUnread = useMessenger((s) => publicUnreadOf(s.conversations));
  const queueTotal = useQueue((s) => s.total);
  const refreshQueue = useQueue((s) => s.refresh);
  const resetQueue = useQueue((s) => s.reset);
  const supportMine = useSupport((s) => s.mine);
  const supportStaff = useSupport((s) => s.staff);
  const refreshSupport = useSupport((s) => s.refreshBadge);
  const [accountOpen, setAccountOpen] = useState(false);
  // La visite guidée ouvre et referme le menu du compte pour le montrer.
  useEffect(() => {
    const on = (e: Event) => setAccountOpen(!!(e as CustomEvent).detail);
    window.addEventListener(ACCOUNT_MENU_EVENT, on);
    return () => window.removeEventListener(ACCOUNT_MENU_EVENT, on);
  }, []);
  const newsUnseen = useNewsUnseen((s) => s.unseen);
  const refreshNews = useNewsUnseen((s) => s.refresh);
  useEffect(() => {
    if (!accessToken) return;
    void refreshNews();
    const t = setInterval(() => { if (!document.hidden) void refreshNews(); }, 5 * 60_000);
    return () => clearInterval(t);
  }, [accessToken, refreshNews]);

  // Compteur de messages privés non lus (pastille de l'icône ✉️) : rafraîchi à chaque changement de page, toutes les minutes, et dès qu'un message est lu.
  // « Mes envois » : torrents à corriger (demande de l'équipe). Rafraîchi à chaque changement de page et toutes les 2 minutes.
  const refreshMyUploads = useMyUploads((s) => s.refresh);
  const myUploadsHold = useMyUploads((s) => s.hold);
  useEffect(() => {
    if (accessToken && dueOnNav('uploads', accessToken, location.pathname, '/mes-envois')) void refreshMyUploads();
  }, [accessToken, location.pathname, refreshMyUploads]);
  useEffect(() => {
    if (!accessToken) return;
    const t = setInterval(() => { if (!document.hidden) void refreshMyUploads(); }, 2 * 60_000);
    return () => clearInterval(t);
  }, [accessToken, refreshMyUploads]);

  const refreshUnreadMessages = useCallback(() => {
    if (!accessToken) return;
    api.get('/messages/unread-count').then((r) => setUnreadMessages(Number(r.data) || 0)).catch(() => {});
  }, [accessToken]);
  useEffect(() => {
    setDrawer(false);
    if (accessToken && dueOnNav('messages', accessToken, location.pathname, '/messages')) refreshUnreadMessages();
  }, [location.pathname, refreshUnreadMessages]);
  useEffect(() => {
    if (!accessToken) return;
    const t = setInterval(() => { if (!document.hidden) refreshUnreadMessages(); }, 60_000);
    window.addEventListener('pm:changed', refreshUnreadMessages);
    return () => { clearInterval(t); window.removeEventListener('pm:changed', refreshUnreadMessages); };
  }, [accessToken, refreshUnreadMessages]);

  // Chat privé (amis) et chat public : connectés tant qu'on est authentifié, indépendamment de la page affichée
  // (façon Messenger — accessibles partout via les bulles, pas seulement sur leurs pages dédiées).
  useEffect(() => {
    if (accessToken && user) { dmConnect(accessToken); msgrConnect(accessToken, { id: user.id, username: user.username }); }
    else { dmDisconnect(); msgrDisconnect(); }
    return () => { if (!accessToken) { dmDisconnect(); msgrDisconnect(); } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) { setPendingFriendRequests(0); return; }
    const load = () => api.get('/friends').then((r) => { setPendingFriendRequests(r.data.incoming?.length ?? 0); setFriendIds((r.data.friends ?? []).map((f: any) => f.id)); }).catch(() => {});
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 90_000);
    return () => clearInterval(t);
  }, [accessToken, dmBump]);

  // Hit & run, torrents en seed : pastilles du haut, rafraîchies à chaque page puis toutes les 2 minutes.
  const loadEcon = useCallback(() => {
    api.get('/bonus/me').then((r) => setEcon({
      seeding: r.data.seedingCount ?? 0, hnr: (r.data.unresolved ?? []).filter((u: { repairing?: boolean }) => !u.repairing).length, perHour: r.data.perHour ?? 0, minRatio: r.data.minRatio ?? 0.5, graceGb: r.data.rules?.ratioGraceGb ?? 5,
      giftGb: r.data.rules?.welcomeUploadGb ?? 0, hnrSeedHours: r.data.rules?.hnrSeedHours ?? 72, hnrRatio: r.data.rules?.hnrRatio ?? 1, hnrLimit: r.data.rules?.hnrLimit ?? 5, maxTorrents: r.data.rules?.bonusMaxTorrents ?? 200,
    })).catch(() => {});
  }, []);
  useEffect(() => {
    if (!accessToken) return;
    if (dueOnNav('economy', accessToken, location.pathname, '/hit')) loadEcon();
  }, [accessToken, location.pathname]);
  useEffect(() => {
    if (!accessToken) return;
    const t = setInterval(() => { if (!document.hidden) loadEcon(); }, 120_000);
    return () => clearInterval(t);
  }, [accessToken]);

  // Sujets non lus du forum (pastille du menu) : en changeant de page, puis toutes les 2 minutes.
  const loadForumUnread = useCallback(() => { api.get('/forum/unread-count').then((r) => setForumUnread(Number(r.data?.unread) || 0)).catch(() => {}); }, []);
  useEffect(() => {
    if (!accessToken) { setForumUnread(0); return; }
    if (dueOnNav('forum', accessToken, location.pathname, '/forum')) loadForumUnread();
  }, [accessToken, location.pathname]);
  useEffect(() => {
    if (!accessToken) return;
    const t = setInterval(() => { if (!document.hidden) loadForumUnread(); }, 120_000);
    return () => clearInterval(t);
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) return;
    api.get('/categories').then((r) => setCategories(r.data)).catch(() => {});
  }, [accessToken]);

  useEffect(() => {
    if (accessToken) {
      api.get('/users/me').then((r) => { setProfile(r.data); useNavPrefs.getState().hydrate(r.data.navPrefs); useHomeLayout.getState().hydrate(r.data.homeLayout); applyDefaultView(r.data.defaultView); applyTipStyle(r.data.tipStyle); useEventTheme.getState().applyAccountMtlSound(r.data.goalSound === true); useMessenger.getState().setBubbles(r.data.chatBubbles !== false); }).catch(() => {});
    } else {
      setProfile(null);
    }
  }, [accessToken]);

  // Les chiffres du haut (ratio, upload, téléchargé, points) restent à jour : sans ça ils gardaient les valeurs de la connexion pendant que les listes de membres montraient les chiffres du moment.
  // On ne remplace que les statistiques et « Regarde … » (pas le reste du profil, pour ne pas écraser un réglage en cours de modification).
  useEffect(() => {
    if (!accessToken) return;
    let last = Date.now();
    const refresh = () => {
      if (document.hidden) return;
      last = Date.now();
      api.get('/users/me').then((r) => setProfile((p) => (p ? { ...p, uploaded: r.data.uploaded, downloaded: r.data.downloaded, bonusPoints: r.data.bonusPoints, ratio: r.data.ratio, watching: r.data.watching } : r.data))).catch(() => undefined);
    };
    const t = setInterval(refresh, 60_000);
    const onVisible = () => { if (!document.hidden && Date.now() - last > 10_000) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  }, [accessToken]);

  // Compte famille : revenir à l'écran « Qui est-ce ? » (nouveau choix de profil, et son NIP s'il en a un).
  async function switchProfile() {
    try {
      const { data } = await api.post('/family/exit');
      msgrDisconnect();
      dmDisconnect();
      login(data.accessToken, user, 'account');
      navigate('/profiles');
    } catch { /* session expirée : l'intercepteur s'en occupe */ }
  }

  const isStaff = ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(user?.role ?? '');
  const isAdmin = ['ADMIN', 'OWNER'].includes(user?.role ?? '');

  // Direct : le lien du menu n'apparaît que pendant une diffusion planifiée (page « Direct » ; Admin > Direct).
  const [liveNow, setLiveNow] = useState(false);
  useEffect(() => {
    if (!accessToken) { setLiveNow(false); return; }
    const load = () => api.get('/live').then((r) => setLiveNow(!!r.data?.live)).catch(() => undefined);
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => clearInterval(t);
  }, [accessToken]);

  // Courriel (équipe) : le lien apparaît dans le menu du compte seulement si une boîte a été configurée pour ce membre ; pastille = courriels non lus.
  const [hasMail, setHasMail] = useState(false);
  const publishMail = useMailStore((st) => st.setHasMail);
  useEffect(() => { publishMail(hasMail); }, [hasMail, publishMail]);
  const [mailUnread, setMailUnread] = useState(0);
  useEffect(() => {
    if (!accessToken || !isStaff) { setHasMail(false); setMailUnread(0); return; }
    api.get('/webmail/mailboxes').then((r) => setHasMail((r.data?.length ?? 0) > 0)).catch(() => setHasMail(false));
  }, [accessToken, isStaff]);
  useEffect(() => {
    if (!accessToken || !hasMail) { setMailUnread(0); return; }
    const load = () => api.get('/webmail/unread').then((r) => setMailUnread(r.data.unread ?? 0)).catch(() => undefined);
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 120_000);
    return () => clearInterval(t);
  }, [accessToken, hasMail, location.pathname === '/courriel']);

  // File de modération (staff) : pastille du menu, recomptée à chaque changement de page et toutes les minutes.
  useEffect(() => {
    if (!accessToken || !isStaff) { resetQueue(); return; }
    if (dueOnNav('queue', accessToken, location.pathname, '/moderation')) void refreshQueue();
  }, [accessToken, isStaff, location.pathname, refreshQueue, resetQueue]);
  useEffect(() => {
    if (!accessToken || !isStaff) return;
    const t = setInterval(() => { if (!document.hidden) void refreshQueue(); }, 60_000);
    return () => clearInterval(t);
  }, [accessToken, isStaff, refreshQueue]);

  useEffect(() => {
    if (!accessToken) return;
    const load = () => api.get('/stats/dead/mine-count').then((r) => setDeadMine(r.data.count ?? 0)).catch(() => {});
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 10 * 60_000);
    return () => clearInterval(t);
  }, [accessToken]);

  // Pastille du support : réponses non lues à mes billets (et, pour l'équipe, billets en attente).
  useEffect(() => {
    if (accessToken && dueOnNav('support', accessToken, location.pathname, '/support')) void refreshSupport();
  }, [accessToken, refreshSupport, location.pathname]);
  useEffect(() => {
    if (!accessToken) return;
    const t = setInterval(() => { if (!document.hidden) void refreshSupport(); }, 60_000);
    return () => clearInterval(t);
  }, [accessToken, refreshSupport]);

  /** Pastilles d'un lien du menu : messages privés / publics non lus pour « Chat », éléments à traiter pour « Modération ». */
  // Thème d'événement : une petite icône à la suite de quelques entrées du menu (chacune la sienne).
  const EVENT_NAV: Record<string, number> = { '/news': 0, '/forum': 1, '/chat': 2, '/requests': 3, '/suggestions': 4, '/soutenir': 5 };
  const evNav = (to: string) => (to in EVENT_NAV ? <EventIcon seed={EVENT_NAV[to]} size={15} className="ev-nav" /> : null);
  const badgesFor = (item: NavItem) => {
    const fmt = (n: number) => (n > 99 ? '99+' : String(n));
    if (item.to === '/chat') {
      return (
        <>
          {privUnread > 0 && <span className="side-badge red" title={`${privUnread} message${privUnread > 1 ? 's' : ''} privé${privUnread > 1 ? 's' : ''} non lu${privUnread > 1 ? 's' : ''}`}>{fmt(privUnread)}</span>}
          {pubUnread > 0 && <span className="side-badge red outline" title={`${pubUnread} message${pubUnread > 1 ? 's' : ''} public${pubUnread > 1 ? 's' : ''} non lu${pubUnread > 1 ? 's' : ''}`}># {fmt(pubUnread)}</span>}
        </>
      );
    }
    if (item.to === '/friends') {
      return (
        <>
          {pendingFriendRequests > 0 && <span className="side-badge red" title={`${pendingFriendRequests} demande${pendingFriendRequests > 1 ? 's' : ''} d'ami`}>{fmt(pendingFriendRequests)}</span>}
          {friendsOnline > 0 && <span className="side-badge green" title={`${friendsOnline} ami${friendsOnline > 1 ? 's' : ''} en ligne`}>{fmt(friendsOnline)}</span>}
        </>
      );
    }
    if (item.to === '/upload' && myUploadsHold > 0) return <span className="side-badge red" title={`${myUploadsHold} torrent${myUploadsHold > 1 ? 's' : ''} à corriger : l'équipe te demande une modification`}>{fmt(myUploadsHold)}</span>;
    if (item.to === '/dead' && deadMine > 0) return <span className="side-badge red" title={`${deadMine} torrent${deadMine > 1 ? 's' : ''} sans seeder que tu peux relancer`}>{fmt(deadMine)}</span>;
    if (item.to === '/forum' && forumUnread > 0) return <span className="side-badge red" title={`${forumUnread} sujet${forumUnread > 1 ? 's' : ''} non lu${forumUnread > 1 ? 's' : ''} dans le forum`}>{fmt(forumUnread)}</span>;
    if (item.to === '/news' && newsUnseen > 0) return <span className="side-badge red" title={`${newsUnseen} nouvelle${newsUnseen > 1 ? 's' : ''} non lue${newsUnseen > 1 ? 's' : ''}`}>{fmt(newsUnseen)}</span>;
    if (item.to === '/support' && supportMine > 0) {
      return (
        <>
          {supportMine > 0 && <span className="side-badge red" title={`${supportMine} réponse${supportMine > 1 ? 's' : ''} à tes billets`}>{fmt(supportMine)}</span>}
        </>
      );
    }
    if (item.to === '/moderation' && queueTotal + (supportStaff ?? 0) > 0) {
      const all = queueTotal + (supportStaff ?? 0);
      return <span className="side-badge red" title={`${queueTotal} élément${queueTotal > 1 ? 's' : ''} à modérer et ${supportStaff ?? 0} billet${(supportStaff ?? 0) > 1 ? 's' : ''} de support en attente`}>{fmt(all)}</span>;
    }
    return null;
  };

  // Menu en groupes : ceux que le membre a ouverts sont mémorisés ; le groupe de la page courante s'ouvre tout seul.
  const [openGroups, setOpenGroups] = useState<string[]>(() => { try { const raw = localStorage.getItem('side-groups-v2'); if (raw === null) return DEFAULT_OPEN_GROUPS; const v = JSON.parse(raw); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : DEFAULT_OPEN_GROUPS; } catch { return []; } });
  const saveGroups = (g: string[]) => { setOpenGroups(g); try { localStorage.setItem('side-groups-v2', JSON.stringify(g)); } catch { /* préférence facultative */ } };
  const toggleGroup = (id: string) => saveGroups(openGroups.includes(id) ? openGroups.filter((x) => x !== id) : [...openGroups, id]);
  useEffect(() => {
    const here = NAV_ITEMS.find((i) => i.match(location.pathname));
    if (here && !openGroups.includes(here.group)) setOpenGroups((g) => (g.includes(here.group) ? g : [...g, here.group]));
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  // Style Groupes avec « tout ouvert » : toutes les sections s'ouvrent.
  useEffect(() => { if (navPrefs.style === 'groups' && navPrefs.openAll) setOpenGroups(NAV_GROUPS.map((g) => g.id)); }, [navPrefs.style, navPrefs.openAll]);
  // Recherche rapide : Ctrl+K (ou ⌘K) depuis n'importe quelle page.
  const [quickOpen, setQuickOpen] = useState(false);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setQuickOpen((v) => !v); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  /** Pastille d'une entrée en chiffre (pour résumer un groupe replié : un « 2 » sur « Communauté » = 2 choses à voir dedans). */
  const countOf = (item: NavItem): number => {
    switch (item.to) {
      case '/friends': return pendingFriendRequests;
      case '/forum': return forumUnread;
      case '/news': return newsUnseen;
      case '/support': return supportMine;
      case '/moderation': return queueTotal + (supportStaff ?? 0);
      case '/dead': return deadMine;
      default: return 0;
    }
  };

  function goSearch(query?: string) {
    const q = query ?? search;
    addSearch(q);
    navigate(`/browse?search=${encodeURIComponent(q)}`);
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    if (!search.trim()) { setQuickOpen(true); return; } // bouton « Rechercher » sans texte : la recherche rapide s'ouvre
    goSearch();
  }

  // Le site n'est pas visible aux non-membres : tout ce qui passe par ce
  // Layout (donc tout sauf /login et /register) exige une session valide.
  if (!accessToken) return <Navigate to="/login" replace />;

  // ---- Thème Prestige : barre latérale (ordinateur) / barre d'onglets (mobile) ----
  if (theme === 'prestige') {
    const visibleNav = NAV_ITEMS.filter((item) => (!item.staffOnly || isStaff) && (!item.adminOnly || isAdmin) && (!item.liveOnly || liveNow || starts('/canadiens-en-direct')(location.pathname)) && !(item.to === '/upload' && user?.profile && !user.profile.perms?.upload)); // sans le droit d'envoi accordé par le profil principal
    const tabs = ['/', '/browse', '/upload', '/forum'].map((to) => NAV_ITEMS.find((i) => i.to === to)!);

    // ---- Style du menu de gauche (Profil > Compte > Menu de gauche) ----
    const style = navPrefs.style;
    const topBar = style === 'top' && wide; // barre du haut sur grand écran ; sur petit écran, le tiroir habituel
    const flat = style === 'classic' || style === 'top'; // liste à plat de gros liens
    const groupish = style === 'groups' || style === 'pinned' || style === 'rail';
    // Liens supplémentaires et catégories : « automatique » = affichés avec les styles à sections, cachés avec la liste à plat.
    const withExtras = navPrefs.extras ?? groupish;
    const withCats = navPrefs.categories ?? groupish;
    const pool = visibleNav.filter((i) => (withExtras || !i.sideOnly) && !navPrefs.hidden.includes(i.to));
    // Le catalogue par type : une entrée par catégorie principale (Films, Séries...), sous « Parcourir ».
    const catItems: NavItem[] = !withCats ? [] : categories.map((c) => ({ to: `/browse?categoryId=${c.id}`, icon: CATEGORY_STYLE[c.slug]?.icon ?? '📁', cls: 'c-search', label: c.name, group: 'catalogue' as const, sideOnly: true, match: (p: string) => starts('/browse')(p) && window.location.search.includes(`categoryId=${c.id}`) })).filter((c) => !navPrefs.hidden.includes(c.to));
    // Pendant une fête seulement : son lien dans le Catalogue, juste sous « Parcourir ».
    const holidayItems: NavItem[] = holidays.map((h) => ({ to: `/fetes/${h.key}`, icon: h.icon, cls: 'c-search', label: h.name, group: 'catalogue' as const, match: starts(`/fetes/${h.key}`) })).filter((i) => !navPrefs.hidden.includes(i.to));
    const navLink = (item: NavItem) => {
      const active = item.match(location.pathname);
      const label = flat ? NAV_CLASSIC_LABELS[item.to] ?? item.label : item.label;
      return (
        <Link key={item.to} to={item.to} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} title={label}>
          {(navPrefs.icons || collapsed) && <span className="side-icon"><Emo e={item.icon} /></span>}
          <span>{label}</span>
          {evNav(item.to)}{badgesFor(item)}
        </Link>
      );
    };
    const groupList = NAV_GROUPS.map((g) => {
      let items = pool.filter((i) => i.group === g.id);
      if (g.id === 'catalogue') items = [...items.slice(0, 1), ...holidayItems, ...catItems, ...items.slice(1)];
      return { g, items: applyOrder(items, navPrefs.order) };
    }).filter((x) => x.items.length > 0);
    const todoOf = (items: NavItem[]) => items.reduce((n, i) => n + countOf(i) + (i.to === '/chat' ? privUnread + pubUnread : 0), 0);
    const hereGroup = groupList.find((x) => x.items.some((i) => i.match(location.pathname)))?.g.id;
    // Un point rouge sur le ☰ quand quelque chose demande l'attention (les chiffres ne sont plus affichés en permanence).
    const accountAlert = !!profile && !['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(profile.role) && !!econ && (econ.hnr > 0 || (profile.ratio != null && profile.ratio < econ.minRatio && Number(profile.downloaded) > econ.graceGb * 1e9));
    // Carte du compte et boutons du compte famille : dans le menu latéral, ou dans la barre du haut.
    const userCard = (
      <>
          <div className="side-user">
            <div
              className="side-user-card"
              style={{ position: 'relative', cursor: 'pointer' }}
              onClick={() => setAccountOpen((v) => !v)}
              title="Mon compte"
              aria-haspopup="menu"
              aria-expanded={accountOpen}
            >
              <span style={{ position: 'relative', display: 'inline-block', width: 38, height: 38, flexShrink: 0 }}>
                <Avatar user={{ username: user?.username, avatarUrl: profile?.avatarUrl }} size={38} />
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute', right: -2, bottom: -2, width: 14, height: 14, borderRadius: '50%',
                    background: (PRESENCE_OPTIONS.find((o) => o.value === profile?.presenceStatus) ?? PRESENCE_OPTIONS[0]).color,
                    border: '2px solid var(--bg-panel, #10162a)',
                  }}
                />
              </span>
              <div className="side-user-txt" style={{ minWidth: 0 }}>
                <div className="side-user-name">{user?.username ? <ProfileName username={user.username} /> : null}</div>
                <div className="side-user-sub">
                  Ratio <strong style={{ color: profile?.ratio != null && profile.ratio < 1 ? 'var(--danger)' : 'var(--success)' }}>{profile?.ratio != null ? profile.ratio.toFixed(2) : '∞'}</strong>
                </div>
                {(profile?.watching || profile?.statusText) && (
                  <div className="side-user-sub">
                    {profile?.watching ? <span title={profile.watching}>🎬 {profile.watching}</span> : <span style={{ fontStyle: 'italic' }}>{profile?.statusText}</span>}
                  </div>
                )}
              </div>
              <StatusSwitcher
                value={profile?.presenceStatus}
                statusText={profile?.statusText}
                open={statusOpen}
                onOpenChange={setStatusOpen}
                onChange={(v, t) => setProfile((p) => (p ? { ...p, presenceStatus: v, statusText: t } : p))}
              />
              <button type="button" className="side-more" onClick={(e) => { e.stopPropagation(); setAccountOpen((v) => !v); }} aria-haspopup="menu" aria-expanded={accountOpen} title="Mes chiffres (ratio, upload, points, seeds…) et mon menu" aria-label="Mes chiffres et mon menu">
                ☰{accountAlert && <i className="side-more-dot" title="Ratio sous le minimum ou hit &amp; run à régulariser" />}
              </button>
            </div>
            <AccountMenu
              userId={user?.id}
              profile={profile}
              open={accountOpen}
              onClose={() => setAccountOpen(false)}
              onStatus={() => { setAccountOpen(false); setStatusOpen(true); }}
              canUpload={!user?.profile || user.profile.perms?.upload !== false}
              mail={hasMail ? { unread: mailUnread } : null}
              econ={econ}
              family={{ manage: !user?.profile || !!user.profile.isMaster, onSwitch: user?.profile ? switchProfile : null }}
              onLogout={() => { logout(); window.location.assign('/login'); }}
            />
          </div>
      </>
    );
    const familyBlock = (
      <>
          {user && (
            <div className="side-family">
              {user?.profile && <button type="button" className="secondary" onClick={switchProfile} title="Changer de profil">↔ Changer de profil</button>}
              {(!user?.profile || user.profile.isMaster) && <Link to="/family" className={`secondary${starts('/family')(location.pathname) ? ' active' : ''}`} title="Compte famille : profils, activité, conversations des enfants">👨‍👩‍👧 Famille</Link>}
            </div>
          )}
      </>
    );

    const topNavEl = (
            <nav ref={topRef} className={`top-menu fit-${topFit} size-${navPrefs.size}${navPrefs.icons ? '' : ' no-icons'} sp-${navPrefs.spacing}`} aria-label="Menu principal">
              <Link to="/" className="top-brand" title="Accueil"><img src="/logo-icon.png" alt="" width={30} height={30} /><span>SEEDUCTION</span></Link>
              {groupList.map(({ g, items }) => {
                const open = topOpen === g.id;
                const todo = todoOf(items);
                return (
                  <div key={g.id} className={`top-grp${open ? ' open' : ''}${g.id === hereGroup ? ' here' : ''}`} style={{ ['--gc' as string]: g.color }} onMouseEnter={() => setTopOpen(g.id)} onMouseLeave={() => setTopOpen((o) => (o === g.id ? null : o))}>
                    <button type="button" className={`top-grp-btn${navPrefs.icons ? ' has-ico' : ''}`} title={g.label} aria-expanded={open} onClick={() => setTopOpen(open ? null : g.id)}>
                      {navPrefs.icons && <span className="top-ico" aria-hidden="true">{GROUP_IC[g.id] ? <Ic n={GROUP_IC[g.id]} /> : <Emo e={g.icon} />}</span>}
                      <span className="top-lbl">{g.label}</span>
                      {todo > 0 && <span className="side-badge red">{todo > 99 ? '99+' : todo}</span>}
                      <span className="top-chev" aria-hidden="true">▾</span>
                    </button>
                    {open && <div className="top-drop side-links">{items.map(navLink)}</div>}
                  </div>
                );
              })}
              <span className="top-spacer" />
              <Link to="/profile?tab=account#menu-gauche" className="top-customize" title="Personnaliser le menu" aria-label="Personnaliser le menu"><Ic n="gear" /></Link>
              {userCard}
            </nav>
    );
    const headerEl = (
          <header className="side-topbar">
            <form className="side-search" onSubmit={submitSearch}>
              <Ic n="search" className="ss-lead" />
              <SearchBox
                placeholder={wide ? 'Rechercher un torrent, un acteur, un producteur, un genre, un membre...' : 'Rechercher…'}
                value={search}
                onChange={setSearch}
                onSubmit={goSearch}
                scopes={['torrents', 'users', 'categories', 'entities']}
                history
                trailing={(
                  <>
                    <button type="button" className="ss-kbd" onClick={() => setQuickOpen(true)} title="Recherche rapide : pages, torrents, membres (Ctrl+K)">Ctrl K</button>
                    <button type="submit" className="ss-go" title="Lancer la recherche"><Ic n="search" size={15} /><span className="ss-go-lbl"> Rechercher</span></button>
                  </>
                )}
              />
            </form>
            <div className={`hb-wrap${navPrefs.headerStats ? ' all-stats' : ''}`}>
            {profile && (navPrefs.headerStats || !wide) && (
              <HeaderStats profile={profile} econ={econ} teamExempt={['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(profile.role)} />
            )}
            <div className="row" style={{ gap: 8 }}>
              <NewYearCountdown />
              <CanadiensPill />
              <ThemeSwitcher />
              <SeedObligations />
              <TelegramHeaderLink />
              <NotificationsBell />
              <MyUploadsIcon />
              <MessagesMenu unread={unreadMessages} active={starts('/messages')(location.pathname)} />
              <FriendsMenu pending={pendingFriendRequests} online={friendsOnline} active={starts('/friends')(location.pathname)} />
            </div>
            </div>
          </header>
    );

    return (
      <div style={navPrefs.width && !topBar && !collapsed ? ({ ['--side-w' as string]: `${navPrefs.width}px` } as React.CSSProperties) : undefined} className={`shell${collapsed && !topBar ? ' collapsed' : ''}${navPrefs.side === 'right' && !topBar ? ' side-right' : ''}${style === 'rail' && !collapsed && !topBar ? ' nav-rail' : ''}${topBar ? ' nav-top' : ''}`}>
        <div key={location.pathname} className="nprog" aria-hidden="true" />
        <a className="skip-link" href="#contenu">Aller au contenu</a>
        {drawer && <div className="shell-overlay" onClick={() => setDrawer(false)} />}
        {!topBar && (
        <aside className={`side-nav${drawer ? ' open' : ''}`}>
          <div className="side-head">
            <Link to="/" className="side-brand" title="Accueil">
              <img src="/logo-icon.png" alt="" width={34} height={34} />
              <span>SEEDUCTION</span>
            </Link>
            <button
              type="button"
              className="secondary side-collapse"
              onClick={toggleCollapsed}
              title={collapsed ? 'Agrandir le menu' : 'Réduire le menu (icônes seules)'}
              aria-label={collapsed ? 'Agrandir le menu' : 'Réduire le menu'}
              aria-expanded={!collapsed}
            >
              {collapsed ? '❯' : '❮'}
            </button>
          </div>

          {userCard}
          {familyBlock}
          <nav className={`side-links size-${navPrefs.size}${navPrefs.icons ? '' : ' no-icons'} sp-${navPrefs.spacing}`}>
            {(() => {
              // Menu réduit (icônes seules), style Classique (et tiroir de la barre du haut) : la liste à plat, dans l'ordre d'origine ou celui choisi.
              if (collapsed || flat) {
                const list = classicSort(pool);
                const at = list.findIndex((i) => i.to === '/browse');
                const withCat = catItems.length ? [...list.slice(0, at + 1), ...catItems, ...list.slice(at + 1)] : list;
                return applyOrder(withCat, navPrefs.order).map(navLink);
              }
              // Sections repliables (style Groupes, et « Tout le menu » du style Épinglés).
              const groupsView = () => groupList.map(({ g, items }) => {
                const open = openGroups.includes(g.id);
                const hasActive = items.some((i) => i.match(location.pathname));
                const todo = open ? 0 : todoOf(items);
                return (
                  <div key={g.id} className={`side-group${open ? ' open' : ''}${hasActive ? ' here' : ''}`} style={{ ['--gc' as string]: g.color }}>
                    <button type="button" className="side-group-head" onClick={() => toggleGroup(g.id)} aria-expanded={open}>
                      {navPrefs.icons && <span className="side-icon"><Emo e={g.icon} /></span>}
                      <span>{g.label}</span>
                      {todo > 0 && <span className="side-badge red" title="À voir dans cette section">{todo > 99 ? '99+' : todo}</span>}
                      <span className="side-chev" aria-hidden="true">›</span>
                    </button>
                    {open && <div className="side-group-items">{items.map(navLink)}</div>}
                  </div>
                );
              });
              // Épinglés : seulement les liens choisis ; le reste sous « Tout le menu ».
              if (style === 'pinned') {
                const byTo = new Map(visibleNav.map((i) => [i.to, i]));
                const pins = (navPrefs.pinned.length ? navPrefs.pinned : NAV_DEFAULT_PINNED).map((to) => byTo.get(to)).filter((i): i is NavItem => !!i && !navPrefs.hidden.includes(i.to));
                return (
                  <>
                    <div className="side-label">⭐ Mes liens</div>
                    {pins.map(navLink)}
                    <button type="button" className="side-all-toggle" onClick={toggleAll} aria-expanded={allOpen}>{allOpen ? '▾ Masquer le reste' : '☰ Tout le menu'}</button>
                    {allOpen && groupsView()}
                  </>
                );
              }
              // Deux niveaux : une colonne d'icônes de sections et les liens de la section choisie.
              if (style === 'rail') {
                const activeId = groupList.some((x) => x.g.id === railGroup) ? railGroup : (hereGroup ?? groupList[0]?.g.id);
                const cur = groupList.find((x) => x.g.id === activeId);
                return (
                  <div className="side-rail2">
                    <div className="rail-col" role="tablist" aria-label="Sections du menu">
                      {groupList.map(({ g, items }) => {
                        const todo = todoOf(items);
                        return (
                          <button key={g.id} type="button" role="tab" aria-selected={g.id === activeId} className={`rail2-btn${g.id === activeId ? ' on' : ''}${g.id === hereGroup ? ' here' : ''}`} style={{ ['--gc' as string]: g.color }} title={g.label} onClick={() => pickRail(g.id)}>
                            <span className="rail-ico"><Emo e={g.icon} size={22} /></span>
                            <small>{g.label}</small>
                            {todo > 0 && <span className="side-badge red">{todo > 99 ? '99+' : todo}</span>}
                          </button>
                        );
                      })}
                    </div>
                    {cur && (
                      <div className="rail-list" style={{ ['--gc' as string]: cur.g.color }}>
                        <div className="rail-title">{cur.g.label}</div>
                        {cur.items.map(navLink)}
                      </div>
                    )}
                  </div>
                );
              }
              return groupsView();
            })()}
            {!collapsed && <Link to="/profile?tab=account#menu-gauche" className="side-customize" title="Style du menu, taille des liens, liens cachés, ordre">⚙ Personnaliser le menu</Link>}
          </nav>
          {version && <Link to="/roadmap" className="side-version" title="Roadmap et journal des modifications">v{version}</Link>}

        </aside>
        )}

        <div className="shell-main">
          <PotBoostBar />
          <TvInviteBar />
          {topBar && (
            <div className={`top-sticky${compact ? ' compact' : ''}`}>
              {topNavEl}
              {headerEl}
            </div>
          )}
          {!topBar && headerEl}

          <QuickSearch open={quickOpen} onClose={() => setQuickOpen(false)} pages={visibleNav.map((i) => ({ to: i.to, icon: i.icon, label: i.label }))} />
          <main className="container" id="contenu" tabIndex={-1}>
            <PageArt path={location.pathname} />
            <EventStrip />
            <Staff2faBanner />
            <Breadcrumbs />
            <HelpButton />
            <div key={location.pathname} className="page-enter">
              <Suspense fallback={<PageLoading />}><Outlet context={{ profile, categories } satisfies LayoutContext} /></Suspense>
            </div>
          </main>
        </div>

        <nav className="tabbar" aria-label="Navigation principale">
          {tabs.map((item) => {
            const active = item.match(location.pathname);
            return (
              <Link key={item.to} to={item.to} className={active ? 'active' : ''}>
                <span><Emo e={item.icon} size={22} /></span>
                <small>{item.to === '/' ? 'Accueil' : item.label}</small>
              </Link>
            );
          })}
          <button type="button" onClick={() => setDrawer(true)} className="tab-more">
            <span>☰{(privUnread + pubUnread + (isStaff ? queueTotal : 0)) > 0 && <i className="tab-dot" />}</span>
            <small>Menu</small>
          </button>
        </nav>

        <EventRoot />
        <InstallPrompt />
        <ChatRail />
        <BackToTop />
        <ChatDock />
        <MiniLivePlayer />
        <MessageRequestDialog />
        <BrowserNotifications />
        <IdleWatcher />
        <NotificationAutoRead />
        <WelcomeTour rules={{ seedHours: econ?.hnrSeedHours ?? 72, ratio: econ?.hnrRatio ?? 1, minRatio: econ?.minRatio ?? 0.5 }} />
      </div>
    );
  }

  return (
    <div>
      <PotBoostBar />
      <TvInviteBar />
      <div className="topbar">
        <Link to="/" className="row" style={{ gap: 8 }}>
          <img src="/logo-icon.png" alt="" width={26} height={26} />
          <span className="topbar-brand">Seeduction Tracker</span>
        </Link>
        {profile && (
          <div className="topbar-stats">
            <div className="topbar-stat ratio">
              <span className="label">Ratio :</span>
              <span className="value">{profile.ratio != null ? profile.ratio.toFixed(2) : '∞'}</span>
            </div>
            <div className="topbar-stat up">
              <span className="label">Upload :</span>
              <span className="value">{formatBytes(profile.uploaded)}</span>
            </div>
            <div className="topbar-stat down">
              <span className="label">Téléchargé :</span>
              <span className="value">{formatBytes(profile.downloaded)}</span>
            </div>
            <Link to="/bonus" className="topbar-stat" title="Boutique bonus et règle du seed">
              <span className="label">Points Seed :</span>
              <span className="value">{formatNumber(Math.round(profile.bonusPoints))}</span>
            </Link>
            <div className="topbar-stat" title="Upload moins téléchargé">
              <span className="label">Différentiel :</span>
              <span className="value">{Number(profile.uploaded) >= Number(profile.downloaded) ? '+' : '−'}{formatBytes(Math.abs(Number(profile.uploaded) - Number(profile.downloaded)))}</span>
            </div>
            {econ && <Link to="/seeds" className="topbar-stat" title="Torrents en seed / hit & run"><span className="label">Seeds / H&amp;R :</span><span className="value">{econ.seeding} / {econ.hnr}</span></Link>}
            <Link to="/referrals" className="topbar-stat" title="Inviter un ami : créer un code d'invitation, voir mes invités">
              <span className="label">Invitations :</span>
              <span className="value">{profile._count.invitees}</span>
            </Link>
          </div>
        )}
        <div className="row">
          <NewYearCountdown />
          <CanadiensPill />
          <ThemeSwitcher />
          <SeedObligations />
          <TelegramHeaderLink />
          <NotificationsBell />
          <MyUploadsIcon />
          <Link to="/messages" className={`top-link${starts('/messages')(location.pathname) ? ' active' : ''}`}>Messages</Link>
          <Link to="/friends" className={`top-link${starts('/friends')(location.pathname) ? ' active' : ''}`}>Amis{pendingFriendRequests > 0 ? ` (${pendingFriendRequests})` : ''}{friendsOnline > 0 && <span className="online-count" title="Amis en ligne"> ● {friendsOnline}</span>}</Link>
          <Link to="/profile" className={`top-link${starts('/profile')(location.pathname) || starts('/users')(location.pathname) ? ' active' : ''}`}><Nick id={user?.id} name={user?.username ?? ''} /></Link>
          {(!user?.profile || user.profile.isMaster) && <Link to="/family" className={`top-link${starts('/family')(location.pathname) ? ' active' : ''}`}>Famille</Link>}
          {user?.profile && <button type="button" className="secondary" onClick={switchProfile}>Changer de profil</button>}
          <button className="secondary" onClick={() => { logout(); window.location.assign('/login'); }}>
            Déconnexion
          </button>
        </div>
      </div>

      <div className="mainnav">
        <div className="nav-links">
          {NAV_ITEMS.filter((item) => !item.sideOnly && (!item.staffOnly || isStaff) && (!item.adminOnly || isAdmin) && (!item.liveOnly || liveNow || starts('/canadiens-en-direct')(location.pathname))).map((item) => {
            const active = item.match(location.pathname);
            return (
              <Link key={item.to} to={item.to} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>
                <span className={`nav-icon ${item.cls}`}><Emo e={item.icon} /></span>{item.label}{evNav(item.to)}{badgesFor(item)}
              </Link>
            );
          })}
          {holidays.map((h) => (
            <Link key={h.key} to={`/fetes/${h.key}`} className={starts(`/fetes/${h.key}`)(location.pathname) ? 'active' : ''}>
              <span className="nav-icon c-search"><Emo e={h.icon} /></span>{h.name}
            </Link>
          ))}
        </div>

        <form className="search-row" onSubmit={submitSearch}>
          <SearchBox
            placeholder={wide ? 'Rechercher un torrent, un acteur, un producteur, un genre, un membre...' : 'Rechercher…'}
            value={search}
            onChange={setSearch}
            onSubmit={goSearch}
            scopes={['torrents', 'users', 'categories', 'entities']}
            history
          />
          <button type="submit">Rechercher</button>
        </form>

        {categories.length > 0 && (
          <div className="category-chips">
            {categories.map((c) => {
              const style = CATEGORY_STYLE[c.slug];
              const activeCategory = location.pathname === '/browse' ? new URLSearchParams(location.search).get('categoryId') : null;
              const isActive = !!activeCategory && (activeCategory === c.id || !!c.children?.some((sub) => sub.id === activeCategory));
              return (
                <Link key={c.id} to={`/browse?categoryId=${c.id}`} title={c.name} className={[c.imageUrl ? 'has-image' : '', isActive ? 'active' : ''].filter(Boolean).join(' ') || undefined}>
                  {c.imageUrl ? (
                    <img src={c.imageUrl} alt={c.name} className="category-img" />
                  ) : (
                    <>
                      {style ? <span><Emo e={style.icon} size={16} /></span> : <span className="dot" style={{ background: 'var(--gold)' }} />}
                      {c.name}
                    </>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="container">
        <EventStrip />
        <Staff2faBanner />
        <Breadcrumbs />
        <HelpButton />
        <Suspense fallback={<PageLoading />}><Outlet context={{ profile, categories } satisfies LayoutContext} /></Suspense>
      </div>

      <EventRoot />
      <InstallPrompt />
      <ChatRail />
      <BackToTop />
      <ChatDock />
        <MiniLivePlayer />
      <BrowserNotifications />
      <IdleWatcher />
      <NotificationAutoRead />
    </div>
  );
}

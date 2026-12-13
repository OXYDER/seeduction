/**
 * Statistiques d'utilisation (Admin > Tendances) : des compteurs, gardés ici puis envoyés par paquet, sans écran de chargement.
 * Rien de ce qui est envoyé n'est rattaché au membre par le serveur ; les messages privés et le chat ne sont jamais comptés.
 */
import { matchPath } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { getAmbiance, getMode } from './theme';

export type UsageKind = 'page' | 'device' | 'pref' | 'torrent-search' | 'torrent-miss' | 'help-search' | 'help-miss' | 'helpful' | 'unhelpful';

const FLUSH_MS = 60_000;
const waiting = new Map<string, { kind: UsageKind; key: string; count: number }>();
let timer: number | null = null;

export function flushUsage() {
  if (timer !== null) { window.clearTimeout(timer); timer = null; }
  const token = useAuthStore.getState().accessToken;
  if (!token || waiting.size === 0) return;
  const events = [...waiting.values()].slice(0, 40);
  for (const e of events) waiting.delete(`${e.kind}|${e.key}`);
  void fetch('/api/usage', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ events }) }).catch(() => undefined);
}

export function track(kind: UsageKind, key: string) {
  const clean = key.trim().slice(0, 160);
  if (!clean) return;
  const id = `${kind}|${clean}`;
  const known = waiting.get(id);
  if (known) known.count++;
  else waiting.set(id, { kind, key: clean, count: 1 });
  if (timer === null) timer = window.setTimeout(flushUsage, FLUSH_MS);
}

// Onglet fermé ou mis de côté : ce qui attend part tout de suite.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushUsage(); });

/** Les pages comptées, par leur forme (jamais l'identifiant du torrent ou du membre). La première qui correspond gagne. */
export const PAGES: [string, string][] = [
  ['/', 'Accueil'], ['/browse', 'Torrents'], ['/decouvrir', 'Découvrir'], ['/fetes/:key', 'Sélection de fête'], ['/torrents/:id', 'Fiche d\'un torrent'],
  ['/upload', 'Envoyer un torrent'], ['/mes-envois', 'Mes envois'], ['/requests', 'Demandes'], ['/favorites', 'Favoris'], ['/collections', 'Collections'],
  ['/collections/:id', 'Une collection'], ['/alerts', 'Alertes'], ['/series', 'Séries suivies'], ['/episodes-suivants', 'Épisodes suivants'],
  ['/dead', 'Torrents à réanimer'], ['/activity', 'Mon activité'], ['/seeds', 'Mes seeds'], ['/historique', 'Historique'], ['/hit-and-run', 'Hit & run'],
  ['/recap', 'Récapitulatif'], ['/stats', 'Statistiques'], ['/leaderboard', 'Classements'], ['/achievements', 'Badges'], ['/hall-of-fame', 'Temple de la renommée'],
  ['/bonus', 'Boutique bonus'], ['/pot', 'Pot commun'], ['/freeleech', 'Freeleech'], ['/soutenir', 'Soutenir'], ['/referrals', 'Parrainage'], ['/fondateurs', 'Fondateurs'],
  ['/friends', 'Amis'], ['/fil', 'Fil'], ['/messages', 'Messages'], ['/chat', 'Messenger'], ['/members', 'Membres'], ['/users/:id', 'Profil d\'un membre'],
  ['/teams', 'Teams'], ['/teams/:id', 'Une team'], ['/team/:slug', 'Page de team'], ['/forum', 'Forum'], ['/forum/f/:id', 'Section du forum'],
  ['/forum/latest', 'Derniers messages du forum'], ['/forum/search', 'Recherche du forum'], ['/forum/topics/:id', 'Sujet du forum'],
  ['/news', 'Nouvelles'], ['/news/:id', 'Une nouvelle'], ['/suggestions', 'Suggestions'], ['/suggestions/:id', 'Une suggestion'], ['/telegram', 'Telegram'],
  ['/support', 'Support'], ['/support/new', 'Nouveau billet'], ['/support/:id', 'Un billet'], ['/wiki', 'Aide'], ['/wiki/:slug', 'Article d\'aide'],
  ['/integrations', 'API et flux RSS'], ['/profile', 'Mon profil'], ['/family', 'Compte famille'], ['/appareils', 'Mes appareils'], ['/notifications', 'Notifications'],
  ['/application', 'Installer l\'application'], ['/player', 'Lecteur'], ['/tv', 'Page télé'], ['/canadiens-en-direct', 'Canadiens en direct'],
  ['/jeux', 'Jeux'], ['/jeux/mise-o-jeu', 'Mise-O-jeu'], ['/jeux/machines', 'Machines à sous'], ['/jeux/plus-haut-plus-bas', 'Plus haut, plus bas'],
  ['/jeux/roue', 'Roue de la fortune'], ['/jeux/tournoi', 'Tournoi'], ['/jeux/quiz', 'Quiz'], ['/jeux/pronostics', 'Pronostics LNH'], ['/jeux/blackjack', 'Blackjack'],
  ['/jeux/des', 'Dés'], ['/jeux/cartes', 'Cartes'], ['/jeux/defis', 'Défis'], ['/jeux/classements', 'Classements des jeux'], ['/jeux/duels', 'Duels'],
];

export function trackPage(pathname: string) {
  const hit = PAGES.find(([path]) => matchPath({ path, end: true }, pathname));
  if (hit) track('page', hit[0]);
}

/** Une fois par jour et par navigateur : le genre d'appareil et les réglages d'affichage choisis. */
export function trackSettings() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem('sd-usage-day') === today) return;
    localStorage.setItem('sd-usage-day', today);
    const touch = window.matchMedia('(pointer: coarse)').matches;
    track('device', !touch ? 'ordinateur' : Math.min(window.innerWidth, window.innerHeight) < 600 ? 'téléphone' : 'tablette');
    track('pref', `mode:${getMode()}`);
    track('pref', `ambiance:${getAmbiance()}`);
    const rail = JSON.parse(localStorage.getItem('chat-rail-prefs') ?? '{}') as { pos?: string; size?: string };
    track('pref', `bulles:${rail.pos ?? 'left'}-${rail.size ?? 'md'}`);
  } catch { /* stockage indisponible : on ne compte pas */ }
}

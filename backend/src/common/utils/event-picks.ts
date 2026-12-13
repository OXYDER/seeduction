/**
 * Rangées « selon la fête » (site et Seeduction TV) : quelles fêtes sont en cours et quels titres du catalogue leur conviennent. Logique pure, sans base, testée.
 * Les sept fêtes qui ont un décor suivent les dates de l'administration (Événements) ; les autres ont leurs dates ici.
 */
import { EventConfig, activeEvent, easterDate, localDate, windowFor, type EventId } from './event-themes';
import { parseEpisode } from './vod';

export interface PickDef {
  key: string;
  /** Titre de la rangée. */
  title: string;
  /** Nom court (menu, boutons), son icône et le lien « Voir plus » de la rangée. */
  name: string;
  icon: string;
  more: string;
  /** Mots-clés TMDB (en anglais, tels que TMDB les nomme). */
  keywords?: string[];
  /** Mots cherchés dans le titre et le résumé. */
  text?: RegExp;
  /** Ces genres suffisent à eux seuls. */
  genresEnough?: string[];
  /** Le titre doit porter au moins un de ces genres. */
  needs?: string[];
  /** Jamais un titre portant un de ces genres. */
  never?: string[];
  /** Origine : « CA » (cinéma canadien) ou « QC » (productions du Québec, liste fournie par le site). */
  origin?: 'CA' | 'QC';
}

const HORROR = ['horreur', 'horror'];

export const PICKS: Record<string, PickDef> = {
  noel: { key: 'noel', name: 'Noël', icon: '🎄', more: 'Voir plus de Noël', title: '🎄 Films et séries de Noël', keywords: ['christmas', 'santa claus', 'christmas eve'], text: /(\bnoël\b|christmas|\bxmas\b|santa claus|père noël|réveillon de noël)/i, never: HORROR },
  nouvelan: { key: 'nouvelan', name: 'Temps des fêtes', icon: '🥂', more: 'Voir plus pour les fêtes', title: '🥂 Pour le temps des fêtes', keywords: ['new year\'s eve', 'new year'], text: /(nouvel an|jour de l'an|new year|saint-sylvestre)/i, never: HORROR },
  valentin: { key: 'valentin', name: 'Saint-Valentin', icon: '💝', more: 'Voir plus pour la Saint-Valentin', title: '💝 Pour la Saint-Valentin', keywords: ['valentine\'s day', 'romantic comedy', 'falling in love'], text: /(saint-valentin|valentine's day)/i, needs: ['romance'], never: HORROR },
  paques: { key: 'paques', name: 'Pâques', icon: '🐰', more: 'Voir plus de Pâques', title: '🐰 Pour Pâques', keywords: ['easter', 'easter bunny', 'jesus christ'], text: /(\bpâques\b|\beaster\b)/i, never: HORROR },
  halloween: { key: 'halloween', name: 'Halloween', icon: '🎃', more: 'Voir plus d’Halloween', title: '🎃 Frissons d\'Halloween', keywords: ['halloween', 'haunted house', 'witch'], text: /halloween/i, genresEnough: HORROR },
  saintjean: { key: 'saintjean', name: 'Saint-Jean', icon: '⚜️', more: 'Voir plus de cinéma d’ici', title: '⚜️ Cinéma d\'ici', origin: 'QC' },
  canada: { key: 'canada', name: 'Fête du Canada', icon: '🍁', more: 'Voir plus de cinéma canadien', title: '🍁 Cinéma canadien', origin: 'CA' },
  meres: { key: 'meres', name: 'Fête des Mères', icon: '💐', more: 'Voir plus pour la fête des Mères', title: '💐 Pour la fête des Mères', keywords: ['mother daughter relationship', 'mother son relationship', 'motherhood'], needs: ['familial', 'family', 'comedie', 'comedy', 'drame', 'drama'], never: [...HORROR, 'thriller'] },
  peres: { key: 'peres', name: 'Fête des Pères', icon: '👔', more: 'Voir plus pour la fête des Pères', title: '👔 Pour la fête des Pères', keywords: ['father son relationship', 'father daughter relationship', 'fatherhood'], needs: ['familial', 'family', 'comedie', 'comedy', 'drame', 'drama', 'aventure', 'adventure', 'action'], never: [...HORROR, 'thriller'] },
  relache: { key: 'relache', name: 'Relâche', icon: '🧒', more: 'Voir plus pour la relâche', title: '🧒 Semaine de relâche', genresEnough: ['familial', 'family'], never: HORROR },
  ete: { key: 'ete', name: 'Vacances d’été', icon: '☀️', more: 'Voir plus pour les vacances', title: '☀️ Vacances d\'été', keywords: ['summer vacation', 'summer camp', 'road trip'], text: /(vacances d'été|summer vacation|colonie de vacances|camp de vacances)/i, never: HORROR },
  actiondegrace: { key: 'actiondegrace', name: 'Action de grâce', icon: '🍂', more: 'Voir plus pour l’Action de grâce', title: '🍂 Action de grâce en famille', keywords: ['thanksgiving', 'family reunion'], text: /(action de grâce|thanksgiving)/i, never: HORROR },
  verite: { key: 'verite', name: 'Voix autochtones', icon: '🪶', more: 'Voir plus de voix autochtones', title: 'Voix autochtones', keywords: ['indigenous peoples', 'first nations', 'native american', 'inuit'], text: /(autochtone|premières nations|\binuits?\b|pensionnat autochtone)/i, never: [...HORROR, 'western', 'comedie', 'comedy'] },
  souvenir: { key: 'souvenir', name: 'Jour du Souvenir', icon: '🌺', more: 'Voir plus pour le Souvenir', title: 'Jour du Souvenir', keywords: ['world war i', 'world war ii', 'remembrance day'], needs: ['guerre', 'war', 'histoire', 'history', 'documentaire', 'documentary'], never: [...HORROR, 'comedie', 'comedy', 'animation'] },
};

/** Les fêtes à décor, dans leur ordre de priorité. */
const WITH_DECOR: EventId[] = ['valentin', 'paques', 'saintjean', 'canada', 'halloween', 'noel', 'nouvelan'];

/** Le jour du n-ième dimanche (ou lundi...) d'un mois. */
function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

const mmdd = (m: number, d: number) => m * 100 + d;

/** Périodes des fêtes sans décor : { de, à } en mois × 100 + jour. */
function ownWindows(year: number): { key: string; from: number; to: number }[] {
  const mothers = nthWeekday(year, 5, 0, 2), fathers = nthWeekday(year, 6, 0, 3), thanks = nthWeekday(year, 10, 1, 2);
  return [
    { key: 'relache', from: mmdd(2, 24), to: mmdd(3, 10) },
    { key: 'meres', from: mmdd(5, mothers - 6), to: mmdd(5, mothers) },
    { key: 'peres', from: mmdd(6, fathers - 6), to: mmdd(6, fathers) },
    { key: 'ete', from: mmdd(7, 8), to: mmdd(8, 10) },
    { key: 'verite', from: mmdd(9, 24), to: mmdd(9, 30) },
    { key: 'actiondegrace', from: mmdd(10, thanks - 6), to: mmdd(10, thanks) },
    { key: 'souvenir', from: mmdd(11, 5), to: mmdd(11, 11) },
  ];
}

/** Les rangées à montrer à cet instant (deux au plus) : la fête activée à la main, celles du calendrier à décor, puis les autres. */
export function activePicks(now: Date, cfg: EventConfig): PickDef[] {
  const today = localDate(now, cfg.timezone);
  const out: string[] = [];
  const forced = cfg.force.id && activeEvent(now, cfg)?.source === 'forced' ? cfg.force.id : null;
  if (forced) out.push(forced);
  const n = Math.round(Date.UTC(today.y, today.m - 1, today.d) / 86_400_000);
  for (const id of WITH_DECOR) {
    const s = cfg.events[id];
    if (!s.enabled) continue;
    if ([today.y - 1, today.y].some((y) => { const w = windowFor(id, y, s); return n >= w.start && n <= w.end; })) out.push(id);
  }
  const day = mmdd(today.m, today.d);
  for (const w of ownWindows(today.y)) if (day >= w.from && day <= w.to) out.push(w.key);
  return [...new Set(out)].slice(0, 2).map((k) => PICKS[k]).filter(Boolean);
}

/** Pour les essais et l'affichage : le dimanche de Pâques reste celui du calendrier des décors. */
export { easterDate };

export interface PickCandidate {
  id: string; genres: string[] | null; metaSource: string | null; metaExternalId: string | null;
  kind: string | null; title: string | null; originalTitle: string | null; overview: string | null; countries: string[] | null;
}

const plain = (g: string) => g.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const hasAny = (genres: string[], wanted: string[] | undefined) => !!wanted && genres.some((g) => wanted.some((w) => g.includes(w)));

/** Ce titre convient-il à la fête ? `tagged` : « movie:123 » ou « tv:45 » marqués d'un des mots-clés ; `quebec` : les productions d'ici. */
export function matchesPick(def: PickDef, c: PickCandidate, tagged: ReadonlySet<string>, quebec: ReadonlySet<string>): boolean {
  const genres = (c.genres ?? []).map(plain);
  if (hasAny(genres, def.never)) return false;
  if (def.origin === 'QC') return quebec.has(c.id);
  if (def.origin === 'CA') return (c.countries ?? []).includes('CA');
  const byKeyword = c.metaSource === 'tmdb' && !!c.metaExternalId && tagged.has(`${c.kind === 'tv' ? 'tv' : 'movie'}:${c.metaExternalId}`);
  const byText = !!def.text && def.text.test([c.title, c.originalTitle, c.overview].filter(Boolean).join(' \n '));
  if (!byKeyword && !byText && !hasAny(genres, def.genresEnough)) return false;
  return !def.needs || hasAny(genres, def.needs);
}

/** Un torrent d'une série : `ref` = « tmdb:123 », la fiche commune à tous ses épisodes. */
export interface EpisodeTorrent { id: string; ref: string; name: string; season: string | null; episode: string | null; seeders: number }

/** Saison puis épisode ; une intégrale ou une saison complète passe devant ses épisodes. */
function place(t: EpisodeTorrent): [number, number] {
  const read = parseEpisode(t.name);
  const number = (v: string | null) => (v && /^\d+$/.test(v.trim()) ? Number(v) : null);
  const season = number(t.season) ?? read?.season ?? (/\bS(\d{1,3})\b/i.exec(t.name) ? Number(/\bS(\d{1,3})\b/i.exec(t.name)![1]) : null);
  return [season ?? 0, number(t.episode) ?? read?.episode ?? 0];
}

/**
 * La liste complète d'une fête : les titres dans l'ordre de la sélection, et pour chaque série TOUS ses torrents, épisode après épisode
 * (un titre sans fiche, ou un film, reste seul).
 */
export function withEpisodes(picked: { id: string; ref: string | null }[], episodes: EpisodeTorrent[]): string[] {
  const bySeries = new Map<string, EpisodeTorrent[]>();
  for (const e of episodes) bySeries.set(e.ref, [...(bySeries.get(e.ref) ?? []), e]);
  return picked.flatMap((p) => {
    const own = p.ref ? bySeries.get(p.ref) : undefined;
    if (!own) return [p.id];
    return [...own].sort((a, b) => { const [sa, ea] = place(a), [sb, eb] = place(b); return sa - sb || ea - eb || b.seeders - a.seeders || a.name.localeCompare(b.name); }).map((e) => e.id);
  });
}

/** Un ordre qui change chaque jour (mais reste le même toute la journée) : la rangée ne montre pas toujours les mêmes affiches en premier. */
export function dailyOrder<T extends { id: string }>(items: T[], day: number): T[] {
  const hash = (s: string) => { let h = 2166136261 ^ day; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  return [...items].sort((a, b) => hash(a.id) - hash(b.id));
}

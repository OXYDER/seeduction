/**
 * Fiches des événements sportifs (TheSportsDB) : lecture du nom d'une release (ligue, date, équipes, numéro ou nom de l'événement), requêtes à essayer, choix prudent
 * de l'événement et mise en forme de la fiche. Aucune dépendance au site ni au réseau, sauf le petit client à la fin, qui espace ses appels : la clé publique
 * gratuite est limitée (environ 30 requêtes par minute) et bloque ceux qui vont plus vite.
 */

export interface SportsEvent {
  idEvent: string;
  strEvent: string;
  strLeague?: string | null;
  strSport?: string | null;
  dateEvent?: string | null;
  strSeason?: string | null;
  strDescriptionEN?: string | null;
  strHomeTeam?: string | null;
  strAwayTeam?: string | null;
  strVenue?: string | null;
  strCity?: string | null;
  strCountry?: string | null;
  strPoster?: string | null;
  strThumb?: string | null;
  strFanart?: string | null;
}

export type Session = 'race' | 'qualifying' | 'sprint' | 'sprint-qualifying' | 'practice';

export interface ParsedSport {
  /** Nom de la ligue chez TheSportsDB (« NHL », « UFC », « Formula 1 »...), ou null si le nom ne l'annonce pas. */
  league: string | null;
  date: string | null;
  year: number | null;
  teams: [string, string] | null;
  /** Le nom de l'événement, sans date, qualité, langue ni séance. */
  title: string;
  session: Session | null;
}

const LEAGUES: [RegExp, string][] = [
  [/\bNHL\b/i, 'NHL'], [/\bNBA\b/i, 'NBA'], [/\bNFL\b/i, 'NFL'], [/\bMLB\b/i, 'MLB'], [/\bMLS\b/i, 'American Major League Soccer'],
  [/\bUFC\b/i, 'UFC'], [/\bWWE\b/i, 'WWE'], [/\bAEW\b/i, 'All Elite Wrestling'], [/\b(F1|Formula ?1|Formule ?1)\b/i, 'Formula 1'], [/\bMotoGP\b/i, 'MotoGP'],
  [/\b(EPL|Premier League)\b/i, 'English Premier League'], [/\bLigue 1\b/i, 'French Ligue 1'], [/\b(UEFA )?Champions League\b/i, 'UEFA Champions League'],
];

const NHL_TEAMS: [string, string][] = [
  ['ANA', 'Anaheim Ducks'], ['BOS', 'Boston Bruins'], ['BUF', 'Buffalo Sabres'], ['CGY', 'Calgary Flames'], ['CAR', 'Carolina Hurricanes'], ['CHI', 'Chicago Blackhawks'],
  ['COL', 'Colorado Avalanche'], ['CBJ', 'Columbus Blue Jackets'], ['DAL', 'Dallas Stars'], ['DET', 'Detroit Red Wings'], ['EDM', 'Edmonton Oilers'], ['FLA', 'Florida Panthers'],
  ['LAK', 'Los Angeles Kings'], ['MIN', 'Minnesota Wild'], ['MTL', 'Montreal Canadiens'], ['NSH', 'Nashville Predators'], ['NJD', 'New Jersey Devils'], ['NYI', 'New York Islanders'],
  ['NYR', 'New York Rangers'], ['OTT', 'Ottawa Senators'], ['PHI', 'Philadelphia Flyers'], ['PIT', 'Pittsburgh Penguins'], ['SJS', 'San Jose Sharks'], ['SEA', 'Seattle Kraken'],
  ['STL', 'St. Louis Blues'], ['TBL', 'Tampa Bay Lightning'], ['TOR', 'Toronto Maple Leafs'], ['UTA', 'Utah Mammoth'], ['VAN', 'Vancouver Canucks'], ['VGK', 'Vegas Golden Knights'],
  ['WSH', 'Washington Capitals'], ['WPG', 'Winnipeg Jets'],
];

/** Fin du titre : ce qui décrit le fichier (qualité, source, langue, diffuseur) et non l'événement. */
const TAG = /\b(2160p|1080[pi]|720p|576p|480p|4K|UHD|WEB|WEBRip|WEB ?DL|HDTV|PDTV|BluRay|x26[45]|[Hh] ?26[45]|HEVC|AVC|AAC\d?|DDP?\d?|MULTi|FRENCH|TRUEFRENCH|VFF|VFQ|VF|VOSTFR|ENGLISH|ENG|FR|EN|QC|\d{2}fps|RDS|TVAS|TSN|SN|ESPN\+?|Sky|Fubo)\b/i;

export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const isoDate = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** « MTL », « Canadiens », « Montreal Canadiens », « Canadiens de Montréal » : le nom complet de l'équipe de la LNH, sinon le texte tel quel. */
function nhlTeam(text: string): string {
  const t = ` ${norm(text)} `;
  for (const [abbr, full] of NHL_TEAMS) {
    const nickname = norm(full.replace(/^(New Jersey|New York|Los Angeles|San Jose|St\. Louis|Tampa Bay|\S+) /, ''));
    if (t.trim() === abbr.toLowerCase() || t.includes(` ${nickname} `)) return full;
  }
  return text.trim();
}

export function parseSportName(name: string): ParsedSport {
  let s = ` ${name.replace(/\.(mkv|mp4|ts|avi|torrent)$/i, '').replace(/[._]+/g, ' ').replace(/[\[\](){}]/g, ' ').replace(/\s+/g, ' ')} `;
  const league = LEAGUES.find(([re]) => re.test(s))?.[1] ?? null;

  let date: string | null = null;
  const ymd = s.match(/\b(20\d{2})[ -](\d{1,2})[ -](\d{1,2})\b/);
  const dmy = ymd ? null : s.match(/\b(\d{1,2})[ -](\d{1,2})[ -](20\d{2})\b/);
  if (ymd) date = isoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  if (dmy) {
    const [a, b] = [Number(dmy[1]), Number(dmy[2])];
    date = b > 12 ? isoDate(Number(dmy[3]), a, b) : isoDate(Number(dmy[3]), b, a); // jour.mois.année, sauf si ce n'est possible que dans l'autre sens
  }
  if (date) s = s.replace((ymd ?? dmy)![0], ' ');
  const yearMatch = s.match(/\b(20\d{2})\b/);
  const year = date ? Number(date.slice(0, 4)) : yearMatch ? Number(yearMatch[1]) : null;
  s = s.replace(/\b20\d{2}( ?- ?(20)?\d{2})?\b/g, ' ');

  const tag = s.match(TAG);
  if (tag && tag.index !== undefined && s.slice(0, tag.index).trim()) s = s.slice(0, tag.index);

  let session: Session | null = null;
  if (league === 'Formula 1' || league === 'MotoGP') {
    session = /\bsprint (qualifying|qualification|shootout)\b/i.test(s) ? 'sprint-qualifying'
      : /\bsprint\b/i.test(s) ? 'sprint'
        : /\b(qualifying|qualifications?|quali)\b/i.test(s) ? 'qualifying'
          : /\b(practice|essais|FP ?[123])\b/i.test(s) ? 'practice' : 'race';
    s = s.replace(/\b(sprint (qualifying|qualification|shootout)|sprint|qualifying|qualifications?|quali|(free )?practice( \d| one| two| three)?|essais( libres)?( \d)?|FP ?[123]|race|course)\b/gi, ' ').replace(/\bGP\b/g, 'Grand Prix');
  }
  s = s.replace(/\b(PPV|Main ?Card|Main ?Event|(Early )?Prelims|Preliminary|Full (Event|Match|Game|Show)|Replay|Regular Season|RS|Playoffs|Preseason|Round ?\d{1,2}|R\d{2}|Season|Match|Game ?\d)\b/gi, ' ').replace(/\s-\s/g, ' ').replace(/\s+/g, ' ').trim();

  // Les galas de lutte sont nommés sans la fédération chez TheSportsDB (« Royal Rumble », pas « WWE Royal Rumble »).
  if (league === 'WWE' || league === 'All Elite Wrestling') s = s.replace(/\b(WWE|AEW)\b/gi, ' ').replace(/\s+/g, ' ').trim();

  let teams: [string, string] | null = null;
  const fighting = league === 'UFC' || league === 'WWE' || league === 'All Elite Wrestling';
  if (!fighting) {
    const withoutLeague = LEAGUES.reduce((t, [re, l]) => (l === league ? t.replace(re, ' ') : t), s).replace(/\s+/g, ' ').trim();
    const parts = withoutLeague.split(/\s+(?:vs?|@|contre)\s+/i);
    if (parts.length === 2 && parts[0] && parts[1]) teams = league === 'NHL' ? [nhlTeam(parts[0]), nhlTeam(parts[1])] : [parts[0].trim(), parts[1].trim()];
  }
  return { league, date, year, teams, title: s, session };
}

export interface SportsQuery { e: string; d?: string; s?: string }

const WINTER = new Set(['NHL', 'NBA', 'English Premier League', 'French Ligue 1', 'UEFA Champions League']);
const SESSION_WORDS: Record<Session, string> = { race: '', qualifying: ' Qualifying', sprint: ' Sprint', 'sprint-qualifying': ' Sprint Qualifying', practice: ' Practice' };

/** Les requêtes `searchevents` à essayer, la plus précise d'abord. La clé gratuite ne rend qu'un résultat par requête : la date ou la saison est essentielle. */
export function sportsQueries(p: ParsedSport): SportsQuery[] {
  const q = (e: string, extra: Omit<SportsQuery, 'e'> = {}) => ({ e: e.trim().replace(/\s+/g, '_'), ...extra });
  if (p.teams) {
    const [a, b] = p.teams;
    // Un match du soir en Amérique est souvent daté du lendemain (heure universelle).
    if (p.date) return [p.date, shiftDate(p.date, 1)].flatMap((d) => [q(`${a} vs ${b}`, { d }), q(`${b} vs ${a}`, { d })]);
    const seasons = !p.year ? [undefined] : p.league && WINTER.has(p.league) ? [`${p.year}-${p.year + 1}`, `${p.year - 1}-${p.year}`] : [String(p.year)];
    return seasons.flatMap((s) => [q(`${a} vs ${b}`, s ? { s } : {}), q(`${b} vs ${a}`, s ? { s } : {})]);
  }
  let title = p.title;
  if (p.league === 'Formula 1' || p.league === 'MotoGP') title = title.replace(/\b(F1|Formula ?1|Formule ?1|MotoGP)\b/gi, ' ').trim() + SESSION_WORDS[p.session ?? 'race'];
  if (!title.trim()) return [];
  const season = p.year ? { s: String(p.year) } : {};
  const out = [q(title, p.date ? { d: p.date } : season)];
  if (p.date) out.push(q(title, season));
  // Formule 1 et MotoGP : sans la séance, la recherche rend au moins une séance du week-end, d'où l'on déduit la date (voir weekendQueries).
  if (!p.date && p.session) out.push(q(title.slice(0, title.length - SESSION_WORDS[p.session].length), season));
  // « UFC 300 Pereira vs Hill » : le numéro seul suffit et tolère des noms de combattants écrits autrement.
  const numbered = title.match(/^(UFC(?: Fight Night)? \d{1,3})\b/i);
  if (numbered && numbered[1] !== title.trim()) out.push(q(numbered[1]));
  return out;
}

const sessionOf = (eventName: string): Session => {
  const name = ` ${norm(eventName)} `;
  return / sprint (qualifying|shootout) /.test(name) ? 'sprint-qualifying' : / sprint /.test(name) ? 'sprint' : / qualifying /.test(name) ? 'qualifying' : / practice /.test(name) ? 'practice' : 'race';
};
/** Jour de chaque séance dans un week-end de course : vendredi 0, samedi 1, dimanche 2. */
const WEEKEND_DAY: Record<Session, number> = { practice: 0, 'sprint-qualifying': 0, sprint: 1, qualifying: 1, race: 2 };

/**
 * La recherche par saison ne rend qu'une séance du week-end (souvent les qualifications) : de sa date, on déduit celle de la séance voulue et on la redemande.
 */
export function weekendQueries(p: ParsedSport, events: SportsEvent[]): SportsQuery[] {
  if (p.date || !p.session) return [];
  const title = p.title.replace(/\b(F1|Formula ?1|Formule ?1|MotoGP)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const words = norm(title).split(' ').filter(Boolean);
  const sibling = events.find((e) => e.dateEvent && sameLeague(p, e) && words.length > 0 && words.every((w) => ` ${norm(e.strEvent)} `.includes(` ${w} `)));
  if (!sibling) return [];
  const offset = WEEKEND_DAY[p.session] - WEEKEND_DAY[sessionOf(sibling.strEvent)];
  return [{ e: `${title}${SESSION_WORDS[p.session]}`.replace(/\s+/g, '_'), d: shiftDate(sibling.dateEvent!, offset) }];
}

const sameLeague = (p: ParsedSport, e: SportsEvent) => !p.league || norm(e.strLeague ?? '') === norm(p.league);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

function hasTeam(e: SportsEvent, team: string): boolean {
  const words = norm(team).split(' ').filter((w) => w.length > 2);
  const sides = [e.strHomeTeam, e.strAwayTeam].map((t) => norm(t ?? ''));
  return words.length > 0 && sides.some((side) => words.every((w) => side.split(' ').includes(w)));
}

/**
 * L'événement qui correspond à coup sûr à la release, ou null. La fiche est posée toute seule : il faut la bonne ligue, et soit la date (à un jour près), soit,
 * hors match entre équipes, tous les mots du titre (dont le numéro) et la bonne année. Deux équipes sans date se rencontrent plusieurs fois : jamais posé seul.
 */
export function pickSportsEvent(p: ParsedSport, events: SportsEvent[]): SportsEvent | null {
  const ok = events.filter((e) => {
    if (!e?.idEvent || !e.strEvent || !sameLeague(p, e)) return false;
    if (p.date) { if (!e.dateEvent || daysApart(p.date, e.dateEvent) > 1) return false; }
    else if (p.year && !(e.dateEvent?.startsWith(String(p.year)) || (e.strSeason ?? '').includes(String(p.year)))) return false;
    if (p.teams) return !!p.date && p.teams.every((t) => hasTeam(e, t));
    const name = ` ${norm(e.strEvent)} `;
    if (p.session && sessionOf(e.strEvent) !== p.session) return false;
    const ignored = new Set(['the', 'vs', 'v', 'f1', 'formula', 'formule', 'formula1', 'formule1', '1', 'motogp', norm(p.league ?? '')]);
    const words = norm(p.title).split(' ').filter((w) => w && !ignored.has(w));
    if (words.length === 0) return false;
    const numbered = /^UFC( Fight Night)? \d{1,3}\b/i.test(p.title);
    if (numbered) { const n = p.title.match(/\d{1,3}/)![0]; return name.includes(` ${n} `) && (/fight night/i.test(p.title) === name.includes(' fight night ')); }
    return (!!p.date || !!p.year) && words.every((w) => name.includes(` ${w} `));
  });
  if (p.date) ok.sort((a, b) => daysApart(p.date!, a.dateEvent!) - daysApart(p.date!, b.dateEvent!));
  return ok[0] ?? null;
}

const SPORT_FR: Record<string, string> = { 'Ice Hockey': 'Hockey', Soccer: 'Soccer', Basketball: 'Basketball', 'American Football': 'Football américain', Baseball: 'Baseball', Motorsport: 'Sport automobile', Fighting: 'Sport de combat', Wrestling: 'Lutte', Tennis: 'Tennis' };
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const frenchDate = (d: string) => { const [y, m, day] = d.split('-').map(Number); return `${day === 1 ? '1er' : day} ${MONTHS[m - 1]} ${y}`; };

export const eventThumb = (e: SportsEvent): string | null => e.strPoster || e.strThumb || null;

export function sportsSubtitle(e: SportsEvent): string {
  return [e.dateEvent ?? '', e.strLeague ?? '', e.strVenue ?? ''].filter(Boolean).join(' · ');
}

/** La fiche d'un événement. Le résultat du match n'y figure jamais : les membres regardent souvent en différé. */
export function mapSportsEvent(e: SportsEvent) {
  const sport = SPORT_FR[e.strSport ?? ''] ?? e.strSport ?? 'Sport';
  const place = [e.strVenue, e.strCity, e.strCountry].filter(Boolean).join(', ');
  const summary = [e.strLeague, e.dateEvent ? frenchDate(e.dateEvent) : null, place].filter(Boolean).join(' · ');
  const description = (e.strDescriptionEN ?? '').trim() || `${e.strEvent}. ${summary}.`;
  return {
    source: 'thesportsdb',
    variables: {
      titre: e.strEvent, titre_original: '', année: (e.dateEvent ?? '').slice(0, 4), description, genre: sport,
      durée: '', note: '', réalisateur: '', acteurs: '', studio: e.strLeague ?? '',
    } as Record<string, string>,
    info: {
      kind: 'sport', originalTitle: e.strEvent, releaseDate: e.dateEvent ?? null, overview: description, tagline: summary,
      league: e.strLeague ?? null, sport, venue: e.strVenue ?? null, teams: [e.strHomeTeam, e.strAwayTeam].filter(Boolean),
    } as Record<string, any>,
    coverUrl: eventThumb(e),
    backdropUrl: e.strFanart || e.strThumb || null,
  };
}

// ── Client ─────────────────────────────────────────────────────────────────────

export class SportsRateLimit extends Error {
  constructor() { super('TheSportsDB : trop de requêtes, nouvel essai dans un moment.'); }
}

/**
 * Au plus `perMinute` appels par minute glissante (la limite réelle de la clé gratuite est plus basse que les 30 annoncées), dont trois gardés pour les membres :
 * le rattrapage attend son tour, une recherche demandée à l'écran abandonne plutôt que d'attendre plus de 10 secondes. Après un refus, plus rien ne part pendant 2 minutes.
 */
export class SportsClient {
  private sent: number[] = [];
  private pausedUntil = 0;

  constructor(
    private readonly key = process.env.THESPORTSDB_API_KEY || '123', // « 123 » : la clé publique gratuite annoncée par TheSportsDB
    private readonly base = (process.env.THESPORTSDB_BASE_URL || 'https://www.thesportsdb.com/api/v1/json').replace(/\/$/, ''),
    private readonly perMinute = Number(process.env.THESPORTSDB_PER_MINUTE) || 8,
    private readonly spacingMs = 1500,
  ) {}

  private async slot(background: boolean): Promise<void> {
    const limit = Math.max(1, background ? this.perMinute - 3 : this.perMinute);
    for (;;) {
      const now = Date.now();
      if (now < this.pausedUntil) throw new SportsRateLimit();
      this.sent = this.sent.filter((t) => now - t < 60_000);
      const full = this.sent.length >= limit ? this.sent[this.sent.length - limit] + 60_000 - now : 0;
      const wait = Math.max(full, (this.sent[this.sent.length - 1] ?? 0) + this.spacingMs - now);
      if (wait <= 0) break;
      if (!background && wait > 10_000) throw new SportsRateLimit();
      await new Promise((r) => setTimeout(r, wait));
    }
    this.sent.push(Date.now());
  }

  private async get(path: string, background: boolean): Promise<any> {
    await this.slot(background);
    const res = await fetch(`${this.base}/${this.key}/${path}`, { headers: { 'User-Agent': 'Seeduction/1.0 (fiches de torrents)' }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 429) { this.pausedUntil = Date.now() + 120_000; throw new SportsRateLimit(); }
    if (!res.ok) throw new Error(`Erreur TheSportsDB (${res.status}).`);
    return res.json().catch(() => ({})); // réponse vide : aucun résultat
  }

  async search(q: SportsQuery, background = false): Promise<SportsEvent[]> {
    const params = new URLSearchParams({ e: q.e, ...(q.d ? { d: q.d } : {}), ...(q.s ? { s: q.s } : {}) });
    const res = await this.get(`searchevents.php?${params}`, background);
    return Array.isArray(res?.event) ? res.event : [];
  }

  async lookup(id: string, background = false): Promise<SportsEvent | null> {
    const res = await this.get(`lookupevent.php?id=${encodeURIComponent(id)}`, background);
    return res?.events?.[0] ?? null;
  }
}

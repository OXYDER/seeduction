/**
 * Nettoyage des fiches de stations (base communautaire Radio Browser) : tout ici est pur, sans base ni réseau.
 * Les adresses viennent d'inconnus : seules des adresses web publiques sont acceptées (jamais « file:// », jamais le réseau local).
 */

export interface RawStation {
  stationuuid?: string; name?: string; url?: string; url_resolved?: string; homepage?: string; favicon?: string; tags?: string;
  countrycode?: string; iso_3166_2?: string | null; state?: string; language?: string; languagecodes?: string;
  codec?: string; bitrate?: number; votes?: number; clickcount?: number; lastcheckok?: number;
  geo_lat?: number | null; geo_long?: number | null;
}

export type Band = 'fm' | 'am' | 'web';

export interface CleanStation {
  id: string;
  name: string;
  url: string;
  logo: string | null;
  homepage: string | null;
  countryCode: string | null;
  province: string | null;
  city: string | null;
  languages: string[];
  genres: string[];
  codec: string | null;
  bitrate: number;
  band: Band;
  frequency: number | null;
  callSign: string | null;
  popularity: number;
  latitude?: number;
  longitude?: number;
}

export const plain = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Adresse web publique (http ou https), sinon null. */
export function safeUrl(value: unknown, httpsOnly = false, max = 600): string | null {
  const text = String(value ?? '').trim();
  if (!text || text.length > max || /\s/.test(text)) return null;
  let u: URL;
  try { u = new URL(text); } catch { return null; }
  if (u.protocol !== 'https:' && (httpsOnly || u.protocol !== 'http:')) return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host.startsWith('[')) return null; // nom simple (« localhost », « nas ») ou adresse IPv6 littérale
  if (/\.(local|localhost|lan|home|internal|intranet|arpa)$/.test(host)) return null;
  const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (ip) {
    const a = Number(ip[1]), b = Number(ip[2]);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127)) return null;
  }
  return text;
}

/** La même diffusion écrite de deux façons (http/https, « / » ou « ; » à la fin) ne compte qu'une fois. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url);
    return (u.host.toLowerCase() + u.pathname.replace(/[/;]+$/, '') + u.search).slice(0, 600);
  } catch { return url.slice(0, 600); }
}

export function tidyName(name: unknown): string {
  return String(name ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—*#.|:,;!~="'«»()[\]]+(?=[\p{L}\p{N}])/u, '')
    .replace(/[\s\-–—*#|:,;~=]+$/u, '')
    .trim()
    .slice(0, 100);
}

/** Les genres proposés dans Seeduction TV ; les étiquettes libres de la base y sont rangées. */
export const GENRES: [string, RegExp][] = [
  ['Nouvelles', /\bnews\b|nouvelles|\binformations?\b|noticias|actualit|nachrichten|notizie/],
  ['Parlé', /\btalk\b|spoken|\bparle\b|podcast|public radio|debat/],
  ['Sports', /\bsports?\b|football|hockey|deportes/],
  ['Pop', /\bpop\b|pop music|top ?40|top ?100|\bhits?\b|charts?\b|contemporary|variet|mainstream/],
  ['Rock', /\brock\b|indie|alternative|punk|grunge/],
  ['Métal', /metal/],
  ['Classique', /classical|classique|klassik|\bclasica\b|opera|baroque|symphon/],
  ['Jazz', /jazz|\bswing\b/],
  ['Blues et soul', /blues|\bsoul\b|r&b|\brnb\b|\bfunk/],
  ['Country', /country|bluegrass|western/],
  ['Hip-hop', /hip.?hop|\brap\b|\burban\b/],
  ['Électro', /electro|techno|\bhouse\b|trance|\bedm\b|drum.?(and|n|&).?bass|dubstep/],
  ['Dance', /\bdance\b|disco|\bclub\b|eurodance/],
  ['Rétro', /oldies|retro|\b(19)?[4-9]0'?s\b|classic hits|\bgold\b|nostal|souvenir/],
  ['Détente', /chill|lounge|ambient|relax|easy listening|smooth|meditation/],
  ['Latine', /latin|salsa|reggaeton|bachata|cumbia|merengue|regional mexican|sertanej/],
  ['Reggae', /reggae|dancehall|\bska\b/],
  ['Monde', /world music|\bfolk|traditional|ethnic|celtic|afrobeat|arabic|bollywood/],
  ['Religion', /christian|gospel|religi|catholi|\bbible|islam|quran|worship|evangel/],
  ['Enfants', /children|\bkids\b|enfants/],
  ['Communautaire', /community|communautaire|college|campus|university|student/],
];

export function genresOf(tags: unknown, name = ''): string[] {
  const list = String(tags ?? '').split(',').map((t) => plain(t).trim()).filter(Boolean);
  const scores = GENRES.map(([label, re]) => [label, list.filter((t) => re.test(t)).length] as const).filter(([, n]) => n > 0);
  if (!scores.length) {
    const n = plain(name);
    return GENRES.filter(([, re]) => re.test(n)).map(([label]) => label).slice(0, 2);
  }
  return scores.sort((a, b) => b[1] - a[1]).slice(0, 4).map(([label]) => label);
}

const LANGUAGE_NAMES: Record<string, string> = {
  french: 'fr', english: 'en', spanish: 'es', german: 'de', italian: 'it', portuguese: 'pt', russian: 'ru', arabic: 'ar', chinese: 'zh', japanese: 'ja',
  dutch: 'nl', polish: 'pl', greek: 'el', turkish: 'tr', hindi: 'hi', romanian: 'ro', hungarian: 'hu', korean: 'ko', swedish: 'sv', danish: 'da',
  norwegian: 'no', finnish: 'fi', czech: 'cs', serbian: 'sr', croatian: 'hr', bulgarian: 'bg', ukrainian: 'uk', hebrew: 'he', vietnamese: 'vi', thai: 'th',
};

export function languagesOf(codes: unknown, names: unknown): string[] {
  let list = String(codes ?? '').split(',').map((c) => c.trim().toLowerCase()).filter((c) => /^[a-z]{2,3}$/.test(c));
  if (!list.length) list = String(names ?? '').split(',').map((n) => LANGUAGE_NAMES[n.trim().toLowerCase()]).filter(Boolean);
  return [...new Set(list)].slice(0, 3);
}

export const PROVINCES: Record<string, string> = {
  QC: 'Québec', ON: 'Ontario', NB: 'Nouveau-Brunswick', NS: 'Nouvelle-Écosse', PE: 'Île-du-Prince-Édouard', NL: 'Terre-Neuve-et-Labrador',
  MB: 'Manitoba', SK: 'Saskatchewan', AB: 'Alberta', BC: 'Colombie-Britannique', YT: 'Yukon', NT: 'Territoires du Nord-Ouest', NU: 'Nunavut',
};

const PROVINCE_HINTS: [string, RegExp][] = [
  ['QC', /quebec|\bqc\b|\bpq\b|montreal|sherbrooke|gatineau|saguenay|trois.?rivieres|rimouski|laval\b|outaouais|estrie|mauricie|abitibi|gaspesie|saint.hyacinthe|drummondville|chicoutimi/],
  ['NB', /brunswick|\bnb\b|moncton|fredericton/],
  ['NS', /nova scotia|nouvelle.ecosse|\bns\b|halifax/],
  ['PE', /prince edward|\bpei?\b|charlottetown/],
  ['NL', /newfoundland|labrador|terre.neuve|\bnl\b|st\.? john'?s/],
  ['BC', /british columbia|colombie|\bbc\b|vancouver|victoria|kelowna/],
  ['AB', /alberta|\bab\b|calgary|edmonton/],
  ['SK', /saskatchewan|\bsk\b|saskatoon|regina/],
  ['MB', /manitoba|\bmb\b|winnipeg/],
  ['ON', /ontario|\bon\b|toronto|ottawa|hamilton|kitchener|windsor|sudbury|mississauga/],
  ['YT', /yukon|whitehorse/],
  ['NT', /northwest territories|yellowknife/],
  ['NU', /nunavut|iqaluit/],
];

export function canadianProvince(iso: unknown, state: unknown): string | null {
  const code = /^CA-([A-Z]{2})$/.exec(String(iso ?? '').toUpperCase())?.[1];
  if (code && PROVINCES[code]) return code;
  const text = plain(String(state ?? ''));
  if (!text) return null;
  return PROVINCE_HINTS.find(([, re]) => re.test(text))?.[0] ?? null;
}

/** La fréquence écrite dans le nom : « 96,9 », « FM 105.7 », « 800 AM »... */
export function frequencyFromName(name: string): { band: 'fm' | 'am'; frequency: number } | null {
  const fm = /(?<![\d.,])(8[7-9]|9\d|10[0-7])[.,](\d)(?![\d.,])/.exec(name);
  if (fm) return { band: 'fm', frequency: Number(`${fm[1]}.${fm[2]}`) };
  const am = /\b(?:AM\s?-?\s?(\d{3,4})|(\d{3,4})\s?-?\s?(?:AM|[kK][hH][zZ]))\b/.exec(name);
  const khz = Number(am?.[1] ?? am?.[2]);
  if (khz >= 530 && khz <= 1710) return { band: 'am', frequency: khz };
  return null;
}

/** Le texte sur lequel porte la recherche (sans accents). */
export function searchText(s: Pick<CleanStation, 'name' | 'callSign' | 'city' | 'province' | 'genres' | 'frequency'>): string {
  const freq = s.frequency == null ? '' : `${s.frequency} ${String(s.frequency).replace('.', ',')}`;
  return plain([s.name, s.callSign ?? '', s.city ?? '', (s.province && PROVINCES[s.province]) || s.province || '', ...s.genres, freq].join(' '))
    .replace(/\s+/g, ' ').trim().slice(0, 400);
}

/** Les coordonnées, seulement quand la base en donne de plausibles (sans elles, la fiche ne change pas). */
function coordinates(lat: unknown, lon: unknown): { latitude?: number; longitude?: number } {
  if (lat == null || lon == null) return {};
  const a = Number(lat), b = Number(lon);
  if (!(Math.abs(a) <= 90 && Math.abs(b) <= 180) || (a === 0 && b === 0)) return {};
  return { latitude: Math.round(a * 1000) / 1000, longitude: Math.round(b * 1000) / 1000 };
}

/** La fiche telle qu'elle sera enregistrée, ou null si la station ne peut pas être proposée. */
export function cleanStation(raw: RawStation): CleanStation | null {
  const id = String(raw.stationuuid ?? '').trim();
  const name = tidyName(raw.name);
  const url = safeUrl(raw.url_resolved) ?? safeUrl(raw.url);
  if (!/^[0-9a-f-]{20,40}$/i.test(id) || !name || !url || raw.lastcheckok === 0) return null;
  const countryCode = /^[A-Za-z]{2}$/.test(String(raw.countrycode ?? '')) ? String(raw.countrycode).toUpperCase() : null;
  // Sans province déclarée, une ville d'ici dans le nom (« CKOI Montréal ») suffit pour la classer au Québec.
  const province = countryCode === 'CA'
    ? canadianProvince(raw.iso_3166_2, raw.state) ?? (PROVINCE_HINTS[0][1].test(plain(name)) ? 'QC' : null)
    : tidyName(raw.state).slice(0, 60) || null;
  const found = frequencyFromName(name);
  const codec = String(raw.codec ?? '').trim().toUpperCase();
  return {
    id,
    name,
    url,
    logo: safeUrl(raw.favicon, true),
    homepage: safeUrl(raw.homepage, false, 400),
    countryCode,
    province,
    city: null,
    languages: languagesOf(raw.languagecodes, raw.language),
    genres: genresOf(raw.tags, name),
    codec: codec && codec !== 'UNKNOWN' ? codec.slice(0, 20) : null,
    bitrate: Math.max(0, Math.min(2000, Math.floor(Number(raw.bitrate) || 0))),
    band: found?.band ?? 'web',
    frequency: found?.frequency ?? null,
    callSign: null,
    popularity: Math.max(0, Math.floor((Number(raw.votes) || 0) + 5 * (Number(raw.clickcount) || 0))),
    ...coordinates(raw.geo_lat, raw.geo_long),
  };
}

/** Une seule fiche par adresse de diffusion : la plus populaire, et à égalité celle qui est en https. */
export function dedupe(stations: CleanStation[]): CleanStation[] {
  const best = new Map<string, CleanStation>();
  const score = (s: CleanStation) => s.popularity * 2 + (s.url.startsWith('https:') ? 1 : 0);
  const seen = new Set<string>();
  for (const s of stations) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const key = urlKey(s.url);
    const other = best.get(key);
    if (!other || score(s) > score(other)) best.set(key, s);
  }
  return [...best.values()];
}

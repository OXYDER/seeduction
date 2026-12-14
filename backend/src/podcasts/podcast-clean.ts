/**
 * Balados : lecture d'un flux RSS, mise au propre et repérage des balados d'ici. Tout est pur (sans base ni réseau).
 * Les flux sont écrits par des inconnus : textes ramenés à du texte simple, adresses publiques seulement.
 */
import { createHash } from 'crypto';
import { plain, safeUrl, urlKey } from '../radio/radio-clean';

export const hashId = (text: string): string => createHash('sha1').update(text).digest('hex');
/** Un balado est identifié par son adresse de flux (http ou https, avec ou sans « / » : le même). */
export const podcastId = (feedUrl: string): string => hashId(urlKey(feedUrl));
export const episodeId = (podcast: string, guidOrUrl: string): string => hashId(`${podcast}\n${guidOrUrl}`);

// ------------------------------------------------------------------ texte

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', ccedil: 'ç', ocirc: 'ô', icirc: 'î', ugrave: 'ù', ucirc: 'û', acirc: 'â', laquo: '«', raquo: '»', euml: 'ë', iuml: 'ï', Eacute: 'É' };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? whole;
    const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

const uncdata = (s: string) => (s.includes('<![CDATA[') ? s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1') : decodeEntities(s));

/** Du HTML (ou du texte) vers des paragraphes simples. */
export function plainText(value: unknown, max: number): string {
  return decodeEntities(String(value ?? '').slice(0, 40_000)
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/li|\/div|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' '))
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n[ \n]*/g, '\n')
    .trim()
    .slice(0, max);
}

const line = (value: unknown, max: number) => plainText(value, max + 200).replace(/\s+/g, ' ').trim().slice(0, max);

// ------------------------------------------------------------------ catégories

const CATEGORY_LABELS: [string, RegExp][] = [
  ['Actualités', /^(news|daily|current events)/], ['Politique', /politic|government/], ['Société et culture', /society|culture|personal|journals|places|travel|relationships/],
  ['Humour', /comedy|improv|stand-?up/], ['Sports', /sport|hockey|football|wrestling|running|soccer|basketball|baseball/], ['Affaires', /business|entrepreneur|marketing|investing|management|careers|non-?profit/],
  ['Éducation', /education|courses|how ?to|language|learning|self-?improvement/], ['Santé', /health|fitness|medicine|mental|nutrition|sexuality|alternative/], ['Sciences', /science|nature|astronomy|physics|life|earth|social|mathematics|chemistry/],
  ['Technologie', /tech|gadget/], ['Histoire', /histor/], ['Crimes', /true ?crime/], ['Fiction', /fiction|drama/], ['Documentaires', /documentary/],
  ['Arts', /arts|books|design|fashion|beauty|food|performing|visual/], ['Musique', /music/], ['Télé et cinéma', /\btv\b|film|after ?shows|reviews|animation|manga/],
  ['Loisirs', /leisure|games|hobbies|automotive|aviation|home|garden|video ?games|crafts/], ['Famille', /kids|family|parenting|pets|animals|stories/], ['Religion', /religion|spirituality|christian|islam|judaism|buddhism|hindu/],
];
export const PODCAST_CATEGORIES = CATEGORY_LABELS.map(([label]) => label);

/** Les catégories anglaises d'un flux (ou de Podcast Index) vers les nôtres, quatre au plus. */
export function categoriesOf(names: unknown[]): string[] {
  const out: string[] = [];
  for (const name of names) {
    const n = plain(decodeEntities(String(name ?? ''))).trim();
    const hit = CATEGORY_LABELS.find(([label, re]) => n === plain(label) || re.test(n));
    if (hit && !out.includes(hit[0])) out.push(hit[0]);
  }
  return out.slice(0, 4);
}

// ------------------------------------------------------------------ d'ici ?

/** Producteurs québécois connus : ils servent aussi de mots de recherche pour la découverte. */
export const QC_PRODUCERS = ['radio-canada', 'qub radio', 'cogeco', '98.5', 'cibl', 'choq', 'cism', 'cjmd', 'magneto', 'productions podcasse', 'transistor media', 'urbania', 'la presse', 'le devoir', 'tele-quebec', 'noovo', 'savoir media', 'chyz', 'ckut'];
export const QC_SEARCHES = [...QC_PRODUCERS, 'québec', 'québécois', 'québécoise', 'montréal', 'balado québec', 'balado', 'sherbrooke', 'gatineau', 'saguenay', 'trois-rivières', 'rimouski'];

const HINT = /\b(quebecois|quebecoise|au quebec|du quebec|montrealais|montrealaise|a montreal|de montreal)\b|\bquebec\b.*\bbalado|\bbalado\b.*\bquebec\b/;

/** Pourquoi un balado nous paraît québécois, ou null. Ce n'est qu'une supposition : l'équipe a le dernier mot. */
export function quebecOf(p: { title: string; author?: string | null; description?: string | null; language?: string | null; feedUrl?: string }): 'producteur' | 'hebergeur' | 'indice' | null {
  const french = /^fr/i.test(p.language ?? '') || !p.language;
  const author = ` ${plain(p.author ?? '')} `;
  if (french && QC_PRODUCERS.some((name) => new RegExp(`(?<![a-z0-9])${name.replace(/[.]/g, '\\.')}(?![a-z0-9])`).test(author))) return 'producteur';
  if (/(^|\.)baladoquebec\.ca\//i.test(urlKey(p.feedUrl ?? ''))) return 'hebergeur';
  if (french && HINT.test(plain(`${p.title} ${p.author ?? ''} ${p.description ?? ''}`))) return 'indice';
  return null;
}

// ------------------------------------------------------------------ la liste d'ici

/** Les mots d'un nom, sans accents ni ponctuation. */
const words = (s: string | null | undefined): string => plain(s ?? '').replace(/[^a-z0-9]+/g, ' ').trim();

export interface ListEntry { name: string; author: string | null }

/** La liste des créateurs et balados d'ici : une ligne par nom, ou « Titre | créateur ». Une ligne qui commence par # est une note. */
export function parseList(text: string): ListEntry[] {
  return String(text ?? '').split(/\r?\n/).map((raw) => raw.trim()).filter((raw) => raw && !raw.startsWith('#')).map((raw) => {
    const bar = raw.indexOf('|');
    return bar < 0 ? { name: raw, author: null } : { name: raw.slice(0, bar).trim(), author: raw.slice(bar + 1).trim() || null };
  }).filter((e) => words(e.name).split(' ').filter(Boolean).length > (e.author ? 0 : 1));
}

/**
 * Ce balado est-il celui qu'une ligne de la liste désigne ? Avec « Titre | créateur », les deux doivent concorder. Avec un seul nom : le créateur
 * (prénom et nom, ou sa signature exacte), ou le titre exact d'un balado en français (ou de langue inconnue), pour ne pas ramasser un homonyme étranger.
 */
export function inList(show: { title: string; author?: string | null; language?: string | null }, entry: ListEntry): boolean {
  const name = words(entry.name);
  const title = words(show.title);
  const author = words(show.author);
  if (entry.author) return (title === name || title.startsWith(`${name} `)) && ` ${author} `.includes(` ${words(entry.author)} `);
  if (author === name || (name.includes(' ') && ` ${author} `.includes(` ${name} `))) return true;
  return title === name && (!show.language || show.language.startsWith('fr'));
}

// ------------------------------------------------------------------ hébergeurs

/**
 * Les grands hébergeurs de balados : le serveur lit leurs flux directement. Ailleurs, les épisodes passent par Podcast Index, sauf approbation de l'équipe :
 * sinon n'importe qui pourrait inscrire un flux chez lui et apprendre l'adresse du serveur.
 */
const HOSTS = ['feedburner.com', 'simplecast.com', 'acast.com', 'omny.fm', 'omnycontent.com', 'libsyn.com', 'podbean.com', 'buzzsprout.com', 'spreaker.com', 'megaphone.fm', 'art19.com', 'anchor.fm', 'spotify.com', 'transistor.fm', 'ausha.co', 'soundcloud.com', 'radio-canada.ca', 'baladoquebec.ca', 'captivate.fm', 'redcircle.com', 'rss.com', 'podomatic.com', 'audioboom.com', 'blubrry.com', 'castos.com', 'fireside.fm', 'pinecast.com'];

export function knownHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch { return false; }
}

// ------------------------------------------------------------------ épisodes et flux

export interface Episode { guid: string; title: string; description: string | null; url: string; video: boolean; image: string | null; duration: number | null; publishedAt: Date }
export interface Feed { title: string; author: string | null; description: string | null; image: string | null; link: string | null; language: string | null; categories: string[]; explicit: boolean; episodes: Episode[] }

/** « 3605 », « 1:00:05 » ou « 45:10 » en secondes. */
export function seconds(value: unknown): number | null {
  const text = String(value ?? '').trim();
  if (!/^\d+(\.\d+)?$|^(\d+:){1,2}\d+(\.\d+)?$/.test(text)) return null;
  const total = text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  return total > 0 && total < 7 * 86400 ? Math.round(total) : null;
}

const isVideo = (type: string, url: string) => type.startsWith('video/') || (!type.startsWith('audio/') && /\.(mp4|m4v|mov|webm)(\?|$)/i.test(url));
const isMedia = (type: string, url: string) => /^(audio|video)\//.test(type) || /\.(mp3|m4a|aac|ogg|opus|flac|wav|mp4|m4v|mov|webm)(\?|$)/i.test(url);

/** Une date plausible : ni avant les balados, ni dans le futur. */
export function published(value: number): Date | null {
  return Number.isFinite(value) && value > Date.UTC(2000, 0, 1) && value < Date.now() + 2 * 86_400_000 ? new Date(value) : null;
}

export function episodeOf(raw: { guid?: unknown; title?: unknown; description?: unknown; url?: unknown; type?: unknown; image?: unknown; duration?: unknown; date: number }): Episode | null {
  const url = safeUrl(raw.url, false, 1000);
  const type = String(raw.type ?? '').toLowerCase();
  const title = line(raw.title, 300);
  const date = published(raw.date);
  if (!url || !title || !date || !isMedia(type, url)) return null;
  return {
    guid: String(raw.guid ?? '').trim().slice(0, 500) || url,
    title,
    description: plainText(raw.description, 1000) || null,
    url,
    video: isVideo(type, url),
    image: safeUrl(raw.image, true),
    duration: seconds(raw.duration),
    publishedAt: date,
  };
}

const inner = (chunk: string, name: string): string => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}\\s*>`, 'i').exec(chunk);
  return m ? uncdata(m[1].trim()) : '';
};
const attr = (chunk: string, name: string, attribute: string): string => {
  const tag = new RegExp(`<${name}\\s[^>]*>`, 'i').exec(chunk)?.[0] ?? '';
  const m = new RegExp(`\\s${attribute}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2]) : '';
};

/** Lit un flux RSS de balado (les `max` épisodes les plus récents), ou null si ce n'en est pas un. */
export function parseFeed(xml: string, max: number): Feed | null {
  if (!/<rss[\s>]|<channel[\s>]/i.test(xml)) return null;
  const parts = xml.split(/<item(?=[\s>])/i);
  // L'entête du balado : sans le bloc <image>, qui a son propre titre et son propre lien.
  const head = parts[0].replace(/<image(?:\s[^>]*)?>[\s\S]*?<\/image>/gi, '');
  const title = line(inner(head, 'title'), 200);
  if (!title) return null;
  const episodes: Episode[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < parts.length && i <= 3000; i++) {
    const end = parts[i].search(/<\/item\s*>/i);
    const item = `<item${end < 0 ? parts[i] : parts[i].slice(0, end)}`;
    const episode = episodeOf({
      guid: inner(item, 'guid'), title: inner(item, 'title'), description: inner(item, 'description') || inner(item, 'itunes:summary') || inner(item, 'content:encoded'),
      url: attr(item, 'enclosure', 'url'), type: attr(item, 'enclosure', 'type'), image: attr(item, 'itunes:image', 'href'), duration: inner(item, 'itunes:duration'),
      date: Date.parse(inner(item, 'pubDate') || inner(item, 'dc:date')),
    });
    if (episode && !seen.has(episode.guid)) { seen.add(episode.guid); episodes.push(episode); }
  }
  episodes.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  const categories = [...head.matchAll(/<itunes:category\s[^>]*text\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  return {
    title,
    author: line(inner(head, 'itunes:author') || inner(head, 'author'), 150) || null,
    description: plainText(inner(head, 'description') || inner(head, 'itunes:summary'), 2000) || null,
    image: safeUrl(attr(head, 'itunes:image', 'href'), true) ?? safeUrl(inner(inner(parts[0], 'image'), 'url'), true),
    link: safeUrl(inner(head, 'link'), false, 400),
    language: inner(head, 'language').trim().toLowerCase().slice(0, 12) || null,
    categories: categoriesOf(categories),
    explicit: /^(true|yes|explicit)$/i.test(inner(head, 'itunes:explicit').trim()),
    episodes: episodes.slice(0, max),
  };
}

// ------------------------------------------------------------------ fiches

export interface Show {
  piId: number | null; itunesId: number | null; feedUrl: string; title: string; author: string | null; description: string | null; image: string | null; link: string | null;
  language: string | null; categories: string[]; explicit: boolean;
}

/** Un numéro Apple utilisable (la colonne est un entier de 32 bits ; les plus récents d’Apple la dépassent). */
export const appleNumber = (value: unknown): number | null => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null;
};

/** Un résultat de la recherche d'Apple, mis au propre ; null s'il ne peut pas servir. Apple ne donne ni la langue ni la description. */
export function showOfApple(r: any): Show | null {
  const feedUrl = safeUrl(r?.feedUrl);
  const title = line(r?.collectionName, 200);
  if (!feedUrl || !title) return null;
  return {
    piId: null,
    itunesId: appleNumber(r.collectionId),
    feedUrl,
    title,
    author: line(r.artistName, 150) || null,
    description: null,
    image: safeUrl(r.artworkUrl600, true),
    link: null,
    language: null,
    categories: categoriesOf(Array.isArray(r.genres) ? r.genres : []),
    explicit: r.collectionExplicitness === 'explicit',
  };
}

/** Une fiche de Podcast Index, mise au propre ; null si elle ne peut pas servir. */
export function showOf(feed: any): Show | null {
  const feedUrl = safeUrl(feed?.url);
  const title = line(feed?.title, 200);
  const piId = Number(feed?.id);
  if (!feedUrl || !title || !Number.isInteger(piId) || piId <= 0 || Number(feed?.dead) === 1) return null;
  const categories = feed?.categories && typeof feed.categories === 'object' ? Object.values(feed.categories) : [];
  return {
    piId,
    itunesId: appleNumber(feed.itunesId),
    feedUrl,
    title,
    author: line(feed.author || feed.ownerName, 150) || null,
    description: plainText(feed.description, 2000) || null,
    image: safeUrl(feed.artwork, true) ?? safeUrl(feed.image, true),
    link: safeUrl(feed.link, false, 400),
    language: String(feed.language ?? '').trim().toLowerCase().slice(0, 12) || null,
    categories: categoriesOf(categories),
    explicit: feed.explicit === true || feed.explicit === 1,
  };
}

/** Le texte sur lequel porte la recherche (sans accents). */
export function showSearch(s: { title: string; author?: string | null; categories: string[] }): string {
  return plain([s.title, s.author ?? '', ...s.categories].join(' ')).replace(/\s+/g, ' ').trim().slice(0, 600);
}

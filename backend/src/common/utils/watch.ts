/** « Où regarder » : la chaîne d'origine d'une série, le site officiel et les offres au Canada (données JustWatch, via TMDB). Calculs purs : voir metadata/watch.service.ts. */

export type OfferKind = 'flatrate' | 'free' | 'ads' | 'rent' | 'buy';
/** direct : la page du titre ; search : une recherche du titre sur la plateforme ; home : l'accueil de la plateforme ; all : la page qui réunit toutes les offres. */
export type LinkKind = 'direct' | 'search' | 'home' | 'all';

export interface WatchPlace { name: string; logo: string | null; url: string; link: LinkKind }
export interface WatchOffers { kind: OfferKind; providers: WatchPlace[] }
export interface WatchOrigin { name: string; logo: string | null; country: string | null; url: string | null }
export interface WatchInfo {
  official: { url: string; host: string } | null;
  origin: WatchOrigin[];
  offers: WatchOffers[];
  /** Toutes les offres au Canada avec leurs liens directs (page TMDB / JustWatch). */
  allUrl: string | null;
}

const OFFER_KINDS: OfferKind[] = ['flatrate', 'free', 'ads', 'rent', 'buy'];

/** Une adresse qu'on peut proposer à un membre : http(s) seulement (les fiches TMDB sont modifiables par n'importe qui). */
export function safeUrl(url: unknown): URL | null {
  if (typeof url !== 'string' || url.length > 500) return null;
  try {
    const u = new URL(url.trim());
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u : null;
  } catch { return null; }
}

export const hostOf = (u: URL) => u.hostname.replace(/^www\./, '');

interface Platform { match: RegExp; hosts: string[]; search?: (q: string) => string; home: string }

// L'ordre compte : une « chaîne Amazon » (« Crave Amazon Channel ») se regarde dans Prime Video.
const PLATFORMS: Platform[] = [
  { match: /amazon channel|amazon (prime )?video|prime video/i, hosts: ['primevideo.com', 'amazon.ca', 'amazon.com'], search: (q) => `https://www.primevideo.com/search?phrase=${q}`, home: 'https://www.primevideo.com/' },
  { match: /apple tv channel|apple tv/i, hosts: ['tv.apple.com'], search: (q) => `https://tv.apple.com/ca/search?term=${q}`, home: 'https://tv.apple.com/ca' },
  { match: /netflix/i, hosts: ['netflix.com'], search: (q) => `https://www.netflix.com/search?q=${q}`, home: 'https://www.netflix.com/' },
  { match: /google play/i, hosts: ['play.google.com'], search: (q) => `https://play.google.com/store/search?c=movies&q=${q}`, home: 'https://play.google.com/store/movies' },
  { match: /youtube/i, hosts: ['youtube.com', 'youtu.be'], search: (q) => `https://www.youtube.com/results?search_query=${q}`, home: 'https://www.youtube.com/' },
  { match: /crunchyroll/i, hosts: ['crunchyroll.com'], search: (q) => `https://www.crunchyroll.com/search?q=${q}`, home: 'https://www.crunchyroll.com/' },
  { match: /tubi/i, hosts: ['tubitv.com'], search: (q) => `https://tubitv.com/search/${q}`, home: 'https://tubitv.com/' },
  { match: /disney/i, hosts: ['disneyplus.com'], home: 'https://www.disneyplus.com/' },
  { match: /crave/i, hosts: ['crave.ca'], home: 'https://www.crave.ca/' },
  { match: /paramount/i, hosts: ['paramountplus.com'], home: 'https://www.paramountplus.com/ca/' },
  { match: /cbc gem/i, hosts: ['gem.cbc.ca'], home: 'https://gem.cbc.ca/' },
  { match: /tou\.?tv/i, hosts: ['ici.tou.tv', 'tou.tv'], home: 'https://ici.tou.tv/' },
  { match: /illico/i, hosts: ['illicoplus.ca'], home: 'https://www.illicoplus.ca/' },
  { match: /mubi/i, hosts: ['mubi.com'], home: 'https://mubi.com/' },
];

const platformOf = (name: string) => PLATFORMS.find((p) => p.match.test(name));

/** La page officielle du titre, quand elle est chez cette plateforme (et pointe sur un titre, pas sur son accueil). */
function directLink(p: Platform | undefined, official: URL | null): string | null {
  if (!p || !official || official.pathname.length <= 1) return null;
  const host = hostOf(official);
  return p.hosts.some((h) => host === h || host.endsWith('.' + h)) ? official.toString() : null;
}

/** Le meilleur lien qu'on puisse offrir pour une plateforme. */
export function providerLink(name: string, title: string, official: URL | null, allUrl: string | null): { url: string; link: LinkKind } | null {
  const p = platformOf(name);
  const direct = directLink(p, official);
  if (direct) return { url: direct, link: 'direct' };
  if (p?.search && title) return { url: p.search(encodeURIComponent(title)), link: 'search' };
  if (p) return { url: p.home, link: 'home' };
  return allUrl ? { url: allUrl, link: 'all' } : null;
}

/** « Netflix Standard with Ads » et « Netflix » sont la même chose pour le membre. */
export const providerKey = (name: string) => name.toLowerCase().replace(/\s+(standard |basic )?with ads$/, '').trim();

/**
 * Les offres d'un pays telles que TMDB les renvoie (`watch/providers` → `results.CA`), groupées par façon de regarder, sans doublon.
 * `logoOf` : la copie locale d'un logo (jamais un lien externe), ou null.
 */
export function parseOffers(ca: any, title: string, official: URL | null, logoOf: (path: string) => string | null): WatchOffers[] {
  const allUrl = safeUrl(ca?.link)?.toString() ?? null;
  const out: WatchOffers[] = [];
  for (const kind of OFFER_KINDS) {
    const seen = new Set<string>();
    const list: any[] = Array.isArray(ca?.[kind]) ? [...ca[kind]] : [];
    // La version sans publicité d'abord : c'est son nom qu'on garde.
    list.sort((a, b) => Number(/with ads$/i.test(a?.provider_name ?? '')) - Number(/with ads$/i.test(b?.provider_name ?? '')) || (a?.display_priority ?? 99) - (b?.display_priority ?? 99));
    const providers: WatchPlace[] = [];
    for (const p of list) {
      const name = String(p?.provider_name ?? '').trim();
      if (!name || seen.has(providerKey(name))) continue;
      seen.add(providerKey(name));
      const to = providerLink(name, title, official, allUrl);
      if (to) providers.push({ name, logo: p.logo_path ? logoOf(String(p.logo_path)) : null, ...to });
    }
    if (providers.length) out.push({ kind, providers: providers.slice(0, 12) });
  }
  return out;
}

/** La plateforme de ce nom offre-t-elle le titre en ce moment, d'une façon ou d'une autre ? */
function offering(name: string, offers: WatchOffers[]): WatchPlace | null {
  const p = platformOf(name), key = providerKey(name);
  return offers.flatMap((o) => o.providers).find((place) => (p ? platformOf(place.name) === p : providerKey(place.name) === key)) ?? null;
}

/** La chaîne d'origine n'a un lien que si elle offre encore le titre (le même lien que dans les offres) ; sinon son nom reste, sans lien. */
export function originLink(name: string, offers: WatchOffers[]): string | null {
  return offering(name, offers)?.url ?? null;
}

/** Le site officiel : caché quand c'est la page d'une plateforme qui n'offre plus le titre (un lien mort pour le membre). */
export function officialSite(official: URL | null, offers: WatchOffers[]): { url: string; host: string } | null {
  if (!official) return null;
  const host = hostOf(official);
  const platform = PLATFORMS.find((p) => p.hosts.some((h) => host === h || host.endsWith('.' + h)));
  if (platform && !offers.some((o) => o.providers.some((place) => platformOf(place.name) === platform))) return null;
  return { url: official.toString(), host };
}

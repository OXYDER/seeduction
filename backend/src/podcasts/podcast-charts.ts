/**
 * Les palmarès des balados : ceux d'Apple par pays et par genre (flux publics, sans clé) et les tendances en français de Podcast Index.
 * Il n'existe pas de palmarès propre au Québec que le site ait le droit de copier : « Québec » est tiré du palmarès canadien et de l'écoute des membres.
 */

export const CHART_COUNTRIES = [
  { code: 'qc', name: 'Québec' }, { code: 'ca', name: 'Canada' }, { code: 'fr', name: 'France' }, { code: 'be', name: 'Belgique' },
  { code: 'ch', name: 'Suisse' }, { code: 'us', name: 'États-Unis' }, { code: 'gb', name: 'Royaume-Uni' }, { code: 'tendances', name: 'Tendances en français' },
];
export const APPLE_COUNTRIES = ['ca', 'fr', 'be', 'ch', 'us', 'gb'];

/** Les genres d'Apple : `category` est la nôtre, `index` le nom chez Podcast Index. */
export const CHART_GENRES: { id: number; name: string; category: string | null; index: string | null }[] = [
  { id: 0, name: 'Tous les genres', category: null, index: null },
  { id: 1488, name: 'True crime', category: 'Crimes', index: 'True Crime' },
  { id: 1303, name: 'Humour', category: 'Humour', index: 'Comedy' },
  { id: 1324, name: 'Société et culture', category: 'Société et culture', index: 'Society,Culture' },
  { id: 1489, name: 'Actualités', category: 'Actualités', index: 'News' },
  { id: 1545, name: 'Sports', category: 'Sports', index: 'Sports' },
  { id: 1487, name: 'Histoire', category: 'Histoire', index: 'History' },
  { id: 1533, name: 'Sciences', category: 'Sciences', index: 'Science' },
  { id: 1512, name: 'Santé et forme', category: 'Santé', index: 'Health' },
  { id: 1321, name: 'Affaires', category: 'Affaires', index: 'Business' },
  { id: 1304, name: 'Éducation', category: 'Éducation', index: 'Education' },
  { id: 1318, name: 'Technologie', category: 'Technologie', index: 'Technology' },
  { id: 1483, name: 'Fiction', category: 'Fiction', index: 'Fiction' },
  { id: 1301, name: 'Arts', category: 'Arts', index: 'Arts' },
  { id: 1310, name: 'Musique', category: 'Musique', index: 'Music' },
  { id: 1309, name: 'Télé et cinéma', category: 'Télé et cinéma', index: 'TV,Film' },
  { id: 1502, name: 'Loisirs', category: 'Loisirs', index: 'Leisure' },
  { id: 1305, name: 'Famille', category: 'Famille', index: 'Kids,Family' },
  { id: 1511, name: 'Politique et gouvernement', category: 'Politique', index: 'Government' },
  { id: 1314, name: 'Religion et spiritualité', category: 'Religion', index: 'Religion,Spirituality' },
];

export const appleList = (country: string, genre: number) => `apple:${country}:${genre}`;
export const trendingList = (genre: number) => `pi:fr:${genre}`;
/** La liste derrière un pays (ou « tendances ») et un genre. */
export const listOf = (country: string, genre: number) => (country === 'tendances' ? trendingList(genre) : appleList(country, genre));

const HEADERS = { 'User-Agent': 'podcast-directory-sync/1.0' };

async function appleJson(url: string): Promise<any> {
  let r: Response;
  try { r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) }); }
  catch { throw new Error('Apple ne répond pas.'); }
  if (!r.ok) throw new Error(`Apple a répondu ${r.status}.`);
  return r.json();
}

/** Les numéros Apple d'un palmarès, du premier au dernier. Le canadien est lu plus loin : on y cherche les balados d'ici. */
export async function fetchChart(country: string, genre: number): Promise<number[]> {
  const limit = country === 'ca' ? 200 : 100;
  const body = await appleJson(`https://itunes.apple.com/${country}/rss/toppodcasts/limit=${limit}${genre ? `/genre=${genre}` : ''}/json`);
  const entries = body?.feed?.entry;
  return (Array.isArray(entries) ? entries : entries ? [entries] : []).map((e: any) => Number(e?.id?.attributes?.['im:id'])).filter((n: number) => Number.isInteger(n) && n > 0);
}

/** Les fiches (avec l'adresse du flux) de plusieurs balados à la fois. */
export async function lookupApple(ids: number[]): Promise<any[]> {
  if (!ids.length) return [];
  const body = await appleJson(`https://itunes.apple.com/lookup?id=${ids.join(',')}&entity=podcast&country=CA`);
  return Array.isArray(body?.results) ? body.results : [];
}

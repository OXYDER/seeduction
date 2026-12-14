/**
 * « Les radios près de chez moi » : le membre choisit sa ville (rien n'est tiré de son adresse IP ni d'un GPS).
 * La position d'une station vient, dans l'ordre, de la ville de son émetteur (base officielle), des coordonnées de la base communautaire,
 * puis du nom d'une ville écrit dans le nom de la station. Tout ici est pur, sans base ni réseau.
 */
import { plain } from './radio-clean';

export interface City { name: string; province: string; lat: number; lon: number }

const list = (province: string, rows: [string, number, number][]): City[] => rows.map(([name, lat, lon]) => ({ name, province, lat, lon }));

export const CITIES: City[] = [
  ...list('QC', [
    ['Acton Vale', 45.65, -72.57], ['Alma', 48.55, -71.65], ['Amos', 48.57, -78.12], ['Amqui', 48.46, -67.43], ['Asbestos', 45.77, -71.93],
    ['Baie-Comeau', 49.22, -68.15], ['Baie-Saint-Paul', 47.44, -70.50], ['Beloeil', 45.57, -73.21], ['Blainville', 45.67, -73.88], ['Boucherville', 45.59, -73.44],
    ['Brossard', 45.45, -73.47], ['Carleton-sur-Mer', 48.10, -66.13], ['Chambly', 45.45, -73.29], ['Chandler', 48.35, -64.68], ['Chibougamau', 49.92, -74.37],
    ['Chicoutimi', 48.43, -71.07], ['Châteauguay', 45.36, -73.75], ['Coaticook', 45.13, -71.80], ['Cowansville', 45.20, -72.75], ['Deux-Montagnes', 45.54, -73.89],
    ['Dégelis', 47.55, -68.65], ['Dolbeau-Mistassini', 48.88, -72.23], ['Donnacona', 46.67, -71.73], ['Drummondville', 45.88, -72.48], ['Forestville', 48.74, -69.09], ['Gaspé', 48.83, -64.48],
    ['Gatineau', 45.48, -75.70], ['Granby', 45.40, -72.73], ['Havre-Saint-Pierre', 50.24, -63.60], ['Hull', 45.43, -75.73], ['Joliette', 46.02, -73.44],
    ['Jonquière', 48.42, -71.25], ['La Baie', 48.34, -70.88], ['La Malbaie', 47.65, -70.15], ['La Pocatière', 47.37, -70.03], ['La Sarre', 48.80, -79.20],
    ['La Tuque', 47.44, -72.78], ['Lac-Mégantic', 45.58, -70.88], ['Lachute', 45.66, -74.34], ['Lasalle', 45.43, -73.63], ['Laval', 45.57, -73.72],
    ['Longueuil', 45.53, -73.52], ['Louiseville', 46.26, -72.94], ['Lévis', 46.80, -71.18], ['Magog', 45.27, -72.15], ['Maniwaki', 46.38, -75.97],
    ['Mascouche', 45.75, -73.60], ['Matane', 48.85, -67.53], ['Mont-Joli', 48.58, -68.19], ['Mont-Laurier', 46.55, -75.50], ['Mont-Tremblant', 46.12, -74.60],
    ['Montmagny', 46.98, -70.55], ['Montréal', 45.50, -73.57], ['New Carlisle', 48.01, -65.33], ['New Richmond', 48.17, -65.87], ['Nicolet', 46.23, -72.61],
    ['Outremont', 45.52, -73.61], ['Plessisville', 46.22, -71.78], ['Pohénégamook', 47.47, -69.22], ['Port-Cartier', 50.03, -66.87], ['Québec', 46.81, -71.21],
    ['Rawdon', 46.05, -73.72], ['Repentigny', 45.74, -73.45], ['Rimouski', 48.45, -68.52], ['Rivière-du-Loup', 47.83, -69.54], ['Roberval', 48.52, -72.23],
    ['Rouyn-Noranda', 48.24, -79.02], ['Saguenay', 48.42, -71.07], ['Saint-Eustache', 45.56, -73.90], ['Saint-Félicien', 48.65, -72.45], ['Saint-Gabriel-de-Brandon', 46.29, -73.38], ['Saint-Georges', 46.12, -70.67],
    ['Saint-Hilarion', 47.57, -70.40], ['Saint-Hyacinthe', 45.63, -72.96], ['Saint-Jean-sur-Richelieu', 45.31, -73.26], ['Saint-Jérôme', 45.78, -74.00], ['Saint-Raymond', 46.90, -71.83],
    ['Sainte-Adèle', 45.95, -74.13], ['Sainte-Agathe-des-Monts', 46.05, -74.28], ['Sainte-Anne-des-Monts', 49.13, -66.49], ['Sainte-Foy', 46.77, -71.29], ['Sainte-Marie', 46.44, -71.01],
    ['Sainte-Thérèse', 45.64, -73.84], ['Salaberry-de-Valleyfield', 45.25, -74.13], ['Senneterre', 48.39, -77.24], ['Sept-Îles', 50.22, -66.38], ['Shawinigan', 46.57, -72.75],
    ['Sherbrooke', 45.40, -71.89], ['Sorel-Tracy', 46.04, -73.11], ['Terrebonne', 45.70, -73.65], ['Thetford Mines', 46.10, -71.30], ['Trois-Pistoles', 48.12, -69.18],
    ['Trois-Rivières', 46.35, -72.55], ['Val-d’Or', 48.10, -77.80], ['Vaudreuil-Dorion', 45.40, -74.03], ['Verdun', 45.46, -73.57], ['Victoriaville', 46.05, -71.96],
    ['Ville-Marie', 47.33, -79.43], ['Windsor', 45.57, -72.00],
  ]),
  ...list('ON', [['Ottawa', 45.42, -75.70], ['Cornwall', 45.02, -74.73], ['Hawkesbury', 45.61, -74.61], ['Toronto', 43.65, -79.38], ['Sudbury', 46.49, -80.99]]),
  ...list('NB', [['Moncton', 46.09, -64.77], ['Edmundston', 47.37, -68.33], ['Campbellton', 48.00, -66.67], ['Bathurst', 47.62, -65.65]]),
];

const keyOf = (text: string): string => plain(text).replace(/[^a-z0-9]+/g, ' ').trim().replace(/\bste\b/g, 'sainte').replace(/\bst\b/g, 'saint');

const BY_PLACE = new Map(CITIES.map((c) => [`${c.province}:${keyOf(c.name)}`, c]));
const BY_NAME = new Map(CITIES.map((c) => [keyOf(c.name), c]));
/** Les villes qu'on cherche dans le nom d'une station, les plus longues d'abord. « Québec » désigne trop souvent la province. */
const IN_NAMES = CITIES.filter((c) => c.province === 'QC' && c.name !== 'Québec').map((c) => ({ city: c, key: keyOf(c.name) })).sort((a, b) => b.key.length - a.key.length);

/** Les villes proposées au membre, en ordre alphabétique. */
export const CITY_NAMES: string[] = CITIES.map((c) => c.name).sort((a, b) => a.localeCompare(b, 'fr'));

export const cityNamed = (name: unknown): City | null => BY_NAME.get(keyOf(String(name ?? '').slice(0, 60))) ?? null;

export interface Placed { name: string; province?: string | null; city?: string | null; latitude?: number | null; longitude?: number | null; band: string; popularity: number }

export function positionOf(s: Placed): { lat: number; lon: number } | null {
  const official = s.city ? BY_PLACE.get(`${s.province}:${keyOf(s.city)}`) : undefined;
  if (official) return official;
  // Des coordonnées hors du Canada sont une erreur de saisie dans la base communautaire.
  if (s.latitude != null && s.longitude != null && s.latitude > 41 && s.latitude < 84 && s.longitude > -142 && s.longitude < -52) return { lat: s.latitude, lon: s.longitude };
  if (s.province && s.province !== 'QC') return null;
  const name = ` ${keyOf(s.name)} `;
  return IN_NAMES.find((c) => name.includes(` ${c.key} `))?.city ?? null;
}

export function kilometres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

/** Les cercles autour du membre ; au-delà du dernier, on ne capte plus la station : elle est classée avec celles dont on ignore le lieu. */
const RINGS = [40, 100, 200];

/** Par cercle de distance ; au-delà, la province du membre d'abord. Puis les vraies antennes (FM, AM) avant Internet, et les plus écoutées. */
export function nearestFirst<T extends Placed>(stations: T[], home: City): T[] {
  const ring = (s: T): number => {
    const at = positionOf(s);
    const found = at ? RINGS.findIndex((max) => kilometres(home, at) <= max) : -1;
    return found < 0 ? RINGS.length : found;
  };
  return stations
    .map((s) => { const r = ring(s); return { s, ring: r, away: r === RINGS.length && s.province !== home.province ? 1 : 0, web: s.band === 'web' ? 1 : 0 }; })
    .sort((a, b) => a.ring - b.ring || a.away - b.away || a.web - b.web || b.s.popularity - a.s.popularity || a.s.name.localeCompare(b.s.name, 'fr'))
    .map((x) => x.s);
}

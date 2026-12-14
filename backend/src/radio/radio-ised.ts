/**
 * Les fréquences officielles du Canada : la base de radiodiffusion d'Innovation, Sciences et Développement économique (un ZIP de fichiers dBASE).
 * On y retrouve une station par son indicatif (« CKOI-FM », « CJAD ») écrit dans son nom.
 */
import { inflateRawSync } from 'zlib';
import { CleanStation, PROVINCES } from './radio-clean';
import { callSignInUrl } from './radio-local';

export const ISED_URL = 'https://www.ic.gc.ca/engineering/BC_DBF_FILES/baserad.zip';

export interface OfficialStation { callSign: string; band: 'fm' | 'am'; frequency: number; city: string; province: string; live: boolean }

/** Un fichier d'un ZIP, lu depuis la mémoire (méthodes « tel quel » et « deflate »). */
export function zipEntry(zip: Buffer, name: string): Buffer | null {
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) if (zip.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) return null;
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20);
    const nameLen = zip.readUInt16LE(at + 28), extra = zip.readUInt16LE(at + 30), comment = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    if (zip.toString('latin1', at + 46, at + 46 + nameLen).toLowerCase() === name.toLowerCase()) {
      const data = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(data, data + size);
      if (method === 0) return body;
      return method === 8 ? inflateRawSync(body, { maxOutputLength: 64 * 1024 * 1024 }) : null;
    }
    at += 46 + nameLen + extra + comment;
  }
  return null;
}

/** Les lignes d'un fichier dBASE III (accents en Windows-1252, lignes supprimées ignorées). */
export function dbfRows(dbf: Buffer): Record<string, string>[] {
  const count = dbf.readUInt32LE(4), header = dbf.readUInt16LE(8), size = dbf.readUInt16LE(10);
  const fields: [string, number][] = [];
  for (let p = 32; p < header - 1 && dbf[p] !== 0x0d; p += 32) fields.push([dbf.toString('latin1', p, p + 11).split('\0')[0], dbf[p + 16]]);
  const rows: Record<string, string>[] = [];
  for (let k = 0; k < count; k++) {
    let at = header + k * size;
    if (at + size > dbf.length) break;
    if (dbf[at] === 0x2a) continue;
    at += 1;
    const row: Record<string, string> = {};
    for (const [name, len] of fields) { row[name] = dbf.toString('latin1', at, at + len).trim(); at += len; }
    rows.push(row);
  }
  return rows;
}

/** Les stations canadiennes en ondes (ou autorisées), par indicatif. Les antennes auxiliaires et les fréquences réservées sont ignorées. */
export function officialStations(zip: Buffer): Map<string, OfficialStation> {
  const out = new Map<string, OfficialStation>();
  for (const [file, band, onAir] of [['fmstatio.dbf', 'fm', 'OP'], ['amstatio.dbf', 'am', 'O']] as const) {
    const data = zipEntry(zip, file);
    if (!data) throw new Error(`${file} absent de la base officielle`);
    for (const r of dbfRows(data)) {
      const callSign = (r.CALL_SIGN ?? '').toUpperCase();
      const frequency = Number(r.FREQUENCY);
      if (!PROVINCES[r.PROVINCE] || !frequency || !/^[A-Z0-9]{3,6}(-\d{1,2})?(-FM)?(-\d{1,2})?$/.test(callSign)) continue;
      const live = r.BANNER === onAir;
      if (!live && !['AU', 'UC', 'P'].includes(r.BANNER)) continue;
      const known = out.get(callSign);
      if (!known || (live && !known.live)) out.set(callSign, { callSign, band, frequency, city: (r.CITY ?? '').slice(0, 60), province: r.PROVINCE, live });
    }
  }
  return out;
}

const CALL_SIGN = /(?<![\p{L}\p{N}])(C[BFGHIJKMVY][A-Z]{1,2}(?:-\d{1,2})?(?:-FM)?(?:-\d{1,2})?|VF\d{4}|VO[A-Z]{2}(?:-FM)?)(?![\p{L}\p{N}])/gu;

/**
 * Complète la fiche d'une station canadienne avec sa fréquence et sa ville officielles. Seul un indicatif écrit en majuscules dans le nom compte :
 * « chill » ou « City » ne sont pas des indicatifs. Un nom qui annonce une autre fréquence, ou une station d'une autre province, n'est pas rapproché d'un homonyme.
 */
export function withOfficial(s: CleanStation, official: Map<string, OfficialStation>): CleanStation {
  if (s.countryCode !== 'CA') return s;
  const inUrl = callSignInUrl(s.url);
  for (const token of [...[...s.name.matchAll(CALL_SIGN)].map((m) => m[1]), ...(inUrl ? [inUrl] : [])]) {
    const bare = token.replace(/-FM/, '');
    const fm = official.get(token.includes('-FM') ? token : `${bare}-FM`);
    const am = token.includes('-FM') ? undefined : official.get(token);
    const here = [fm, am].map((x) => (x && (!s.province || x.province === s.province) ? x : undefined));
    const found = here.find((x) => x && s.frequency != null && Math.abs(x.frequency - s.frequency) < 0.05)
      ?? (s.frequency == null ? (here[1] && !/\bFM\b/.test(s.name) ? here[1] : here[0] ?? here[1]) : undefined);
    if (!found) continue;
    return { ...s, band: found.band, frequency: found.frequency, callSign: found.callSign, city: found.city || s.city, province: found.province };
  }
  return s;
}

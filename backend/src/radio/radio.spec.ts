import { missingLooks } from './radio-logos';
import { deflateRawSync } from 'zlib';
import { cleanStation, dedupe, frequencyFromName, genresOf, safeUrl, urlKey, RawStation } from './radio-clean';
import { cityNamed, nearestFirst, positionOf, Placed } from './radio-near';
import { LOCAL_STATIONS, callSignInUrl } from './radio-local';
import { officialStations, withOfficial, zipEntry } from './radio-ised';
import { patchOf, radioWhere, RadioService } from './radio.service';
import { RadioSyncService, scopeOf } from './radio-sync.service';

const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const raw = (n: number, over: Partial<RawStation> = {}): RawStation => ({
  stationuuid: uuid(n), name: `Station ${n}`, url: `https://stream${n}.example.com/live`, countrycode: 'CA', iso_3166_2: 'CA-QC', tags: 'pop', lastcheckok: 1, votes: n, ...over,
});

/** Un petit ZIP contenant des fichiers dBASE, comme celui de la base officielle. */
function dbf(rows: Record<string, string>[]): Buffer {
  const fields: [string, number][] = [['PROVINCE', 2], ['CITY', 20], ['CALL_SIGN', 12], ['FREQUENCY', 7], ['BANNER', 2]];
  const size = 1 + fields.reduce((n, [, l]) => n + l, 0);
  const header = Buffer.alloc(32 + 32 * fields.length + 1);
  header[0] = 3; header.writeUInt32LE(rows.length, 4); header.writeUInt16LE(header.length, 8); header.writeUInt16LE(size, 10);
  fields.forEach(([name, len], i) => { header.write(name, 32 + 32 * i, 'latin1'); header[32 + 32 * i + 16] = len; });
  header[header.length - 1] = 0x0d;
  const body = rows.map((r) => ' ' + fields.map(([f, l]) => (r[f] ?? '').padEnd(l).slice(0, l)).join(''));
  return Buffer.concat([header, Buffer.from(body.join(''), 'latin1')]);
}

function zip(files: Record<string, Buffer>): Buffer {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const packed = deflateRawSync(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt16LE(name.length, 26); local.write(name, 30);
    const entry = Buffer.alloc(46 + name.length);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(at, 42); entry.write(name, 46);
    locals.push(local, packed); central.push(entry); at += local.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, dir, end]);
}

const OFFICIAL = zip({
  'fmstatio.dbf': dbf([
    { PROVINCE: 'QC', CITY: 'Verdun', CALL_SIGN: 'CKOI-FM', FREQUENCY: '96.90', BANNER: 'OP' },
    { PROVINCE: 'QC', CITY: 'Québec', CALL_SIGN: 'CHOI-FM', FREQUENCY: '98.10', BANNER: 'OP' },
    { PROVINCE: 'NY', CITY: 'Albany', CALL_SIGN: 'WXYZ-FM', FREQUENCY: '99.10', BANNER: 'OP' },
    { PROVINCE: 'QC', CITY: 'Nulle part', CALL_SIGN: 'CZZZ-FM', FREQUENCY: '90.10', BANNER: 'AL' },
  ]),
  'amstatio.dbf': dbf([{ PROVINCE: 'QC', CITY: 'Montréal', CALL_SIGN: 'CJAD', FREQUENCY: '800.00', BANNER: 'O' }]),
});

describe('nettoyage des stations', () => {
  it('n’accepte que des adresses web publiques', () => {
    for (const bad of ['file:///sdcard/x', 'rtsp://a.example.com/x', 'http://localhost/a', 'http://192.168.1.5/a', 'http://2130706433/', 'http://[::1]/', 'http://nas/a', 'http://box.local/a', 'http://moi:secret@a.example.com/', 'https://a.example.com/a b']) {
      expect(safeUrl(bad)).toBeNull();
    }
    expect(safeUrl('http://stream.example.com:8000/;')).toBe('http://stream.example.com:8000/;');
    expect(safeUrl('http://stream.example.com/', true)).toBeNull();
    expect(urlKey('http://Stream.example.com/live/')).toBe(urlKey('https://stream.example.com/live'));
  });

  it('lit la fréquence dans le nom', () => {
    expect(frequencyFromName('CKOI 96,9')).toEqual({ band: 'fm', frequency: 96.9 });
    expect(frequencyFromName('Radio FM 105.7 Montréal')).toEqual({ band: 'fm', frequency: 105.7 });
    expect(frequencyFromName('CJAD 800 AM')).toEqual({ band: 'am', frequency: 800 });
    expect(frequencyFromName('AM 1010')).toEqual({ band: 'am', frequency: 1010 });
    expect(frequencyFromName('Top 100 hits')).toBeNull();
    expect(frequencyFromName('Version 2.0')).toBeNull();
  });

  it('range les étiquettes libres dans des genres en français', () => {
    expect(genresOf('classic rock,rock')).toEqual(['Rock']);
    expect(genresOf('news,talk,public radio')).toEqual(['Parlé', 'Nouvelles']);
    expect(genresOf('', 'Jazz Café')).toEqual(['Jazz']);
  });

  it('garde les radios Internet sans fréquence, écarte les stations en panne et les doublons', () => {
    expect(cleanStation(raw(1))).toMatchObject({ band: 'web', frequency: null, province: 'QC', genres: ['Pop'] });
    expect(cleanStation(raw(2, { lastcheckok: 0 }))).toBeNull();
    expect(cleanStation(raw(3, { url: 'file:///etc/passwd' }))).toBeNull();
    const a = cleanStation(raw(4, { url: 'http://x.example.com/s', votes: 1 }))!;
    const b = cleanStation(raw(5, { url: 'https://x.example.com/s', votes: 1 }))!;
    expect(dedupe([a, b]).map((s) => s.id)).toEqual([uuid(5)]);
  });
});

describe('fréquences officielles', () => {
  const official = officialStations(OFFICIAL);

  it('lit la base : stations canadiennes en ondes seulement', () => {
    expect([...official.keys()].sort()).toEqual(['CHOI-FM', 'CJAD', 'CKOI-FM']);
    expect(official.get('CJAD')).toMatchObject({ band: 'am', frequency: 800, city: 'Montréal' });
    expect(zipEntry(OFFICIAL, 'absent.dbf')).toBeNull();
  });

  it('complète une station par son indicatif en majuscules', () => {
    const of = (name: string, over: Partial<RawStation> = {}) => withOfficial(cleanStation(raw(1, { name, ...over }))!, official);
    expect(of('CKOI')).toMatchObject({ band: 'fm', frequency: 96.9, callSign: 'CKOI-FM', city: 'Verdun' });
    expect(of('CJAD Montreal')).toMatchObject({ band: 'am', frequency: 800 });
    expect(of('Choi Radio').callSign).toBeNull();
    expect(of('CKOI', { countrycode: 'FR' }).callSign).toBeNull();
    expect(of('CKOI 88,5').callSign).toBeNull();
    expect(of('CKOI Gaelic College', { iso_3166_2: 'CA-NS' }).callSign).toBeNull();
  });
});

// ------------------------------------------------------------------ fausse base en mémoire

function fakeDb() {
  const rows = new Map<string, any>();
  const match = (r: any, where: any = {}): boolean => Object.entries(where).every(([k, v]: [string, any]) => {
    if (v && typeof v === 'object' && 'in' in v) return v.in.includes(r[k]);
    if (v && typeof v === 'object' && 'has' in v) return r[k].includes(v.has);
    return r[k] === v;
  });
  const fill = (d: any) => ({ manual: false, offline: false, hidden: false, ...d });
  const radioStation = {
    findMany: async ({ where }: any) => [...rows.values()].filter((r) => match(r, where)).map((r) => ({ ...r })),
    findUnique: async ({ where }: any) => rows.get(where.id) ?? null,
    createMany: async ({ data }: any) => { data.forEach((d: any) => rows.set(d.id, fill(d))); return { count: data.length }; },
    create: async ({ data }: any) => { rows.set(data.id, fill(data)); return rows.get(data.id); },
    update: async ({ where, data }: any) => { Object.assign(rows.get(where.id), data); return rows.get(where.id); },
    updateMany: async ({ where, data }: any) => { const hit = [...rows.values()].filter((r) => match(r, where)); hit.forEach((r) => Object.assign(r, data)); return { count: hit.length }; },
  };
  return { rows, prisma: { radioStation, $transaction: (list: Promise<any>[]) => Promise.all(list) } as any };
}

describe('mise à jour et corrections', () => {
  let stations: RawStation[];
  const settings = { get: async () => null, set: async () => undefined } as any;
  const realFetch = global.fetch;
  beforeEach(() => {
    global.fetch = (async (url: string) => {
      if (String(url).includes('baserad')) return { ok: true, arrayBuffer: async () => OFFICIAL };
      const byId = /byuuid\/([0-9a-f-]+)/.exec(String(url))?.[1];
      return { ok: true, json: async () => (byId ? stations.filter((s) => s.stationuuid === byId) : stations) };
    }) as any;
  });
  afterAll(() => { global.fetch = realFetch; });

  const setup = () => {
    const db = fakeDb();
    const sync = new RadioSyncService(db.prisma, settings);
    const radio = new RadioService(db.prisma, {} as any, sync);
    return { ...db, sync, radio };
  };

  it('ajoute, met à jour et met de côté, sans jamais écraser une correction', async () => {
    const { rows, sync, radio } = setup();
    stations = [raw(1, { name: 'CKOI' }), raw(2), raw(3)];
    expect(await sync.run({ kind: 'all' })).toMatchObject({ added: 3, updated: 0, offline: 0, official: true, error: null });
    expect(rows.get(uuid(1))).toMatchObject({ frequency: 96.9, callSign: 'CKOI-FM' });

    await radio.edit(uuid(2), { name: 'Mon nom', frequency: '101,5', band: 'fm', hidden: true });
    expect(rows.get(uuid(2))).toMatchObject({ name: 'Mon nom', frequency: 101.5, hidden: true, locked: ['name', 'band', 'frequency'] });
    expect(rows.get(uuid(2)).search).toContain('mon nom');

    stations = [raw(1, { name: 'CKOI' }), raw(2, { name: 'Autre nom', bitrate: 128 })];
    expect(await sync.run({ kind: 'all' })).toMatchObject({ updated: 1, offline: 1, error: null });
    expect(rows.get(uuid(2))).toMatchObject({ name: 'Mon nom', frequency: 101.5, bitrate: 128, hidden: true });
    expect(rows.get(uuid(3)).offline).toBe(true);

    await radio.reset(uuid(2), ['name']);
    expect(rows.get(uuid(2))).toMatchObject({ name: 'Autre nom', frequency: 101.5, locked: ['band', 'frequency'] });
  });

  it('met à jour une seule station, sans toucher aux autres', async () => {
    const { rows, sync } = setup();
    stations = [raw(1), raw(2)];
    await sync.run({ kind: 'all' });
    stations = [raw(1, { bitrate: 64 }), raw(2, { bitrate: 64 })];
    expect((await sync.request(scopeOf('station', uuid(1)))).result).toMatchObject({ updated: 1, offline: 0 });
    expect(rows.get(uuid(1)).bitrate).toBe(64);
    expect(rows.get(uuid(2)).bitrate).toBe(0);
  });

  it('une section ne retire pas une station qui a seulement changé de genre', async () => {
    const { rows, sync } = setup();
    stations = [raw(1, { tags: 'jazz' }), raw(2, { tags: 'jazz' })];
    await sync.run({ kind: 'all' });
    stations = [raw(1, { tags: 'jazz' }), raw(2, { tags: 'rock' })];
    expect(await sync.run({ kind: 'genre', value: 'Jazz' })).toMatchObject({ offline: 0, updated: 1 });
    expect(rows.get(uuid(2)).genres).toEqual(['Rock']);
  });

  it('refuse une réponse incomplète, et ne retire jamais une station ajoutée à la main', async () => {
    const { rows, sync, radio } = setup();
    stations = [raw(1), raw(2), raw(3), raw(4)];
    await sync.run({ kind: 'all' });
    const { id } = await radio.create({ name: 'Radio maison', url: 'https://maison.example.com/a' });
    stations = [raw(1)];
    expect((await sync.run({ kind: 'all' })).error).toContain('incomplète');
    expect(rows.get(uuid(2)).offline).toBe(false);
    stations = [raw(1), raw(2), raw(3)];
    await sync.run({ kind: 'all' });
    expect(rows.get(id).offline).toBe(false);
  });
});

describe('demandes de l’équipe et filtres', () => {
  it('valide les corrections', () => {
    expect(() => patchOf({ url: 'file:///x' })).toThrow('Adresse du flux');
    expect(() => patchOf({ logo: 'http://a.example.com/l.png' })).toThrow('https');
    expect(() => patchOf({ name: '   ' })).toThrow('obligatoire');
    expect(patchOf({ countryCode: 'ca', genres: 'Rock, Inventé', frequency: '', logo: '' })).toEqual({ countryCode: 'CA', genres: ['Rock'], frequency: null, logo: null });
  });

  it('construit les filtres (bande, province, mots sans accents)', () => {
    expect(radioWhere({ band: 'am', province: 'qc', q: 'Été Rock' })).toEqual({ countryCode: 'CA', province: 'QC', band: 'am', AND: [{ search: { contains: 'ete' } }, { search: { contains: 'rock' } }] });
    expect(radioWhere({ band: 'xx', country: 'zzz', genre: 'Inventé' })).toEqual({});
    expect(() => scopeOf('genre', 'Inventé')).toThrow();
    expect(scopeOf('province', 'qc')).toEqual({ kind: 'province', value: 'QC' });
  });
});

describe('radios près de chez moi', () => {
  const at = (name: string, over: Partial<Placed> = {}): Placed => ({ name, province: 'QC', city: null, band: 'fm', popularity: 1, ...over });

  it('trouve le lieu par la ville officielle, les coordonnées, puis le nom', () => {
    expect(positionOf(at('CKOI', { city: 'Verdun', latitude: 48.4, longitude: -68.5 }))).toMatchObject({ name: 'Verdun' });
    expect(positionOf(at('Web', { latitude: 48.45, longitude: -68.52 }))).toEqual({ lat: 48.45, lon: -68.52 });
    expect(positionOf(at('Rouge FM St-Hyacinthe', { latitude: 2, longitude: 3 }))).toMatchObject({ name: 'Saint-Hyacinthe' });
    expect(positionOf(at('Radio Québec Rock'))).toBeNull();
    expect(positionOf(at('Alma', { province: 'ON' }))).toBeNull();
  });

  it('classe les proches d’abord, les antennes avant Internet, puis les plus écoutées', () => {
    const list = [
      at('Loin et très écoutée', { city: 'Gaspé', popularity: 900 }),
      at('Sans lieu', { popularity: 500 }),
      at('Autre province', { province: 'BC', popularity: 9999 }),
      at('Internet d’ici', { city: 'Sherbrooke', band: 'web', popularity: 800 }),
      at('Petite d’ici', { city: 'Sherbrooke', popularity: 2 }),
      at('Grosse d’ici', { city: 'Magog', popularity: 50 }),
      at('Pas loin', { city: 'Drummondville', popularity: 700 }),
    ];
    expect(nearestFirst(list, cityNamed('sherbrooke')!).map((s) => s.name))
      .toEqual(['Grosse d’ici', 'Petite d’ici', 'Internet d’ici', 'Pas loin', 'Loin et très écoutée', 'Sans lieu', 'Autre province']);
    expect(cityNamed('Nulle part')).toBeNull();
  });

  it('garde les coordonnées plausibles de la base', () => {
    expect(cleanStation(raw(1, { geo_lat: 45.40123456, geo_long: -71.89 }))).toMatchObject({ latitude: 45.401, longitude: -71.89 });
    expect(cleanStation(raw(1, { geo_lat: 0, geo_long: 0 }))).not.toHaveProperty('latitude');
    expect(cleanStation(raw(1))).not.toHaveProperty('latitude');
  });
});

describe('stations d’ici absentes de la base', () => {
  it('sont ajoutées une seule fois, et ne reviennent pas une fois effacées', async () => {
    const db = fakeDb();
    const store: Record<string, any> = {};
    const sync = new RadioSyncService(db.prisma, { get: async (k: string) => store[k] ?? null, set: async (k: string, v: any) => { store[k] = v; } } as any);
    expect(await sync.seedLocal()).toBe(LOCAL_STATIONS.length);
    const estrie = [...db.rows.values()].find((r: any) => r.callSign === 'CIMO-FM');
    expect(estrie).toMatchObject({ name: 'Énergie 106,1 Estrie', province: 'QC', city: 'Sherbrooke', band: 'fm', frequency: 106.1, manual: true });
    expect(estrie.search).toContain('energie');
    expect(new Set(LOCAL_STATIONS.map((s) => s.callSign)).size).toBe(LOCAL_STATIONS.length);
    expect(new Set(LOCAL_STATIONS.map((s) => urlKey(s.url))).size).toBe(LOCAL_STATIONS.length);
    // Chaque ville est connue du tri « près de chez moi ».
    expect(LOCAL_STATIONS.filter((s) => !cityNamed(s.city)).map((s) => s.city)).toEqual([]);
    db.rows.delete(estrie.id);
    expect(await sync.seedLocal()).toBe(0);
    expect(db.rows.size).toBe(LOCAL_STATIONS.length - 1);
  });

  it('n’ajoute pas celles que le répertoire a déjà', async () => {
    const db = fakeDb();
    const sync = new RadioSyncService(db.prisma, { get: async () => null, set: async () => undefined } as any);
    for (const [id, name, url] of [
      ['a', 'CKOI Montréal', 'https://playerservices.streamtheworld.com/api/livestream-redirect/CKOIFMAAC_SC.aac'],
      ['b', 'Plaisir', 'https://26313.live.streamtheworld.com/CFDA_FM_SC'],
      ['c', 'WKND', 'https://stream-cjec-rr01.leclerccom.com/cjec.mp3'],
      ['d', 'CHOX 97.5 FM', 'https://example.com/autre'],
    ]) await db.prisma.radioStation.create({ data: { id, name, url, urlKey: urlKey(url), countryCode: 'CA', manual: false, offline: false } });
    expect(await sync.seedLocal()).toBe(LOCAL_STATIONS.length - 4);
  });

  it('classe au Québec une station sans province qui nomme sa ville, ou dont le flux donne l’indicatif', () => {
    expect(cleanStation(raw(1, { name: 'CKOI Montréal', iso_3166_2: null, state: '' }))?.province).toBe('QC');
    expect(cleanStation(raw(1, { name: 'Vancouver Hits', iso_3166_2: null, state: '' }))?.province).toBeNull();
    expect(callSignInUrl('https://playerservices.streamtheworld.com/api/livestream-redirect/CFOMFMAAC_SC')).toBe('CFOM-FM');
    expect(callSignInUrl('https://stream-cjec-rr01.leclerccom.com/cjec.mp3')).toBe('CJEC-FM');
    expect(callSignInUrl('https://stream1.example.com/live.mp3')).toBeNull();
  });
});

describe('images des stations', () => {
  it('complète les fiches vides, renomme les anciennes et respecte les corrections de l’équipe', async () => {
    const db = fakeDb();
    const sync = new RadioSyncService(db.prisma, { get: async () => null, set: async () => undefined } as any);
    const add = (data: any) => db.prisma.radioStation.create({ data: { countryCode: 'CA', locked: [], manual: false, logo: null, homepage: null, genres: [], languages: [], url: 'https://example.com/' + data.id, ...data } });
    await add({ id: 'a', name: 'CKOI Montréal' });
    await add({ id: 'b', name: 'Énergie 92,1 Drummondville', callSign: 'CJDM-FM', manual: true });
    await add({ id: 'c', name: 'Nom choisi par l’équipe', callSign: 'CIKI-FM', manual: true, logo: 'https://example.com/a.png', locked: ['logo'] });
    await add({ id: 'd', name: 'Labgate Pop Rock', homepage: 'https://labgateradio.com/' });
    await add({ id: 'e', name: 'Station inconnue' });
    expect(await sync.dressStations()).toBe(4);
    expect(db.rows.get('a').logo).toContain('Ckoi');
    expect(db.rows.get('b').name).toBe('O 92,1 Drummondville');
    expect(db.rows.get('c')).toMatchObject({ name: 'Nom choisi par l’équipe', logo: 'https://example.com/a.png' });
    expect(db.rows.get('d').logo).toContain('labgateradio');
    expect(db.rows.get('e').logo).toBeNull();
    expect(await sync.dressStations()).toBe(0);
  });

  it('en a une pour chaque station ajoutée', () => {
    const bare = LOCAL_STATIONS.filter((s) => !missingLooks({ countryCode: 'CA', callSign: s.callSign }).logo).map((s) => s.callSign);
    expect(bare).toEqual([]);
  });
});


describe('compteurs des filtres', () => {
  it('compte par bande et par genre, chaque compteur ignorant son propre filtre', async () => {
    const db = fakeDb();
    const add = (id: string, band: string, genres: string[]) => db.prisma.radioStation.create({ data: { id, band, genres, countryCode: 'CA', province: 'QC' } });
    await add('a', 'fm', ['Pop']);
    await add('b', 'fm', ['Rock', 'Pop']);
    await add('c', 'am', ['Parlé']);
    await add('d', 'web', ['Rock']);
    const service = new RadioService(db.prisma, { assertAccess: async () => undefined } as any, {} as any);
    const viewer = { userId: 'u', accountId: 'u' } as any;
    const all = await service.list(viewer, { province: 'QC' });
    expect(all.facets).toEqual({ count: 4, bands: { fm: 2, am: 1, web: 1 }, allBands: 4, genres: { Pop: 2, Rock: 2, 'Parlé': 1 }, allGenres: 4 });
    const fm = await service.list(viewer, { province: 'QC', band: 'fm', genre: 'Rock' });
    expect(fm.facets).toMatchObject({ count: 1, bands: { fm: 1, web: 1 }, allBands: 2, genres: { Pop: 2, Rock: 1 }, allGenres: 2 });
    expect((await service.list(viewer, { province: 'QC', page: '2' })).facets).toBeUndefined();
  });
});

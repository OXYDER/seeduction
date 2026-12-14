import { ListeningService, mix } from './listening.service';
import { MAX_FAILURES, PodcastSyncService } from './podcast-sync.service';
import { popularPodcasts } from './popularity';
import { PodcastsService } from './podcasts.service';
import { PodcastIndexService } from './podcast-index.service';
import { categoriesOf, knownHost, parseFeed, plainText, podcastId, quebecOf, seconds, showOf, showOfApple, inList, parseList } from './podcast-clean';
import { QC_LIST } from './qc-list';

jest.mock('../importer/net-guard', () => ({ assertPublicHost: jest.fn(async () => {}) }));

// ------------------------------------------------------------------ fausse base

function matches(row: any, where: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, cond]: [string, any]) => {
    if (key === 'OR') return cond.some((c: any) => matches(row, c));
    if (key === 'AND') return cond.every((c: any) => matches(row, c));
    if (key.includes('_')) return matches(row, cond);
    const value = row[key] ?? null;
    if (cond === null || typeof cond !== 'object' || cond instanceof Date) return value === cond;
    if ('in' in cond) return cond.in.includes(value);
    if ('not' in cond) return value !== cond.not;
    if ('gt' in cond) return value !== null && value > cond.gt;
    if ('contains' in cond) return String(value).includes(cond.contains);
    if ('has' in cond) return (value ?? []).includes(cond.has);
    if ('hasSome' in cond) return cond.hasSome.some((x: any) => (value ?? []).includes(x));
    if ('lt' in cond) return value !== null && value < cond.lt;
    throw new Error(`filtre non prévu : ${key}`);
  });
}

function table(defaults: () => any = () => ({})) {
  const rows: any[] = [];
  const writes = { n: 0 };
  return {
    rows,
    writes,
    findMany: jest.fn(async ({ where, orderBy, skip = 0, take }: any = {}) => {
      let out = rows.filter((r) => matches(r, where));
      const first = Array.isArray(orderBy) ? orderBy[0] : orderBy;
      if (first) {
        const [[k, v]]: any = Object.entries(first);
        const dir = (typeof v === 'string' ? v : v.sort) === 'desc' ? -1 : 1;
        out = [...out].sort((a, b) => ((a[k] ?? 0) > (b[k] ?? 0) ? dir : (a[k] ?? 0) < (b[k] ?? 0) ? -dir : 0));
      }
      return out.slice(skip, take ? skip + take : undefined).map((r) => ({ ...r }));
    }),
    findFirst: jest.fn(async ({ where }: any) => rows.find((r) => matches(r, where)) ?? null),
    findUnique: jest.fn(async ({ where }: any) => { const r = rows.find((x) => matches(x, where)); return r ? { ...r } : null; }),
    count: jest.fn(async ({ where }: any = {}) => rows.filter((r) => matches(r, where)).length),
    create: jest.fn(async ({ data }: any) => { writes.n++; const row = { ...defaults(), ...data }; rows.push(row); return row; }),
    createMany: jest.fn(async ({ data }: any) => { let count = 0; for (const d of data) if (d.id === undefined || !rows.some((r) => r.id === d.id)) { rows.push({ ...defaults(), ...d }); count++; writes.n++; } return { count }; }),
    update: jest.fn(async ({ where, data }: any) => { writes.n++; const r = rows.find((x) => matches(x, where)); Object.assign(r, data); return r; }),
    upsert: jest.fn(async ({ where, create, update }: any) => { const r = rows.find((x) => matches(x, where)); if (r) return Object.assign(r, update); const row = { ...create }; rows.push(row); return row; }),
    delete: jest.fn(async ({ where }: any) => { rows.splice(rows.findIndex((x) => matches(x, where)), 1); }),
    deleteMany: jest.fn(async ({ where }: any) => { for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], where)) rows.splice(i, 1); }),
    aggregate: jest.fn(async ({ where }: any) => {
      const out = rows.filter((r) => matches(r, where));
      return { _count: { _all: out.length }, _max: { publishedAt: out.length ? new Date(Math.max(...out.map((r) => +r.publishedAt))) : null } };
    }),
  };
}

const podcastDefaults = () => ({ hidden: false, offline: false, failures: 0, trusted: false, manual: false, locked: [], checkedAt: null, etag: null, lastModified: null, quebec: false, quebecWhy: null, piId: null, episodeCount: 0, lastEpisodeAt: null, categories: [], chartOnly: false });

const feedXml = (episodes: { guid: string; title: string; type?: string; file?: string }[], extra = '') => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <image><title>Vignette</title><url>https://exemple.ca/i.png</url><link>https://exemple.ca/vignette</link></image>
  <title><![CDATA[Les Années lumière]]></title>
  <link>https://ici.radio-canada.ca/annees</link>
  <language>fr-CA</language>
  <itunes:author>Radio-Canada</itunes:author>
  <description>&lt;p&gt;La science &amp;amp; nous.&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;</description>
  <itunes:image href="https://exemple.ca/pochette.jpg"/>
  <itunes:category text="Science"/>${extra}
  ${episodes.map((e, i) => `<item><title>${e.title}</title><guid>${e.guid}</guid><pubDate>Fri, ${String(11 - i).padStart(2, '0')} Sep 2026 10:00:00 GMT</pubDate><enclosure url="https://cdn.exemple.ca/${e.file ?? `${e.guid}.mp3`}" type="${e.type ?? 'audio/mpeg'}" length="1"/><itunes:duration>1:00:05</itunes:duration></item>`).join('\n')}
</channel></rss>`;

const response = (body: string, init: { status?: number; headers?: Record<string, string> } = {}) => new Response(init.status === 304 ? null : body, { status: init.status ?? 200, headers: init.headers });

const FEED = 'https://feeds.feedburner.com/annees';

function world() {
  const prisma: any = { podcast: table(podcastDefaults), podcastEpisode: table(), podcastFavorite: table(), podcastEpisodeFavorite: table(), podcastProgress: table(), user: table(), podcastChart: table(), radioListen: table(), vodEpisodeFavorite: table(), radioFavorite: table(), radioStation: table(() => ({ hidden: false, offline: false, genres: [] })) };
  const store: Record<string, any> = {};
  const settings: any = { get: async (k: string) => store[k] ?? null, set: async (k: string, v: any) => { store[k] = v; } };
  const index = new PodcastIndexService(settings);
  const baladoQuebec: any = { discoverBatch: jest.fn(async () => ({ shows: [], scanned: 0, remaining: false })) };
  const sync = new PodcastSyncService(prisma, settings, index, baladoQuebec);
  sync.applePause = 0;
  const vod: any = { assertAccess: jest.fn(async () => {}) };
  const service = new PodcastsService(prisma, vod, sync, index);
  return { prisma, settings, store, index, sync, service, vod, baladoQuebec };
}

const viewer = { userId: 'u1', accountId: 'u1', username: 'a', role: 'USER', fam: false } as any;
const zero = () => ({ added: 0, episodes: 0, offline: 0, checked: 0 });
let answers: (url: string, init: any) => Response | Promise<Response>;

beforeAll(() => { process.env.JWT_SECRET = process.env.JWT_SECRET || 'essai-essai-essai-essai-essai-essai'; });
beforeEach(() => { jest.spyOn(global, 'fetch').mockImplementation(async (input: any, init: any) => answers(String(input), init)); });
afterEach(() => jest.restoreAllMocks());

// ------------------------------------------------------------------ mise au propre

describe('lecture d’un flux', () => {
  it('garde du texte simple, les bons champs et les épisodes avec leur durée', () => {
    const feed = parseFeed(feedXml([{ guid: 'a', title: 'Premier' }, { guid: 'b', title: 'En images', type: 'video/mp4', file: 'b.mp4' }]), 10)!;
    expect(feed).toMatchObject({ title: 'Les Années lumière', author: 'Radio-Canada', language: 'fr-ca', categories: ['Sciences'], image: 'https://exemple.ca/pochette.jpg', link: 'https://ici.radio-canada.ca/annees' });
    expect(feed.description).toBe('La science & nous.');
    expect(feed.episodes.map((e) => [e.title, e.video, e.duration])).toEqual([['Premier', false, 3605], ['En images', true, 3605]]);
  });

  it('écarte les fichiers inutilisables et les adresses internes, et refuse ce qui n’est pas un flux', () => {
    const feed = parseFeed(feedXml([{ guid: 'a', title: 'PDF', type: 'application/pdf', file: 'a.pdf' }]).replace('</channel>', '<item><title>Interne</title><pubDate>Fri, 11 Sep 2026 10:00:00 GMT</pubDate><enclosure url="http://192.168.0.2/x.mp3" type="audio/mpeg"/></item></channel>'), 10)!;
    expect(feed.episodes).toHaveLength(0);
    expect(parseFeed('<html><title>Erreur</title></html>', 10)).toBeNull();
  });

  it('durées, catégories, texte', () => {
    expect([seconds('45:10'), seconds('90'), seconds('abc'), seconds('')]).toEqual([2710, 90, null, null]);
    expect(categoriesOf(['News', 'Comedy', 'Daily News', 'Inconnu'])).toEqual(['Actualités', 'Humour']);
    expect(plainText('<p>Un</p><p>Deux&nbsp;!</p>', 100)).toBe('Un\nDeux !');
  });

  it('repère les balados d’ici sans prendre la France pour le Québec', () => {
    expect(quebecOf({ title: 'Moteur', author: 'Radio-Canada', language: 'fr-CA' })).toBe('producteur');
    expect(quebecOf({ title: 'Une balado faite au Québec', language: 'fr' })).toBe('indice');
    expect(quebecOf({ title: 'Voyage', description: 'Nous avons visité le Québec', language: 'fr' })).toBeNull();
    expect(quebecOf({ title: 'Magnetostatics', author: 'Magnetostatics Lab', language: 'en' })).toBeNull();
    expect(quebecOf({ title: 'X', feedUrl: 'https://baladoquebec.ca/x/rss' })).toBe('hebergeur');
  });

  it('hébergeurs connus et fiches inutilisables', () => {
    expect([knownHost(FEED), knownHost('https://www.omnycontent.com/a'), knownHost('https://feedburner.com.pirate.net/a')]).toEqual([true, true, false]);
    expect(showOf({ id: 3, title: 'T', url: 'https://a.ca/f', dead: 1 })).toBeNull();
    expect(showOf({ id: 3, title: 'T', url: 'http://localhost/f' })).toBeNull();
    expect(showOf({ id: 3, title: 'T', url: 'https://a.ca/f', categories: { '1': 'Comedy' } })?.categories).toEqual(['Humour']);
  });
});

// ------------------------------------------------------------------ mises à jour

describe('mise à jour d’un balado', () => {
  const seed = (w: ReturnType<typeof world>, over: any = {}) => {
    const row = { ...podcastDefaults(), id: podcastId(FEED), feedUrl: FEED, title: 'Ancien titre', search: '', ...over };
    w.prisma.podcast.rows.push(row);
    return row;
  };

  it('lit le flux, puis n’écrit plus rien de neuf quand il n’a pas changé', async () => {
    const w = world();
    const row = seed(w);
    const seen: any[] = [];
    answers = (_url, init) => { seen.push(init.headers['If-None-Match']); return init.headers['If-None-Match'] === 'v1' ? response('', { status: 304 }) : response(feedXml([{ guid: 'a', title: 'Un' }, { guid: 'b', title: 'Deux' }]), { headers: { etag: 'v1' } }); };
    const done = zero();
    await w.sync.refresh(row.id, done);
    expect(done.episodes).toBe(2);
    expect(w.prisma.podcast.rows[0]).toMatchObject({ title: 'Les Années lumière', quebec: true, quebecWhy: 'producteur', episodeCount: 2, etag: 'v1' });
    const written = w.prisma.podcastEpisode.writes.n;
    await w.sync.refresh(row.id, done);
    expect(seen).toEqual([undefined, 'v1']);
    expect(w.prisma.podcastEpisode.writes.n).toBe(written);
  });

  it('ne touche pas aux champs corrigés à la main', async () => {
    const w = world();
    const row = seed(w, { locked: ['title', 'quebec'] });
    answers = () => response(feedXml([{ guid: 'a', title: 'Un' }]));
    await w.sync.refresh(row.id, zero());
    expect(w.prisma.podcast.rows[0]).toMatchObject({ title: 'Ancien titre', author: 'Radio-Canada', quebec: false });
  });

  it('met de côté un lien mort après plusieurs échecs, sans l’effacer, et le reprend quand il répond', async () => {
    const w = world();
    const row = seed(w);
    answers = () => response('non', { status: 404 });
    for (let i = 0; i < MAX_FAILURES; i++) await w.sync.refresh(row.id, zero());
    expect(w.prisma.podcast.rows[0]).toMatchObject({ offline: true, failures: MAX_FAILURES });
    answers = () => response(feedXml([{ guid: 'a', title: 'Un' }]));
    await w.sync.refresh(row.id, zero());
    expect(w.prisma.podcast.rows[0]).toMatchObject({ offline: false, failures: 0 });
  });

  it('suit un flux déménagé', async () => {
    const w = world();
    const row = seed(w, { piId: 7 });
    await w.index['settings'].set('podcastIndex', await sealed(w));
    answers = (url) => (url.includes('/podcasts/byfeedid') ? response(JSON.stringify({ feed: { id: 7, url: 'https://rss.acast.com/neuf', dead: 0 } })) : response('non', { status: 410 }));
    await w.sync.refresh(row.id, zero());
    expect(w.prisma.podcast.rows[0]).toMatchObject({ feedUrl: 'https://rss.acast.com/neuf', failures: 1 });
  });

  it('ne se connecte pas à un hébergeur inconnu : il passe par Podcast Index', async () => {
    const w = world();
    const row = seed(w, { id: 'x', feedUrl: 'https://inconnu.example/flux', piId: 9 });
    await w.settings.set('podcastIndex', await sealed(w));
    const called: string[] = [];
    answers = (url) => { called.push(new URL(url).hostname); return response(JSON.stringify({ items: [{ guid: 'g', title: 'Par le répertoire', enclosureUrl: 'https://cdn.exemple.ca/g.mp3', enclosureType: 'audio/mpeg', datePublished: 1_780_000_000, duration: 60 }] })); };
    await w.sync.refresh(row.id, zero());
    expect(called).toEqual(['api.podcastindex.org']);
    expect(w.prisma.podcastEpisode.rows).toHaveLength(1);
  });

  it('refuse une redirection vers un hébergeur inconnu', async () => {
    const w = world();
    const row = seed(w);
    const called: string[] = [];
    answers = (url) => { called.push(new URL(url).hostname); return response('', { status: 302, headers: { location: 'https://ailleurs.example/f' } }); };
    await w.sync.refresh(row.id, zero());
    expect(called).toEqual(['feeds.feedburner.com']);
  });
});

/** Une clé d'essai, enregistrée comme le ferait Admin > Balados. */
async function sealed(w: ReturnType<typeof world>) {
  const before = answers;
  answers = () => response('{}');
  await w.index.save('cle-essai', 'secret-essai');
  answers = before;
  return w.store.podcastIndex;
}

describe('clé Podcast Index', () => {
  it('est vérifiée, signée et jamais gardée en clair', async () => {
    const w = world();
    let headers: any;
    answers = (_url, init) => { headers = init.headers; return response('{"feeds":[]}'); };
    await w.index.save(' cle-essai ', 'secret-essai');
    expect(headers['X-Auth-Key']).toBe('cle-essai');
    expect(headers.Authorization).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.stringify(w.store)).not.toContain('cle-essai');
    expect(JSON.stringify(w.store)).not.toContain('secret-essai');
    expect(await w.index.configured()).toBe(true);
    answers = () => response('', { status: 401 });
    await expect(w.index.save('a', 'b')).rejects.toThrow('refuse la clé');
  });
});

// ------------------------------------------------------------------ la liste d'ici

describe('liste des créateurs', () => {
  it('lit les lignes et ne ramasse pas les homonymes', () => {
    expect(parseList('# note\r\nVictoria Charlton\r\n\r\nDétours | CANADALAND\n')).toEqual([{ name: 'Victoria Charlton', author: null }, { name: 'Détours', author: 'CANADALAND' }]);
    const list = parseList(QC_LIST);
    expect(list.length).toBeGreaterThan(90);
    expect(new Set(list.map((e) => `${e.name}|${e.author}`)).size).toBe(list.length);
    const creator = { name: 'Victoria Charlton', author: null };
    expect(inList({ title: 'Over n Out', author: 'Victoria Charlton' }, creator)).toBe(true);
    expect(inList({ title: 'Post-Mortem avec Victoria Charlton', author: 'QUB radio et Studio SF' }, creator)).toBe(false);
    const paired = { name: 'Le vrai du faux - Le balado', author: 'Marie-Christine Proulx' };
    expect(inList({ title: 'Le vrai du faux - Le balado', author: 'Marie-Christine Proulx' }, paired)).toBe(true);
    expect(inList({ title: 'Le vrai du faux', author: 'RTL' }, paired)).toBe(false);
    expect(inList({ title: 'Ce n’est qu’une théorie', author: 'QUB radio' }, { name: "Ce n'est qu'une théorie", author: 'QUB radio' })).toBe(true);
    const alone = { name: 'Tout le monde s’haït', author: null };
    expect(inList({ title: "Tout le monde s'haït", author: 'X', language: 'fr-CA' }, alone)).toBe(true);
    expect(inList({ title: "Tout le monde s'haït", author: 'X', language: 'en' }, alone)).toBe(false);
  });

  it('ajoute les balados de la liste et les marque d’ici, sans contredire l’équipe', async () => {
    const w = world();
    const apple = (collectionId: number, collectionName: string, artistName: string) => ({ collectionId, collectionName, artistName, feedUrl: `https://rss.acast.com/${collectionId}`, genres: ['True Crime'] });
    answers = (url) => {
      if (url.includes('itunes.apple.com')) return response(JSON.stringify({ results: [apple(1, 'Over n Out', 'Victoria Charlton'), apple(2, 'Trip de bouffe', 'Victoria Charlton'), apple(3, 'Autre chose', 'Quelqu’un')] }));
      return response(feedXml([{ guid: 'a', title: 'Un' }]).replace('fr-CA', 'fr'));
    };
    await w.sync.store(showOfApple(apple(2, 'Trip de bouffe', 'Victoria Charlton'))!);
    expect(await w.sync.saveList('Victoria Charlton')).toEqual({ entries: 1, running: true });
    while (w.sync.running) await new Promise((r) => setTimeout(r, 5));
    expect(w.prisma.podcast.rows.map((r: any) => [r.itunesId, r.quebec, r.quebecWhy])).toEqual([[2, true, 'liste'], [1, true, 'liste']]);
    expect(await w.sync.last()).toMatchObject({ added: 1, error: null });
    // « Pas d'ici », tranché par l'équipe : la liste n'y revient pas.
    await w.service.edit(w.prisma.podcast.rows[0].id, { quebec: false });
    await w.sync.run({ kind: 'list' });
    expect(w.prisma.podcast.rows[0]).toMatchObject({ quebec: false });
    // Une liste déjà cherchée n'est pas relancée au démarrage.
    (global.fetch as jest.Mock).mockClear();
    await w.sync.listIfNew();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('reprend où elle s’est arrêtée quand Apple refuse', async () => {
    const w = world();
    w.store.podcastCreators = ['Nom Un', 'Nom Deux', 'Nom Trois', 'Nom Quatre', 'Nom Cinq', 'Nom Six'].join('\n');
    const asked: string[] = [];
    let refusing = true;
    answers = (url) => {
      const term = new URL(url).searchParams.get('term') ?? '';
      asked.push(term);
      return refusing && term !== 'Nom Un' ? response('', { status: 429 }) : response(JSON.stringify({ results: [] }));
    };
    expect((await w.sync.run({ kind: 'list' })).error).toContain('ligne 2 sur 6');
    expect(await w.sync.listState()).toEqual({ done: false, next: 1, total: 6 });
    refusing = false;
    asked.length = 0;
    await w.sync.listIfNew();
    expect(asked).toEqual(['Nom Deux', 'Nom Trois', 'Nom Quatre', 'Nom Cinq', 'Nom Six']);
    expect(await w.sync.listState()).toEqual({ done: true, next: 0, total: 6 });
  });
});

// ------------------------------------------------------------------ Seeduction TV et Admin

describe('répertoire', () => {
  it('découvre les balados d’ici seulement, sans doublon', async () => {
    const w = world();
    await w.settings.set('podcastIndex', await sealed(w));
    answers = (url) => {
      if (url.includes('/search/byterm')) return response(JSON.stringify({ feeds: [
        { id: 1, title: 'Les Années', author: 'Radio-Canada', url: FEED, language: 'fr-CA' },
        { id: 2, title: 'Paris', author: 'Quelqu’un', url: 'https://rss.acast.com/paris', language: 'fr' },
      ] }));
      if (url.includes('itunes.apple.com')) return response('{"results":[]}');
      return response(feedXml([{ guid: 'a', title: 'Un' }]));
    };
    const result = await w.sync.run({ kind: 'discover' });
    expect(result).toMatchObject({ added: 1, episodes: 1, error: null });
    expect(w.prisma.podcast.rows.map((r: any) => r.piId)).toEqual([1]);
  });

  it('complète avec Apple sans doubler ce qu’on a déjà', async () => {
    const w = world();
    await w.settings.set('podcastIndex', await sealed(w));
    const apple = (collectionId: number, collectionName: string, feedUrl: string) => ({ collectionId, collectionName, artistName: 'Radio-Canada', feedUrl, genres: ['News', 'Podcasts'] });
    answers = (url) => {
      if (url.includes('/search/byterm')) return response(JSON.stringify({ feeds: [{ id: 1, itunesId: 500, title: 'Les Années', author: 'Radio-Canada', url: FEED, language: 'fr-CA' }] }));
      if (url.includes('itunes.apple.com')) return response(JSON.stringify({ results: [
        apple(500, 'Les Années', 'https://rss.acast.com/autre-adresse'),
        apple(501, 'Nouveau chez Apple', 'https://rss.acast.com/nouveau'),
        apple(502, 'Chez un inconnu', 'https://inconnu.example/flux'),
      ] }));
      if (url.includes('/podcasts/byitunesid')) return response(JSON.stringify({ feed: { id: 77, title: 'Chez un inconnu', author: 'Radio-Canada', url: 'https://inconnu.example/flux', language: 'fr' } }));
      if (url.includes('/episodes/byfeedid')) return response('{"items":[]}');
      return response(feedXml([{ guid: 'a', title: 'Un' }]));
    };
    const result = await w.sync.run({ kind: 'discover' });
    expect(result).toMatchObject({ added: 3, error: null });
    expect(w.prisma.podcast.rows.map((r: any) => [r.itunesId, r.piId])).toEqual([[500, 1], [501, null], [502, 77]]);
    // Sans épisodes, le balado de l'hébergeur inconnu attend dans Admin : les membres ne le voient pas.
    expect((await w.service.list(viewer, {})).items.map((i: any) => i.id)).not.toContain(podcastId('https://inconnu.example/flux'));
    expect((await w.service.adminList({ state: 'empty' })).items.map((i: any) => i.piId)).toEqual([77]);
  });

  it('retire « d’ici » quand le flux n’est pas en français', async () => {
    expect(showOfApple({ collectionName: 'X', feedUrl: 'http://localhost/f' })).toBeNull();
    const w = world();
    const show = showOfApple({ collectionId: 9, collectionName: 'Magneto', artistName: 'Magneto', feedUrl: FEED })!;
    const { id } = await w.sync.store(show);
    expect(w.prisma.podcast.rows[0]).toMatchObject({ quebec: true, quebecWhy: 'producteur' });
    answers = () => response(feedXml([{ guid: 'a', title: 'One' }]).replace('fr-CA', 'en-us'));
    await w.sync.refresh(id, zero());
    expect(w.prisma.podcast.rows[0]).toMatchObject({ quebec: false, quebecWhy: null });
  });

  it('ajoute par l’adresse du flux, corrige, puis protège la correction', async () => {
    const w = world();
    answers = () => response(feedXml([{ guid: 'a', title: 'Un' }]));
    const made = await w.service.create({ feedUrl: 'https://chez-nous.example/flux' });
    expect(made).toMatchObject({ title: 'Les Années lumière', episodes: 1 });
    await w.service.edit(made.id, { title: 'Mon titre', quebec: false });
    await w.sync.refresh(made.id, zero(), true);
    expect(w.prisma.podcast.rows[0]).toMatchObject({ title: 'Mon titre', quebec: false, trusted: true, manual: true });
    await expect(w.service.create({ feedUrl: 'http://192.168.1.1/flux' })).rejects.toThrow('invalide');
  });

  it('favoris, reprise et refus sur un profil enfant', async () => {
    const w = world();
    answers = () => response(feedXml([{ guid: 'a', title: 'Un' }]));
    const made = await w.service.create({ feedUrl: FEED });
    await w.service.favorite(viewer, made.id, true);
    const page = await w.service.show(viewer, made.id);
    expect(page.favorite).toBe(true);
    const episode = page.episodes[0].id;
    await w.service.progress(viewer, episode, { position: 125, duration: 3605 });
    expect((await w.service.inProgress(viewer)).items).toMatchObject([{ id: episode, position: 125, show: { id: made.id } }]);
    await w.service.progress(viewer, episode, { position: 0, done: true });
    expect((await w.service.inProgress(viewer)).items).toEqual([]);
    w.prisma.user.rows.push({ id: 'enfant', parentId: 'u1', profilePerms: { kids: true } });
    await expect(w.service.home({ ...viewer, userId: 'enfant' })).rejects.toThrow('ne sont pas offerts');
    w.vod.assertAccess.mockRejectedValueOnce(new Error('pas donateur'));
    await expect(w.service.home(viewer)).rejects.toThrow('pas donateur');
  });
});

// ------------------------------------------------------------------ palmarès, accueil d’écoute, enchaînement

describe('pochettes manquantes', () => {
  it('prend celle d’un épisode, sinon celle d’Apple, et ne redemande pas', async () => {
    const w = world();
    const add = (id: string, more: any = {}) => w.prisma.podcast.rows.push({ ...podcastDefaults(), id, title: id, author: 'Studio', image: null, ...more });
    add('Avec épisode');
    add('Chez Apple');
    add('Introuvable');
    add('Retirée', { locked: ['image'] });
    w.prisma.podcastEpisode.rows.push({ id: 'e1', podcastId: 'Avec épisode', image: 'https://exemple.ca/e.jpg', publishedAt: new Date() });
    const asked: string[] = [];
    answers = (url) => {
      asked.push(new URL(url).searchParams.get('term') ?? '');
      return new Response(JSON.stringify({ results: [{ collectionId: 9, collectionName: 'Chez Apple', artistName: 'Studio', feedUrl: 'https://rss.acast.com/x', artworkUrl600: 'https://exemple.ca/a.jpg' }] }));
    };
    expect(await w.sync.fillCovers()).toBe(2);
    expect(w.prisma.podcast.rows.map((r: any) => r.image)).toEqual(['https://exemple.ca/e.jpg', 'https://exemple.ca/a.jpg', null, null]);
    expect(asked).toEqual(['Chez Apple', 'Introuvable']);
    asked.length = 0;
    expect(await w.sync.fillCovers()).toBe(0);
    expect(asked).toEqual([]);
  });
});

describe('palmarès', () => {
  const card = (id: number, name: string, genres: string[], feed = `https://feeds.simplecast.com/${id}`) => ({ collectionId: id, collectionName: name, artistName: `Studio ${id}`, feedUrl: feed, genres });
  const rss = (ids: number[]) => new Response(JSON.stringify({ feed: { entry: ids.map((n) => ({ id: { attributes: { 'im:id': String(n) } } })) } }));

  function apple() {
    const asked: string[] = [];
    answers = (url) => {
      asked.push(url);
      if (url.includes('/lookup?')) return new Response(JSON.stringify({ results: [card(1, 'Crime story', ['True Crime']), card(2, 'Une enquête au Québec', ['True Crime'])] }));
      if (url.includes('/ca/rss/') && url.includes('genre=1488')) return rss([1, 2]);
      if (url.includes('/fr/rss/') && url.includes('genre=1488')) return rss([1]);
      return rss([]);
    };
    return asked;
  }

  it('ajoute les nouveaux venus sans lire leurs flux, garde l’ordre et ne réécrit pas un classement inchangé', async () => {
    const w = world();
    const asked = apple();
    await w.sync.run({ kind: 'charts' });
    expect(w.prisma.podcast.rows.map((p: any) => [p.title, p.chartOnly, p.quebec, p.checkedAt])).toEqual([['Crime story', true, false, null], ['Une enquête au Québec', false, true, null]]);
    expect(w.prisma.podcastChart.rows.filter((r: any) => r.list === 'apple:ca:1488').map((r: any) => r.rank)).toEqual([1, 2]);
    expect(asked.some((u) => u.includes('simplecast'))).toBe(false);
    const writes = w.prisma.podcastChart.writes.n;
    await w.sync.run({ kind: 'charts' });
    expect(w.prisma.podcastChart.writes.n).toBe(writes);

    const home: any = await w.service.home(viewer);
    expect(home.charts.countries.map((c: any) => c.code)).not.toContain('tendances'); // pas de clé
    const france: any = await w.service.list(viewer, { view: 'chart', country: 'fr', genre: '1488' });
    expect(france.items.map((p: any) => p.title)).toEqual(['Crime story']);
    const quebec: any = await w.service.list(viewer, { view: 'chart', country: 'qc', genre: '1488' });
    expect(quebec.items.map((p: any) => p.title)).toEqual(['Une enquête au Québec']);
  });

  it('accepte les numéros d’Apple trop grands pour la colonne', async () => {
    const w = world();
    const big = 6_781_494_332;
    const asked: any[] = [];
    const findMany = w.prisma.podcast.findMany.bind(w.prisma.podcast);
    w.prisma.podcast.findMany = async (args: any) => { asked.push(...(args?.where?.itunesId?.in ?? [])); return findMany(args); };
    answers = (url) => {
      if (url.includes('/lookup?')) return new Response(JSON.stringify({ results: [card(1, 'Ancien', []), card(big, 'Tout neuf', [])] }));
      return url.includes('/fr/rss/') && url.includes('genre=1488') ? rss([big, 1]) : rss([]);
    };
    expect((await w.sync.run({ kind: 'charts' })).error).toBeNull();
    expect(asked).toEqual([1]);
    const byName = new Map(w.prisma.podcast.rows.map((p: any) => [p.title, p]));
    expect((byName.get('Tout neuf') as any).itunesId).toBeNull();
    expect(w.prisma.podcastChart.rows.map((r: any) => r.podcastId)).toEqual([(byName.get('Tout neuf') as any).id, (byName.get('Ancien') as any).id]);
    // Au passage suivant, il n’est pas ajouté deux fois.
    await w.sync.run({ kind: 'charts' });
    expect(w.prisma.podcast.rows.length).toBe(2);
  });

  it('ne relit pas chaque nuit les milliers de balados des palmarès, sauf les favoris', async () => {
    const w = world();
    apple();
    await w.sync.run({ kind: 'charts' });
    const read: string[] = [];
    jest.spyOn(w.sync, 'refresh').mockImplementation(async (id: string) => { read.push(id); });
    await w.sync.run({ kind: 'refresh', all: true });
    expect(read).toEqual([w.prisma.podcast.rows[1].id]);
    w.prisma.podcastFavorite.rows.push({ userId: 'u1', podcastId: w.prisma.podcast.rows[0].id });
    read.length = 0;
    await w.sync.run({ kind: 'refresh' });
    // La nuit : le favori, et le nouveau balado d’ici jamais lu.
    expect([...read].sort()).toEqual(w.prisma.podcast.rows.map((p: any) => p.id).sort());
  });
});

describe('écoute', () => {
  const show = (w: any, id: string, more: any = {}) => w.prisma.podcast.rows.push({ ...podcastDefaults(), id, title: id, author: null, categories: ['Crimes'], quebec: true, episodeCount: 3, ...more });
  const day = (n: number) => new Date(2026, 0, n);
  const episodes = (w: any) => [1, 2, 3].forEach((n) => w.prisma.podcastEpisode.rows.push({ id: `e${n}`, podcastId: 'a', title: `Épisode ${n}`, video: false, publishedAt: day(n) }));

  it('enchaîne vers le plus récent, puis redescend, sans rejouer les épisodes écoutés', async () => {
    const w = world();
    show(w, 'a'); episodes(w);
    const next = async (id: string, older = false) => (await w.service.next(viewer, id, older)).episode?.id ?? null;
    expect([await next('e2'), await next('e3'), await next('e2', true)]).toEqual(['e3', 'e2', 'e1']);
    w.prisma.podcastProgress.rows.push({ userId: 'u1', podcastId: 'a', episodeId: 'e3', done: true, position: 0 });
    expect(await next('e2')).toBe('e1');
    w.prisma.podcastProgress.rows.push({ userId: 'u1', podcastId: 'a', episodeId: 'e1', done: true, position: 0 });
    expect(await next('e2')).toBeNull();
  });

  it('ne dit « populaire » qu’à partir de trois foyers', async () => {
    const w = world();
    w.prisma.user.rows.push({ id: 'p1', parentId: null }, { id: 'p1b', parentId: 'p1' }, { id: 'p2', parentId: null }, { id: 'p3', parentId: null });
    for (const userId of ['p1', 'p1b', 'p2']) w.prisma.podcastFavorite.rows.push({ userId, podcastId: 'a' });
    for (const userId of ['p1', 'p2', 'p3']) w.prisma.podcastFavorite.rows.push({ userId, podcastId: 'b' });
    expect(await popularPodcasts(w.prisma)).toEqual([{ id: 'b', homes: 3 }]);
  });

  it('propose de continuer, puis des titres proches avec la raison', async () => {
    const w = world();
    show(w, 'a', { title: 'Enquêtes' }); show(w, 'b', { title: 'Affaires classées' }); show(w, 'c', { title: 'Cuisine', categories: ['Arts'] }); episodes(w);
    w.prisma.podcastProgress.rows.push({ userId: 'u1', podcastId: 'a', episodeId: 'e1', done: false, position: 120, updatedAt: day(20) });
    w.prisma.radioStation.rows.push({ id: 's1', name: 'Rock 1', genres: ['Rock'], countryCode: 'CA', province: 'QC', hidden: false, offline: false }, { id: 's2', name: 'Rock 2', genres: ['Rock'], countryCode: 'CA', province: 'QC', hidden: false, offline: false });
    w.prisma.radioListen.rows.push({ userId: 'u1', stationId: 's1', lastAt: day(21) });
    const home: any = await new ListeningService(w.prisma, w.vod, w.service).home(viewer);
    expect(home.resume.map((i: any) => i.kind)).toEqual(['radio', 'episode']);
    expect(home.forYou.map((i: any) => [i.kind, i.show?.title ?? i.station.name, i.reason])).toEqual([
      ['show', 'Affaires classées', 'Parce que tu écoutes « Enquêtes »'],
      ['radio', 'Rock 2', 'Dans le même genre que « Rock 1 »'],
    ]);
    expect(home.popular.length).toBeGreaterThan(0);
    expect(mix([1, 2, 3, 4], [9, 8])).toEqual([1, 2, 9, 3, 4, 8]);
  });
});

describe('épisodes favoris', () => {
  it('se gardent par profil, survivent à la limite d’épisodes, et se retirent', async () => {
    const w = world();
    const viewer = { userId: 'u1', accountId: 'u1', username: 'u', role: 'USER', fam: false } as any;
    w.prisma.podcast.rows.push({ id: 'a', title: 'Émission', hidden: false });
    w.prisma.podcastEpisode.rows.push({ id: 'e1', podcastId: 'a', title: 'Un', publishedAt: new Date(1) }, { id: 'e2', podcastId: 'a', title: 'Deux', publishedAt: new Date(2) });
    await w.service.favoriteEpisode(viewer, 'e1', true);
    await w.service.favoriteEpisode(viewer, 'e2', true);
    await w.service.favoriteEpisode(viewer, 'e2', false);
    expect((await w.service.favoriteEpisodes(viewer)).items.map((e: any) => [e.id, e.show.title])).toEqual([['e1', 'Émission']]);
    await expect(w.service.favoriteEpisode(viewer, 'inconnu', true)).rejects.toThrow('introuvable');
    expect((await w.service.favoriteEpisodes({ ...viewer, userId: 'u2' })).items).toEqual([]);
  });
});

describe('compteurs des filtres', () => {
  it('compte par catégorie et en audio ou vidéo', async () => {
    const w = world();
    const add = (id: string, categories: string[], video: boolean) => w.prisma.podcast.create({ data: { id, title: id, categories, video, search: id } });
    await add('a', ['Humour'], false);
    await add('b', ['Humour', 'Sports'], true);
    await add('c', ['Sports'], false);
    const all: any = await w.service.list(viewer, {});
    expect(all.facets).toEqual({ count: 3, categories: { Humour: 2, Sports: 2 }, allCategories: 3, audio: 2, video: 1 });
    const humour: any = await w.service.list(viewer, { category: 'Humour', kind: 'audio' });
    expect(humour.facets).toMatchObject({ count: 1, categories: { Humour: 1, Sports: 1 }, allCategories: 2, audio: 1, video: 1 });
  });
});

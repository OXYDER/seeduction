import { MUSIC_CATEGORY_IDS, audioFiles, formatOf, parseAlbumName, tracksOf } from './music-files';
import { MusicService } from './music.service';

const [MUSIC, OTHER_MUSIC] = MUSIC_CATEGORY_IDS;
const file = (path: string, size = 5_000_000) => ({ path, size });

describe('fichiers d’un torrent de musique', () => {
  it('ne garde que l’audio et conserve le numéro du fichier dans le torrent', () => {
    const list = [file('A/cover.jpg'), file('A/01 - Un.flac'), file('__MACOSX/._01 - Un.flac'), file('A/._02.mp3'), file('A/02 - Deux.flac'), file('A/info.nfo')];
    expect(audioFiles(list).map((f) => f.index)).toEqual([1, 4]);
    expect(formatOf(audioFiles(list))).toBe('FLAC');
    expect(audioFiles('pas une liste')).toEqual([]);
  });

  it('met les pistes dans l’ordre et lit leur numéro', () => {
    const t = tracksOf([file('Album/10 - Dix.mp3'), file('Album/02. Deux.mp3'), file('Album/1 - Un.mp3'), file('Album/7 Rings.mp3')]);
    expect(t.map((x) => [x.number, x.title])).toEqual([[1, 'Un'], [2, 'Deux'], [10, 'Dix'], [null, '7 Rings']]);
    expect(t.map((x) => x.index)).toEqual([2, 1, 0, 3]);
  });

  it('range les disques d’un coffret', () => {
    const t = tracksOf([file('Coffret/CD2/01 Retour.flac'), file('Coffret/CD1/02 Ensuite.flac'), file('Coffret/CD1/01 Départ.flac')]);
    expect(t.map((x) => [x.disc, x.title])).toEqual([[1, 'Départ'], [1, 'Ensuite'], [2, 'Retour']]);
    expect(tracksOf([file('1-02 Deux.mp3'), file('1-01 Un.mp3')]).map((x) => [x.disc, x.number])).toEqual([[1, 1], [1, 2]]);
  });

  it('sépare l’artiste quand toutes les pistes le nomment, sinon laisse le titre', () => {
    const scene = tracksOf([file('01-daft_punk-get_lucky.mp3'), file('02-daft_punk-contact.mp3')]);
    expect(scene.map((x) => [x.artist, x.title])).toEqual([['daft punk', 'get lucky'], ['daft punk', 'contact']]);
    const two = tracksOf([file('01 Vivre - Mourir.mp3'), file('02 Partir - Rester.mp3')]);
    expect(two.map((x) => [x.artist, x.title])).toEqual([[null, 'Vivre - Mourir'], [null, 'Partir - Rester']]);
  });
});

describe('nom d’un album', () => {
  it.each([
    ['Jean Leloup - Le Dôme (1996) [FLAC]', 'Jean Leloup', 'Le Dôme', 1996],
    ['Les Cowboys Fringants - Break syndical - 2002 - MP3 320', 'Les Cowboys Fringants', 'Break syndical', 2002],
    ['Daft_Punk-Random_Access_Memories-WEB-2013-TEAM', 'Daft Punk', 'Random Access Memories', 2013],
    ['Harmonium - L’Heptade FLAC', 'Harmonium', 'L’Heptade', null],
    ['Compilation été 2024', null, 'Compilation été', 2024],
  ])('%s', (name, artist, album, year) => {
    expect(parseAlbumName(name)).toEqual({ artist, album, year });
  });
});

// ------------------------------------------------------------------ service

const torrent = (id: string, over: Record<string, any> = {}) => ({
  id, name: `Artiste ${id} - Album ${id} (2020)`, categoryId: MUSIC, fileList: [file('01 Chanson.mp3'), file('cover.jpg')], coverImage: null,
  year: null, genres: [] as string[], attrs: null, seeders: 2, completedCount: 0, streamCompletedCount: 0, createdAt: new Date('2026-01-01'),
  status: 'APPROVED', entities: [] as any[], ...over,
});

function setup(torrents: any[], kids = false) {
  const categories = [
    { id: MUSIC, name: 'Musique', parentId: null }, { id: OTHER_MUSIC, name: 'Karaoké', parentId: null },
    { id: 'sous', name: 'Rock', parentId: MUSIC }, { id: 'films', name: 'Films', parentId: null }, { id: 'xxx', name: 'Adulte', parentId: MUSIC },
  ];
  const prisma = {
    category: { findMany: async () => categories },
    torrent: {
      findMany: async ({ where }: any) => torrents.filter((t) => t.status === where.status && t.seeders > where.seeders.gt && where.categoryId.in.includes(t.categoryId)),
      findUnique: async ({ where }: any) => torrents.find((t) => t.id === where.id) ?? null,
    },
    user: { findUnique: async () => ({ parentId: 'compte', profilePerms: kids ? { kids: true } : null }) },
  };
  return new MusicService(prisma as any, { assertAccess: async () => undefined } as any, { adultCategoryIds: async () => ['xxx'] } as any);
}

const me = { userId: 'u', accountId: 'u' } as any;

describe('catalogue de musique', () => {
  const rows = [
    torrent('a', { attrs: { genreMusique: ['Rock'] }, createdAt: new Date('2026-01-03') }),
    torrent('b', { categoryId: 'sous', genres: ['Pop'], completedCount: 50, createdAt: new Date('2026-01-02') }),
    torrent('c', { categoryId: OTHER_MUSIC, fileList: [file('Bel été.flac')] }),
    torrent('sans-seeder', { seeders: 0 }),
    torrent('archive', { fileList: [file('album.rar')] }),
    torrent('film', { categoryId: 'films' }),
    torrent('adulte', { categoryId: 'xxx' }),
    torrent('attente', { status: 'PENDING' }),
  ];

  it('ne montre que les albums lisibles des catégories musicales, avec les compteurs', async () => {
    const list = await setup(rows).list(me, {});
    expect(list.items.map((a) => a.id)).toEqual(['a', 'b', 'c']);
    expect(list.items[0]).toMatchObject({ artist: 'Artiste a', title: 'Album a', year: 2020, tracks: 1, format: 'MP3' });
    expect(list.items[1].category).toBe(MUSIC);
    expect(list.facets).toEqual({
      count: 3, categories: [{ id: MUSIC, name: 'Musique', count: 2 }, { id: OTHER_MUSIC, name: 'Karaoké', count: 1 }], allCategories: 3,
      genres: { Rock: 1, Pop: 1 }, allGenres: 3,
    });
  });

  it('filtre, cherche (aussi dans les titres des pistes, sans accents) et trie', async () => {
    const service = setup(rows);
    expect((await service.list(me, { category: OTHER_MUSIC })).items.map((a) => a.id)).toEqual(['c']);
    expect((await service.list(me, { q: 'bel ete' })).items.map((a) => a.id)).toEqual(['c']);
    expect((await service.list(me, { sort: 'popular' })).items[0].id).toBe('b');
    const rock = await service.list(me, { genre: 'Rock' });
    expect(rock.items.map((a) => a.id)).toEqual(['a']);
    expect(rock.facets).toMatchObject({ count: 1, genres: { Rock: 1, Pop: 1 }, allGenres: 3 });
  });

  it('donne les pistes d’un album, et rien hors de la musique', async () => {
    const service = setup(rows);
    const album = await service.album(me, 'a');
    expect(album.list).toEqual([{ index: 0, title: 'Chanson', artist: null, number: 1, disc: null, size: 5_000_000, format: 'MP3' }]);
    for (const id of ['film', 'adulte', 'attente', 'archive', 'inconnu']) await expect(service.album(me, id)).rejects.toThrow('Album introuvable');
  });

  it('refuse un profil pour enfants', async () => {
    await expect(setup(rows, true).list({ userId: 'enfant', accountId: 'u' } as any, {})).rejects.toThrow('pas offerte sur ce profil');
  });
});

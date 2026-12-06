import { looseKey } from './title-search';
import { pickByYear, pickImdb, pickJikan, pickTvmaze, tvmazeGenreIds } from './auto-match';
import { MetadataService } from './metadata.service';

describe('correspondance automatique : choix prudents', () => {
  it('IMDb : même titre et même genre, année à un an près', () => {
    const res = { d: [
      { id: 'tt0000001', l: 'The Guts', y: 2005, qid: 'tvSeries' },
      { id: 'tt0000002', l: 'The Guts', y: 2010, qid: 'movie' },
    ] };
    expect(pickImdb(res, 'tv', looseKey('Guts'), 2005)).toBe('tt0000001');
    expect(pickImdb(res, 'movie', looseKey('The Guts'), 2010)).toBe('tt0000002');
    expect(pickImdb(res, 'movie', looseKey('The Guts'), 2005)).toBeNull(); // un film n'est jamais accepté avec une autre année
    expect(pickImdb(res, 'tv', looseKey('Autre titre'), 2005)).toBeNull();
    expect(pickImdb({ d: [{ id: 'tt0000003', l: 'Guts', y: 2005, qid: 'tvEpisode' }] }, 'tv', looseKey('Guts'), 2005)).toBeNull();
  });
  it("série : l'année du nom est souvent celle de l'épisode, un titre unique est accepté", () => {
    expect(pickByYear([{ item: 'a', year: 1999 }], 2026, true)).toBe('a');
    expect(pickByYear([{ item: 'a', year: 1999 }, { item: 'b', year: 2010 }], 2026, true)).toBeNull(); // ambigu : on s'abstient
    expect(pickByYear([{ item: 'a', year: 1999 }], 2026, false)).toBeNull();
  });
  it('TVmaze et Jikan : titre identique seulement', () => {
    expect(pickTvmaze([{ show: { id: 1, name: 'Vigil', premiered: '2021-08-29' } }, { show: { id: 2, name: 'Vigilante', premiered: '2021-01-01' } }], looseKey('Vigil'), 2021)?.id).toBe(1);
    expect(pickTvmaze([{ show: { id: 2, name: 'Vigilante' } }], looseKey('Vigil'))).toBeNull();
    const jikan = { data: [{ mal_id: 5, type: 'TV', title: 'Shingeki no Kyojin', title_english: 'Attack on Titan', aired: { from: '2013-04-07' } }, { mal_id: 6, type: 'Movie', title: 'Attack on Titan', aired: { from: '2015-01-01' } }] };
    expect(pickJikan(jikan, 'tv', looseKey('Attack on Titan'), 2013)?.mal_id).toBe(5);
    expect(pickJikan(jikan, 'movie', looseKey('Attack on Titan'), 2015)?.mal_id).toBe(6);
    expect(tvmazeGenreIds(['Anime', 'Drama'])).toEqual([16]);
    expect(tvmazeGenreIds(['Drama'])).toEqual([]);
  });
});

describe('autoMatch : TMDB, puis les autres sources', () => {
  const realFetch = global.fetch;
  afterEach(() => { (global as any).fetch = realFetch; });
  const json = (body: any) => ({ ok: true, json: async () => body });
  const service = () => { process.env.TMDB_API_KEY = 'cle-de-test'; return new MetadataService({} as any, {} as any, {} as any); };

  it("TMDB ne connaît pas la série : IMDb la trouve, puis TMDB la rend par son identifiant IMDb", async () => {
    (global as any).fetch = jest.fn(async (url: string) => {
      if (url.includes('/search/tv')) return json({ results: [] });
      if (url.includes('media-imdb.com')) return json({ d: [{ id: 'tt1234567', l: 'Ma Série Rare', y: 2024, qid: 'tvSeries' }] });
      if (url.includes('/find/tt1234567')) return json({ tv_results: [{ id: 999, name: 'Ma Série Rare', first_air_date: '2024-03-01', genre_ids: [18], original_language: 'fr' }] });
      return json({});
    });
    expect(await service().autoMatch('tv', 'Ma Série Rare', 2024)).toMatchObject({ id: '999', via: 'imdb', originalLanguage: 'fr' });
  });

  it("« Les Minus » : connue d'IMDb seulement (ni TMDB, ni TVmaze, ni Jikan) → sa fiche IMDb, sans année exigée", async () => {
    (global as any).fetch = jest.fn(async (url: string) => {
      if (url.includes('media-imdb.com')) return json({ d: [{ id: 'tt32133830', l: 'Les minus', qid: 'tvSeries', s: '', i: { imageUrl: 'https://m.media-amazon.com/x.jpg' } }] });
      if (url.includes('/find/')) return json({ tv_results: [], movie_results: [] });
      if (url.includes('api.tvmaze.com')) return { ok: false, status: 404, json: async () => ({}) };
      return json({ results: [], data: [] });
    });
    expect(await service().autoMatch('tv', 'Les Minus', 2025)).toMatchObject({ id: 'imdb:tt32133830', via: 'imdb', title: 'Les minus', genreIds: [] });
  });

  it("ni TMDB ni IMDb : TVmaze, puis Jikan pour un animé ; rien si le titre diffère", async () => {
    (global as any).fetch = jest.fn(async (url: string) => {
      if (url.includes('media-imdb.com')) return json({ d: [] });
      if (url.includes('api.tvmaze.com/search/shows')) return json([{ show: { id: 77, name: 'Titre Local', premiered: '2022-01-01', genres: ['Drama'], externals: {}, language: 'French' } }]);
      if (url.includes('api.jikan.moe')) return json({ data: [{ mal_id: 42, type: 'TV', title: 'Mon Anime', aired: { from: '2020-04-01' } }] });
      return json({ results: [] });
    });
    expect(await service().autoMatch('tv', 'Titre Local', 2022)).toMatchObject({ id: 'tvm:77', via: 'tvmaze' });
    expect(await service().autoMatch('tv', 'Mon Anime', 2020)).toMatchObject({ id: 'mal:42', via: 'jikan', genreIds: [16], originalLanguage: 'ja' });
    expect(await service().autoMatch('tv', 'Titre Inconnu', 2020)).toBeNull();
  });

  it('une panne de source ne casse rien', async () => {
    (global as any).fetch = jest.fn(async () => { throw new Error('réseau'); });
    expect(await service().autoMatch('movie', 'Un Film', 2020)).toBeNull();
  });
});

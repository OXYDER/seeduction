import { episodeRefOf, matchingFile, pickAlternatives, sameEpisode, type Alternative } from './vod-switch';

const GB = 1e9;
const MB = 1e6;
const video = (path: string, size = 900 * MB) => ({ path, size });

describe('quel épisode est un fichier', () => {
  const pack = { name: 'Show.S01.1080p', fileList: [video('Show.S01E01.mkv'), video('Show.S01E02.mkv')] };

  it('lit le numéro dans le nom du fichier d’un pack', () => {
    expect(episodeRefOf(pack, 1)).toEqual({ season: 1, episode: 2 });
  });

  it('sinon se fie aux champs ou au nom de la release', () => {
    expect(episodeRefOf({ name: 'Show.1080p', season: '01', episode: '05', fileList: [video('a.mkv')] }, 0)).toEqual({ season: 1, episode: 5 });
    expect(episodeRefOf({ name: 'Show.S02E03.720p' }, 0)).toEqual({ season: 2, episode: 3 });
    expect(episodeRefOf({ name: 'Un.Film.2024.1080p', fileList: [video('film.mkv')] }, 0)).toBeNull();
  });

  it('compare deux repères, films compris', () => {
    expect(sameEpisode(null, null)).toBe(true);
    expect(sameEpisode({ season: 1, episode: 2 }, { season: 1, episode: 2 })).toBe(true);
    expect(sameEpisode({ season: 1, episode: 2 }, null)).toBe(false);
  });

  it('trouve le bon fichier dans une autre release', () => {
    expect(matchingFile({ ...pack, size: 2 * GB }, { season: 1, episode: 2 })?.fileIndex).toBe(1);
    expect(matchingFile({ ...pack, size: 2 * GB }, { season: 1, episode: 9 })).toBeNull();
    expect(matchingFile({ name: 'Film.2024', size: 3 * GB, fileList: [video('bonus.mkv', 100 * MB), video('film.mkv', 3 * GB)] }, null)?.fileIndex).toBe(1);
    expect(matchingFile({ name: 'Show.S01E01', size: GB, fileList: [video('Show.S01E01.mkv')] }, null)).toBeNull();
  });
});

describe('quelle version proposer à la place', () => {
  const alt = (torrentId: string, resolution: string, language: string, seeders: number, size: number): Alternative => ({ torrentId, fileIndex: 0, size, seeders, resolution, language });
  const current = { torrentId: 'actuelle', size: 8 * GB, resolution: '1080p', language: 'VFF' };

  it('garde la langue avant la définition', () => {
    const r = pickAlternatives(current, [alt('vo-1080', '1080p', 'VO', 40, 8 * GB), alt('vf-720', '720p', 'VFF', 2, 3 * GB)]);
    expect(r.best?.torrentId).toBe('vf-720');
  });

  it('prend la définition la plus proche, puis les seeders', () => {
    const r = pickAlternatives(current, [alt('4k', '2160p', 'VFF', 9, 30 * GB), alt('a', '1080p', 'VFF', 1, 7 * GB), alt('b', '1080p', 'VFF', 5, 9 * GB), alt('sd', '480p', 'VFF', 50, GB)]);
    expect(r.best?.torrentId).toBe('b');
    expect(r.lighter?.torrentId).toBe('sd');
  });

  it('ignore la version actuelle et celles que personne ne partage', () => {
    const r = pickAlternatives(current, [alt('actuelle', '1080p', 'VFF', 3, 8 * GB), alt('morte', '720p', 'VFF', 0, 3 * GB)]);
    expect(r).toEqual({ best: null, lighter: null });
  });

  it('n’appelle pas « plus légère » une version à peine plus petite', () => {
    expect(pickAlternatives(current, [alt('x', '1080p', 'VFF', 4, 7 * GB)]).lighter).toBeNull();
  });
});

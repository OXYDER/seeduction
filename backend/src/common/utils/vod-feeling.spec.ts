import { derivedScore, episodeKey } from './vod-feeling';

describe('vod-feeling', () => {
  it('donne 2, 3 ou 4 selon les pouces, et rien sans pouce', () => {
    expect(derivedScore(0, 0)).toBeNull();
    expect(derivedScore(0, 3)).toBe(2);
    expect(derivedScore(1, 1)).toBe(3);
    expect(derivedScore(5, 0)).toBe(4);
    expect(derivedScore(3, 1)).toBe(4); // 3,5 arrondi vers le haut
    expect(derivedScore(1, 3)).toBe(3); // 2,5 arrondi vers le haut
  });

  it('distingue chaque épisode et ne dépasse jamais la longueur permise', () => {
    expect(episodeKey('serie:tmdb:1', 'abc', 3)).not.toBe(episodeKey('serie:tmdb:1', 'abc', 4));
    expect(episodeKey('x'.repeat(500), 'y'.repeat(100), 2).length).toBeLessThanOrEqual(200);
    expect(episodeKey('serie:tmdb:1', 'abc', 3).startsWith('ep:')).toBe(true);
  });
});

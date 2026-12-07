import { rankTrends } from './trending';

const NOW = Date.UTC(2026, 11, 20, 12);
const day = 86_400_000;
const ev = (userId: string, groupKey: string, ago: number, torrentId = groupKey + '-1') => ({ userId, torrentId, groupKey, at: NOW - ago * day });

describe('rankTrends', () => {
  it('classe d\'abord ce que plus de membres regardent', () => {
    const r = rankTrends([ev('a', 'noel', 1), ev('b', 'noel', 1), ev('c', 'noel', 2), ev('a', 'autre', 1), ev('b', 'autre', 1)], NOW);
    expect(r.map((x) => x.groupKey)).toEqual(['noel', 'autre']);
    expect(r[0].viewers).toBe(3);
  });
  it('un visionnement récent pèse plus qu\'un visionnement ancien', () => {
    const r = rankTrends([ev('a', 'vieux', 12), ev('b', 'vieux', 12), ev('a', 'frais', 0), ev('b', 'frais', 0)], NOW);
    expect(r[0].groupKey).toBe('frais');
  });
  it('compte un membre une seule fois par contenu (épisodes ou versions multiples)', () => {
    const r = rankTrends([ev('a', 'serie', 0, 't1'), ev('a', 'serie', 0, 't2'), ev('a', 'serie', 0, 't3'), ev('a', 'film', 0), ev('b', 'film', 0)], NOW);
    expect(r[0].groupKey).toBe('film');
    expect(r.find((x) => x.groupKey === 'serie')!.viewers).toBe(1);
  });
  it('ignore ce qui dépasse la fenêtre de 14 jours', () => {
    expect(rankTrends([ev('a', 'x', 15), ev('b', 'x', 15)], NOW)).toEqual([]);
  });
  it('retient la version la plus regardée', () => {
    const r = rankTrends([ev('a', 'f', 0, 'v1'), ev('b', 'f', 0, 'v2'), ev('c', 'f', 0, 'v2')], NOW);
    expect(r[0].torrentId).toBe('v2');
  });
  it('les titres d\'un seul membre ne passent devant personne et ne servent qu\'à compléter', () => {
    const many = Array.from({ length: 6 }, (_, i) => [ev('a', 'g' + i, 1), ev('b', 'g' + i, 1)]).flat();
    const r = rankTrends([...many, ev('z', 'solo', 0)], NOW);
    expect(r.map((x) => x.groupKey)).not.toContain('solo');
    expect(rankTrends([ev('z', 'solo', 0), ev('a', 'duo', 3), ev('b', 'duo', 3)], NOW).map((x) => x.groupKey)).toEqual(['duo', 'solo']);
  });
});

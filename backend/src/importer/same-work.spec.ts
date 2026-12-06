import { sameWork } from './same-work';

describe('sameWork : les releases « À vérifier » de la même œuvre', () => {
  it('série : tous les épisodes du même titre vont ensemble, quelle que soit l\'année du nom', () => {
    expect(sameWork({ title: 'Les Minus', kind: 'SERIE', year: 2025 }, { title: 'Les minus', kind: 'SERIE' })).toBe(true);
    expect(sameWork({ title: 'Les Minus', kind: 'SERIE' }, { title: 'Les Minus 2', kind: 'SERIE' })).toBe(false);
  });
  it('film : l\'année les départage ; un film et une série ne se mélangent jamais', () => {
    expect(sameWork({ title: 'Dune', kind: 'FILM', year: 1984 }, { title: 'Dune', kind: 'FILM', year: 2021 })).toBe(false);
    expect(sameWork({ title: 'Dune', kind: 'FILM', year: 2021 }, { title: 'Dune', kind: 'FILM' })).toBe(true);
    expect(sameWork({ title: 'Dune', kind: 'FILM' }, { title: 'Dune', kind: 'SERIE' })).toBe(false);
  });
  it('sans titre : jamais', () => {
    expect(sameWork({ title: '' }, { title: '' })).toBe(false);
  });
});

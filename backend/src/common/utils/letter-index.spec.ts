import { letterIndex } from './letter-index';

describe('Bande des lettres', () => {
  it('regroupe tout ce qui n’est pas A–Z sous # et suit l’ordre de la liste', () => {
    const found = letterIndex([{ l: 'B', start: 5, count: 2 }, { l: '1', start: 0, count: 2 }, { l: '4', start: 2, count: 1 }, { l: 'A', start: 3, count: 2 }, { l: 'Ω', start: 7, count: 1 }]);
    expect(found).toEqual({ total: 8, letters: [{ letter: '#', start: 0 }, { letter: 'A', start: 3 }, { letter: 'B', start: 5 }] });
  });

  it('ne donne rien pour une liste vide', () => {
    expect(letterIndex([])).toEqual({ total: 0, letters: [] });
  });
});

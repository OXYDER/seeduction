import { pickTrailer, trailerRetryAfterDays } from './trailer-pick';

const v = (over: object) => ({ site: 'YouTube', type: 'Trailer', official: true, iso_639_1: 'en', key: 'AAAAAAAAAAA', name: 'x', size: 1080, ...over });

describe('pickTrailer', () => {
  it('ne prend que YouTube avec une clé valide', () => {
    expect(pickTrailer([v({ site: 'Vimeo' }), v({ key: 'court' })])).toBeNull();
    expect(pickTrailer(undefined)).toBeNull();
    expect(pickTrailer([])).toBeNull();
  });
  it('préfère une bande-annonce à un teaser, même dans une autre langue', () => {
    expect(pickTrailer([v({ type: 'Teaser', iso_639_1: 'fr', key: 'TEASER00000' }), v({ key: 'TRAILER0000' })])!.key).toBe('TRAILER0000');
  });
  it('à type égal, préfère le français, puis l\'anglais, puis sans langue, puis les autres', () => {
    const list = [v({ iso_639_1: 'ja', key: 'JAPANESE000' }), v({ iso_639_1: null, key: 'NOLANG00000' }), v({ iso_639_1: 'en', key: 'ENGLISH0000' }), v({ iso_639_1: 'fr', key: 'FRENCH00000' })];
    expect(pickTrailer(list)!.key).toBe('FRENCH00000');
    expect(pickTrailer(list.slice(0, 3))!.key).toBe('ENGLISH0000');
    expect(pickTrailer(list.slice(0, 2))!.key).toBe('NOLANG00000');
    expect(pickTrailer(list.slice(0, 1))!.key).toBe('JAPANESE000');
  });
  it('à langue égale, préfère l\'officielle puis la plus grande définition', () => {
    expect(pickTrailer([v({ official: false, key: 'UNOFFICIAL0' }), v({ key: 'OFFICIAL000' })])!.key).toBe('OFFICIAL000');
    expect(pickTrailer([v({ size: 720, key: 'SMALL000000' }), v({ size: 1080, key: 'BIG00000000' })])!.key).toBe('BIG00000000');
  });
  it('à défaut de mieux, un extrait ou un making-of vaut mieux que rien', () => {
    expect(pickTrailer([v({ type: 'Featurette', key: 'FEATURETTE0' }), v({ type: 'Clip', key: 'CLIP0000000' })])!.key).toBe('CLIP0000000');
    expect(pickTrailer([v({ type: 'Featurette', key: 'FEATURETTE0' })])!.key).toBe('FEATURETTE0');
    expect(pickTrailer([v({ type: 'Bloopers' })])).toBeNull();
  });
  it('donne un nom par défaut', () => {
    expect(pickTrailer([v({ name: '' })])!.name).toBe('Bande-annonce');
  });
});

describe('trailerRetryAfterDays', () => {
  it('revérifie de plus en plus rarement, puis abandonne', () => {
    expect([0, 1, 2, 3, 4, 7, 8].map(trailerRetryAfterDays)).toEqual([0, 1, 3, 7, 30, 30, null]);
  });
});

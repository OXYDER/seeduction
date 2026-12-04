import { adultTitle, isAdultPin, NOT_WATCHABLE_SLUG } from './adult-vod';
import { canonicalGenres, cleanGenres, countGenres } from './genres';

describe('section XXX de Seeduction TV : règles', () => {
  it('le NIP a exactement quatre chiffres', () => {
    expect(isAdultPin('0000')).toBe(true);
    expect(isAdultPin('4821')).toBe(true);
    for (const bad of ['123', '12345', '12a4', '', null, 1234]) expect(isAdultPin(bad)).toBe(false);
  });

  it('un titre lisible, sans les détails techniques, avec la date qui distingue les scènes', () => {
    expect(adultTitle('Studio.23.01.05.Nom.De.La.Scene.XXX.1080p.MP4-GRP')).toBe('Studio 23 01 05 Nom De La Scene');
    expect(adultTitle('Un_Film_2160p_WEB-DL.mkv')).toBe('Un Film');
  });

  it('les sous-catégories sans vidéo sont écartées', () => {
    const re = new RegExp(NOT_WATCHABLE_SLUG);
    for (const slug of ['xxx-jeux', 'xxx-ebooks', 'xxx-images']) expect(re.test(slug)).toBe(true);
    for (const slug of ['xxx-films', 'xxx-hentai', 'xxx-vr', 'xxx']) expect(re.test(slug)).toBe(false);
  });
});

describe('genres du catalogue', () => {
  it('une seule écriture par genre', () => {
    expect(canonicalGenres('Science-Fiction')).toEqual(['Science-fiction']);
    expect(canonicalGenres('science fiction')).toEqual(['Science-fiction']);
    expect(canonicalGenres('Comedy')).toEqual(['Comédie']);
    expect(canonicalGenres('Sci-Fi & Fantasy')).toEqual(['Science-fiction', 'Fantastique']);
    expect(canonicalGenres('Action & Adventure')).toEqual(['Action', 'Aventure']);
    expect(canonicalGenres('  ')).toEqual([]);
    expect(canonicalGenres('court-métrage inconnu')).toEqual(['Court-métrage inconnu']);
    expect(cleanGenres(['Action', 'Science-Fiction', 'Science fiction', 'action'])).toEqual(['Action', 'Science-fiction']);
  });

  it('compte les contenus, pas les releases, toutes écritures confondues', () => {
    const counts = countGenres([
      { grp: 'a', genres: ['Science-Fiction'] },
      { grp: 'a', genres: ['Science-fiction', 'Action'] }, // autre release du même contenu
      { grp: 'b', genres: ['Sci-Fi & Fantasy'] },
      { grp: 'c', genres: ['Science-fiction'] },
      { grp: 'd', genres: null },
    ]);
    const sf = counts.find((g) => g.name === 'Science-fiction')!;
    expect(sf.n).toBe(3);
    expect(sf.variants.sort()).toEqual(['Sci-Fi & Fantasy', 'Science-Fiction', 'Science-fiction']);
    expect(counts.filter((g) => g.name.toLowerCase().startsWith('science'))).toHaveLength(1);
    expect(counts.find((g) => g.name === 'Action')!.n).toBe(1);
  });
});

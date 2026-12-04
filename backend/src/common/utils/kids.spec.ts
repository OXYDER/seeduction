import { ageLabel, isKidRelease, KID_BANNED_WRITINGS, KID_GENRE_WRITINGS, minAgeFromTmdb } from './kids';
import { canonicalGenres } from './genres';
import { permsOf, normalizePerms, ALL_PERMS } from './family-perms';

describe('section Enfants', () => {
  const movie = (...list: [string, ...string[]][]) => ({ release_dates: { results: list.map(([iso, ...certs]) => ({ iso_3166_1: iso, release_dates: certs.map((certification) => ({ certification })) })) } });
  const tv = (...list: [string, string][]) => ({ content_ratings: { results: list.map(([iso_3166_1, rating]) => ({ iso_3166_1, rating })) } });

  it('lit la cote du Canada avant celle des États-Unis, et la plus prudente des sorties', () => {
    expect(minAgeFromTmdb('movie', movie(['US', 'PG-13'], ['CA', 'G']))).toBe(0);
    expect(minAgeFromTmdb('movie', movie(['CA', '', 'G', '14A']))).toBe(14);
    expect(minAgeFromTmdb('movie', movie(['US', 'PG-13'], ['FR', 'U']))).toBe(13);
    expect(minAgeFromTmdb('tv', tv(['US', 'TV-Y7']))).toBe(7);
    expect(minAgeFromTmdb('tv', tv(['FR', '16']))).toBe(16);
  });

  it('dit -1 quand aucune cote connue n\'existe', () => {
    expect(minAgeFromTmdb('movie', movie(['DE', '6'], ['CA', '']))).toBe(-1);
    expect(minAgeFromTmdb('tv', {})).toBe(-1);
  });

  it('affiche G, 8+, 13+… et rien sans cote', () => {
    expect(ageLabel({ minAge: 0 })).toBe('G');
    expect(ageLabel({ minAge: 14 })).toBe('14+');
    expect(ageLabel({ minAge: -1 })).toBeNull();
    expect(ageLabel({})).toBeNull();
    expect(ageLabel(null)).toBeNull();
  });

  it('familial ou jeunesse, sans horreur ni thriller, et moins de 13 ans', () => {
    expect(isKidRelease(['Animation', 'Family'], { minAge: 0 })).toBe(true);
    expect(isKidRelease(['Kids'], { minAge: -1 })).toBe(true);
    expect(isKidRelease(['Familial', 'Horreur'], { minAge: 0 })).toBe(false);
    expect(isKidRelease(['Familial', 'Suspense'], { minAge: 0 })).toBe(false);
    expect(isKidRelease(['Animation', 'Comédie'], { minAge: 0 })).toBe(false); // un dessin animé n'est pas forcément pour les enfants
    expect(isKidRelease(['Familial'], { minAge: 13 })).toBe(false);
  });

  it('sans cote demandée, rien n\'est offert', () => {
    expect(isKidRelease(['Familial'], {})).toBe(false);
    expect(isKidRelease(['Familial'], null)).toBe(false);
    expect(isKidRelease(null, { minAge: 0 })).toBe(false);
  });

  it('les écritures cherchées dans la base correspondent aux genres reconnus', () => {
    for (const w of KID_GENRE_WRITINGS) expect(canonicalGenres(w).some((n) => n === 'Familial' || n === 'Jeunesse')).toBe(true);
    for (const w of KID_BANNED_WRITINGS) expect(canonicalGenres(w).some((n) => n === 'Horreur' || n === 'Thriller')).toBe(true);
  });

  it('un profil « enfant seulement » n\'a jamais le contenu adulte ; le profil principal n\'est jamais limité', () => {
    expect(normalizePerms({ kids: true, adult: true })).toMatchObject({ kids: true, adult: false });
    expect(permsOf({ parentId: 'a', profilePerms: { kids: true } }).kids).toBe(true);
    expect(permsOf({ parentId: 'a' }).kids).toBe(false);
    expect(ALL_PERMS.kids).toBe(false);
    expect(permsOf({ parentId: null, profilePerms: { kids: true } }).kids).toBe(false);
  });
});

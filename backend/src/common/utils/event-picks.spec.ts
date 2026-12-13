import { defaultEventConfig } from './event-themes';
import { PICKS, activePicks, dailyOrder, matchesPick, type PickCandidate } from './event-picks';

const cfg = defaultEventConfig();
const keys = (day: string) => activePicks(new Date(`${day}T17:00:00Z`), cfg).map((p) => p.key);
const film = (over: Partial<PickCandidate> = {}): PickCandidate => ({ id: 'a', genres: ['Comédie'], metaSource: 'tmdb', metaExternalId: '10', kind: 'movie', title: 'Un film', originalTitle: null, overview: null, countries: [], ...over });
const none = new Set<string>();

describe('Rangées selon la fête', () => {
  it('suit le calendrier des décors et ses propres dates', () => {
    expect(keys('2026-12-13')).toEqual(['noel']);
    expect(keys('2026-12-30')).toEqual(['nouvelan']);
    expect(keys('2027-02-10')).toEqual(['valentin']);
    expect(keys('2027-03-02')).toEqual(['relache']);
    expect(keys('2027-05-09')).toEqual(['meres']); // 2e dimanche de mai 2027
    expect(keys('2027-06-20')).toEqual(['saintjean', 'peres']);
    expect(keys('2027-10-10')).toEqual(['actiondegrace']);
    expect(keys('2027-11-11')).toEqual(['souvenir']);
    expect(keys('2027-08-25')).toEqual([]);
  });

  it('respecte une fête désactivée dans l\'administration, et une activée à la main', () => {
    const off = defaultEventConfig();
    off.events.noel.enabled = false;
    expect(activePicks(new Date('2026-12-13T17:00:00Z'), off)).toEqual([]);
    const forced = { ...defaultEventConfig(), force: { id: 'halloween' as const, until: null } };
    expect(activePicks(new Date('2027-08-25T17:00:00Z'), forced).map((p) => p.key)).toEqual(['halloween']);
  });

  it('retient un titre par mot-clé ou par son résumé, jamais un film d\'horreur pour Noël', () => {
    expect(matchesPick(PICKS.noel, film(), new Set(['movie:10']), none)).toBe(true);
    expect(matchesPick(PICKS.noel, film({ kind: 'tv' }), new Set(['movie:10']), none)).toBe(false);
    expect(matchesPick(PICKS.noel, film({ overview: 'À la veille de Noël, tout bascule.' }), none, none)).toBe(true);
    expect(matchesPick(PICKS.noel, film({ genres: ['Horreur'], overview: 'Noël sanglant' }), none, none)).toBe(false);
    expect(matchesPick(PICKS.noel, film(), none, none)).toBe(false);
  });

  it('applique les genres exigés ou suffisants', () => {
    expect(matchesPick(PICKS.halloween, film({ genres: ['Horreur'] }), none, none)).toBe(true);
    expect(matchesPick(PICKS.valentin, film({ genres: ['Comédie'] }), new Set(['movie:10']), none)).toBe(false);
    expect(matchesPick(PICKS.valentin, film({ genres: ['Comédie', 'Romance'] }), new Set(['movie:10']), none)).toBe(true);
    expect(matchesPick(PICKS.relache, film({ genres: ['Familial'] }), none, none)).toBe(true);
  });

  it('choisit le cinéma d\'ici et canadien par l\'origine', () => {
    expect(matchesPick(PICKS.saintjean, film(), none, new Set(['a']))).toBe(true);
    expect(matchesPick(PICKS.saintjean, film(), none, none)).toBe(false);
    expect(matchesPick(PICKS.canada, film({ countries: ['CA'] }), none, none)).toBe(true);
    expect(matchesPick(PICKS.canada, film({ countries: ['US'] }), none, none)).toBe(false);
  });

  it('garde le même ordre toute la journée', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));
    expect(dailyOrder(list, 1)).toEqual(dailyOrder([...list].reverse(), 1));
    expect(dailyOrder(list, 1)).toHaveLength(6);
  });
});

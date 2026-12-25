import { mapSportsEvent, parseSportName, pickSportsEvent, SportsEvent, sportsQueries, weekendQueries } from './sports';

const event = (over: Partial<SportsEvent>): SportsEvent => ({ idEvent: '1', strEvent: '', ...over });

describe('parseSportName', () => {
  it('match de la LNH avec abréviations et date', () => {
    expect(parseSportName('NHL.2025.10.08.MTL.vs.TOR.720p.WEB.h264-NOTAG')).toMatchObject({ league: 'NHL', date: '2025-10-08', year: 2025, teams: ['Montreal Canadiens', 'Toronto Maple Leafs'] });
  });
  it('surnoms, saison, date jour.mois.année', () => {
    expect(parseSportName('NHL.RS.2025.Canadiens.vs.Maple.Leafs.08.10.2025.1080p.FR')).toMatchObject({ date: '2025-10-08', teams: ['Montreal Canadiens', 'Toronto Maple Leafs'] });
  });
  it('gala UFC numéroté', () => {
    expect(parseSportName('UFC.300.Pereira.vs.Hill.Prelims.1080p.WEB-DL.H264-X')).toMatchObject({ league: 'UFC', title: 'UFC 300 Pereira vs Hill', teams: null });
  });
  it('lutte : la fédération est retirée du titre', () => {
    expect(parseSportName('WWE.Royal.Rumble.2025.PPV.1080p.WEB.h264')).toMatchObject({ league: 'WWE', year: 2025, title: 'Royal Rumble' });
  });
  it('Formule 1 : la séance est à part', () => {
    expect(parseSportName('Formula1.2025.Round10.Canadian.Grand.Prix.Qualifying.1080p')).toMatchObject({ league: 'Formula 1', year: 2025, session: 'qualifying', title: 'Formula1 Canadian Grand Prix' });
    expect(parseSportName('F1.2025.Canadian.GP.Race.720p')).toMatchObject({ session: 'race', title: 'F1 Canadian Grand Prix' });
  });
});

describe('sportsQueries', () => {
  it('match daté : les deux ordres, le jour même et le lendemain', () => {
    const q = sportsQueries(parseSportName('NHL.2025.10.08.MTL.vs.TOR.720p'));
    expect(q.map((x) => `${x.e} ${x.d}`)).toEqual([
      'Montreal_Canadiens_vs_Toronto_Maple_Leafs 2025-10-08', 'Toronto_Maple_Leafs_vs_Montreal_Canadiens 2025-10-08',
      'Montreal_Canadiens_vs_Toronto_Maple_Leafs 2025-10-09', 'Toronto_Maple_Leafs_vs_Montreal_Canadiens 2025-10-09',
    ]);
  });
  it('Formule 1 : nom du Grand Prix et séance', () => {
    expect(sportsQueries(parseSportName('F1.2025.Canadian.GP.Qualifying.720p'))[0]).toEqual({ e: 'Canadian_Grand_Prix_Qualifying', s: '2025' });
  });
  it('UFC numéroté : le numéro seul en dernier recours', () => {
    expect(sportsQueries(parseSportName('UFC.300.Pereira.vs.Hill.1080p')).map((x) => x.e)).toEqual(['UFC_300_Pereira_vs_Hill', 'UFC_300']);
  });
});

describe('pickSportsEvent', () => {
  const nhl = event({ strEvent: 'Toronto Maple Leafs vs Montreal Canadiens', strLeague: 'NHL', dateEvent: '2025-10-08', strHomeTeam: 'Toronto Maple Leafs', strAwayTeam: 'Montreal Canadiens' });
  it('bonne ligue, bonne date, les deux équipes', () => {
    expect(pickSportsEvent(parseSportName('NHL.2025.10.08.MTL.vs.TOR.720p'), [nhl])).toBe(nhl);
    expect(pickSportsEvent(parseSportName('NHL.2025.11.20.MTL.vs.TOR.720p'), [nhl])).toBeNull();
    expect(pickSportsEvent(parseSportName('NHL.2025.10.08.MTL.vs.OTT.720p'), [nhl])).toBeNull();
  });
  it('sans date, deux équipes ne suffisent pas', () => {
    expect(pickSportsEvent(parseSportName('NHL.2025.MTL.vs.TOR.720p'), [nhl])).toBeNull();
  });
  it('UFC : le numéro doit concorder', () => {
    const ufc = event({ strEvent: 'UFC 300 Pereira vs Hill', strLeague: 'UFC', dateEvent: '2024-04-14' });
    expect(pickSportsEvent(parseSportName('UFC.300.Main.Card.1080p'), [ufc])).toBe(ufc);
    expect(pickSportsEvent(parseSportName('UFC.301.1080p'), [ufc])).toBeNull();
  });
  it('gala de lutte : la bonne année', () => {
    const rumble = event({ strEvent: 'Royal Rumble', strLeague: 'WWE', dateEvent: '2025-02-01', strSeason: '2025' });
    expect(pickSportsEvent(parseSportName('WWE.Royal.Rumble.2025.PPV.1080p'), [rumble])).toBe(rumble);
    expect(pickSportsEvent(parseSportName('WWE.Royal.Rumble.2024.PPV.1080p'), [rumble])).toBeNull();
    expect(pickSportsEvent(parseSportName('WWE.Royal.Rumble.PPV.1080p'), [rumble])).toBeNull();
  });
  it('Formule 1 : les qualifications ne sont pas la course', () => {
    const race = event({ idEvent: '2', strEvent: 'Canadian Grand Prix', strLeague: 'Formula 1', dateEvent: '2025-06-15' });
    const quali = event({ idEvent: '3', strEvent: 'Canadian Grand Prix Qualifying', strLeague: 'Formula 1', dateEvent: '2025-06-14' });
    expect(pickSportsEvent(parseSportName('F1.2025.Canadian.GP.Race.720p'), [quali, race])).toBe(race);
    expect(pickSportsEvent(parseSportName('F1.2025.Canadian.GP.Qualifying.720p'), [quali, race])).toBe(quali);
    expect(pickSportsEvent(parseSportName('Formula1.2025.Round10.Canadian.Grand.Prix.Qualifying.1080p'), [quali, race])).toBe(quali);
  });
});

describe('weekendQueries', () => {
  const quali = event({ strEvent: 'Canadian Grand Prix Qualifying', strLeague: 'Formula 1', dateEvent: '2025-06-14' });
  it('la course est le lendemain des qualifications', () => {
    expect(weekendQueries(parseSportName('F1.2025.Canadian.GP.Race.720p'), [quali])).toEqual([{ e: 'Canadian_Grand_Prix', d: '2025-06-15' }]);
  });
  it('rien à déduire d\'un autre Grand Prix', () => {
    expect(weekendQueries(parseSportName('F1.2025.Monaco.GP.Race.720p'), [quali])).toEqual([]);
  });
});

describe('mapSportsEvent', () => {
  it('fiche sans le résultat du match', () => {
    const rich = mapSportsEvent({ idEvent: '9', strEvent: 'A vs B', strLeague: 'NHL', strSport: 'Ice Hockey', dateEvent: '2025-10-08', strVenue: 'Centre Bell', strResult: '5-2', intHomeScore: '5' } as SportsEvent);
    expect(rich.variables.description).toBe('A vs B. NHL · 8 octobre 2025 · Centre Bell.');
    expect(rich.info.kind).toBe('sport');
    expect(JSON.stringify(rich)).not.toContain('5-2');
  });
});

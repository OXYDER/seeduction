import { parseSegments, pickSegment, trustworthy } from './skip-segments';

const MIN = 60_000;

describe('trustworthy', () => {
  it('plusieurs contributions concordantes suffisent', () => expect(trustworthy({ confidence: 0.6, submission_count: 3 })).toBe(true));
  it('une seule contribution de confiance moyenne ne suffit pas', () => expect(trustworthy({ confidence: 0.6, submission_count: 1 })).toBe(false));
  it('une seule contribution très sûre passe', () => expect(trustworthy({ confidence: 0.85, submission_count: 1 })).toBe(true));
  it('sans aucune indication de confiance : refusé', () => expect(trustworthy({})).toBe(false));
});

describe('pickSegment', () => {
  const good = { confidence: 0.85, submission_count: 31 };
  it('garde une intro vraisemblable', () => {
    expect(pickSegment([{ start_ms: 228_632, end_ms: 246_528, ...good }], 'intro', 58 * MIN)).toEqual({ startMs: 228_632, endMs: 246_528 });
  });
  it("une intro sans début commence à zéro, sans fin elle est refusée", () => {
    expect(pickSegment([{ start_ms: null, end_ms: 40_000, ...good }], 'intro', 8_000_000)).toEqual({ startMs: 0, endMs: 40_000 });
    expect(pickSegment([{ start_ms: 1000, end_ms: null, ...good }], 'intro', 8_000_000)).toBeNull();
  });
  it('refuse une intro trop courte, trop longue ou dans la seconde moitié', () => {
    expect(pickSegment([{ start_ms: 0, end_ms: 2000, ...good }], 'intro')).toBeNull();
    expect(pickSegment([{ start_ms: 0, end_ms: 9 * MIN, ...good }], 'intro')).toBeNull();
    expect(pickSegment([{ start_ms: 40 * MIN, end_ms: 41 * MIN, ...good }], 'intro', 58 * MIN)).toBeNull();
  });
  it("un générique va jusqu'à la fin quand rien n'est précisé", () => {
    expect(pickSegment([{ start_ms: 3_432_873, end_ms: null, ...good }], 'credits', 3_500_000)).toEqual({ startMs: 3_432_873, endMs: null });
  });
  it('refuse un générique qui commence trop tôt ou sans le temps de cliquer', () => {
    expect(pickSegment([{ start_ms: 10 * MIN, end_ms: null, ...good }], 'credits', 58 * MIN)).toBeNull();
    expect(pickSegment([{ start_ms: 3_495_000, end_ms: null, ...good }], 'credits', 3_500_000)).toBeNull();
  });
  it('plafonne la fin à la durée du fichier', () => {
    expect(pickSegment([{ start_ms: 3_400_000, end_ms: 9_999_999, ...good }], 'credits', 3_500_000)).toEqual({ startMs: 3_400_000, endMs: 3_500_000 });
  });
  it('préfère la proposition la plus soutenue', () => {
    const list = [{ start_ms: 1000, end_ms: 30_000, confidence: 0.7, submission_count: 2 }, { start_ms: 2000, end_ms: 40_000, confidence: 0.9, submission_count: 20 }];
    expect(pickSegment(list, 'intro', 50 * MIN)).toEqual({ startMs: 2000, endMs: 40_000 });
  });
  it('ignore les entrées invalides', () => {
    expect(pickSegment(undefined, 'intro')).toBeNull();
    expect(pickSegment([null, 'x', { start_ms: 'a' }], 'intro')).toBeNull();
    expect(pickSegment([{ start_ms: 50_000, end_ms: 10_000, ...good }], 'intro')).toBeNull();
  });
});

describe('parseSegments', () => {
  it("lit la réponse réelle de l'API (Breaking Bad S01E01)", () => {
    const body = { type: 'tv', season: 1, episode: 1, group_duration_ms: 3_500_000, intro: [{ start_ms: 228_632, end_ms: 246_528, confidence: 0.85, submission_count: 31 }], credits: [{ start_ms: 3_432_873, end_ms: null, confidence: 0.85, submission_count: 16 }] };
    const s = parseSegments(body, 3_500_000);
    expect(s.intro).toEqual({ startMs: 228_632, endMs: 246_528 });
    expect(s.credits).toEqual({ startMs: 3_432_873, endMs: null });
    expect(s.recap).toBeNull();
  });
  it('refuse les repères isolés de confiance moyenne (le film Matrix : une seule contribution à 0,6)', () => {
    const body = { intro: [{ start_ms: null, end_ms: 40_000, confidence: 0.6, submission_count: 1 }], credits: [{ start_ms: 7_726_802, end_ms: null, confidence: 0.6, submission_count: 1 }] };
    const s = parseSegments(body, 8_180_662);
    expect(s.intro).toBeNull();
    expect(s.credits).toBeNull();
  });
  it('corps absent ou illisible : aucun repère', () => {
    expect(parseSegments(null).intro).toBeNull();
    expect(parseSegments('x' as any).credits).toBeNull();
  });
});

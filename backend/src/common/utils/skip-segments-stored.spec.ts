import { fitSegments, readStored } from './skip-segments';

describe('repères enregistrés en base', () => {
  it('relit un JSON enregistré et ignore ce qui est illisible', () => {
    expect(readStored({ intro: { startMs: 1000, endMs: 31_000 }, credits: { startMs: 3_400_000, endMs: null }, recap: 'x', preview: { startMs: 'a' } }))
      .toEqual({ intro: { startMs: 1000, endMs: 31_000 }, recap: null, credits: { startMs: 3_400_000, endMs: null }, preview: null });
    expect(readStored(null)).toEqual({ intro: null, recap: null, credits: null, preview: null });
  });

  it('relit les repères pour la durée du fichier : un générique hors du fichier est écarté, la fin est plafonnée', () => {
    const stored = { intro: { startMs: 1000, endMs: 31_000 }, recap: null, credits: { startMs: 3_400_000, endMs: null }, preview: null };
    expect(fitSegments(stored, 3_500_000).credits).toEqual({ startMs: 3_400_000, endMs: null });
    expect(fitSegments(stored, 3_000_000).credits).toBeNull(); // un fichier plus court : le générique serait après la fin
    expect(fitSegments(stored, null).intro).toEqual({ startMs: 1000, endMs: 31_000 });
  });
});

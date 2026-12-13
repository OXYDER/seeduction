import { dubbedWhere, normalizeQuebec, quebecCandidateWhere, quebecVerdict } from './quebec';

const fiche = (m: Record<string, unknown>, origin: string | null = null) => ({ origin, metadata: m });
const CA = { countries: ['Canada'], languages: ['Français'] };

describe('section Québec Only : productions d\'ici', () => {
  it('lit le paramètre de l\'adresse', () => {
    for (const v of ['1', 'all', 'PROD', 'true']) expect(normalizeQuebec(v)).toBe(true);
    expect(normalizeQuebec('vfq')).toBeUndefined();
    expect(normalizeQuebec(undefined)).toBeUndefined();
  });

  it('l\'origine réglée à la main passe avant la fiche', () => {
    expect(quebecVerdict(fiche({}, 'Québec'))).toBe('yes');
    expect(quebecVerdict(fiche({ ...CA, originalLanguage: 'fr', originCountries: ['CA'] }, 'France'))).toBe('no');
  });

  it('fiche : canadienne ET tournée à l\'origine en français', () => {
    expect(quebecVerdict(fiche({ ...CA, originalLanguage: 'fr', originCountries: ['CA'] }))).toBe('yes');
    expect(quebecVerdict(fiche({ ...CA, originalLanguage: 'fr' }))).toBe('yes');
    // film canadien-anglais ou américain avec des répliques en français
    expect(quebecVerdict(fiche({ countries: ['Canada', 'United States of America'], languages: ['English', 'Français'], originalLanguage: 'en' }))).toBe('no');
    // film français coproduit par le Canada
    expect(quebecVerdict(fiche({ countries: ['France', 'Canada'], languages: ['Français'], originalLanguage: 'fr', originCountries: ['FR'] }))).toBe('no');
    expect(quebecVerdict(fiche({ countries: ['France', 'Canada'], languages: ['Français'], originalLanguage: 'fr' }))).toBe('no');
    expect(quebecVerdict(fiche({ countries: ['France'], languages: ['Français'], originalLanguage: 'fr' }))).toBe('no');
    expect(quebecVerdict(fiche({}))).toBe('no');
  });

  it('ancienne fiche sans langue originale : à vérifier seulement si le français y est parlé', () => {
    expect(quebecVerdict(fiche(CA))).toBe('unknown');
    expect(quebecVerdict(fiche({ countries: ['Canada'], languages: ['English'] }))).toBe('no');
    expect(quebecVerdict(fiche({ ...CA, originalLanguage: '' }))).toBe('no');
  });

  it('candidats : origine Québec, ou fiche canadienne sans origine choisie', () => {
    const w: any = quebecCandidateWhere();
    expect(w.OR[0]).toEqual({ origin: 'Québec' });
    expect(w.OR[1].AND).toEqual([{ origin: null }, { metadata: { path: ['countries'], array_contains: ['Canada'] } }]);
  });

  it('doublage : toutes les étiquettes qui contiennent la version québécoise', () => {
    const w: any = dubbedWhere();
    expect(w.language.in).toEqual(expect.arrayContaining(['VFQ']));
    expect(w.language.in.some((v: string) => /MULTI/i.test(v))).toBe(true);
    expect(w.language.in).not.toContain('MULTI.VFF');
  });
});

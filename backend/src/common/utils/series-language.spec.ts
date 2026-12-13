import { heardLanguage, keepLanguage, languageBreak } from './series-language';

describe('Langue d’une série', () => {
  it('prend la préférence quand la release la contient', () => {
    expect(heardLanguage('MULTI.VF2', 'vfq')).toBe('VFQ');
    expect(heardLanguage('MULTI.VF2', null)).toBe('VFF');
    expect(heardLanguage('TRUEFRENCH', 'vfq')).toBe('VFF');
    expect(heardLanguage('VOSTFR', 'vfq')).toBe('VO');
    expect(heardLanguage('MULTI.VFQ', 'vo')).toBe('VO');
    expect(heardLanguage('MULTI', 'vfq')).toBeNull();
    expect(heardLanguage(null, 'vfq')).toBeNull();
  });

  it('avertit seulement quand aucun épisode vu n’était dans cette langue', () => {
    expect(languageBreak('VFF', ['VFQ', 'VFQ'])).toBe('VFQ');
    expect(languageBreak('VFF', ['VFQ', 'VFF'])).toBeNull();
    expect(languageBreak('VFF', ['VF'])).toBeNull();
    expect(languageBreak('VO', ['VF'])).toBe('VF');
    expect(languageBreak(null, ['VFQ'])).toBeNull();
    expect(languageBreak('VFF', [null])).toBeNull();
  });

  it('garde la langue écoutée pour l’épisode suivant, si une version l’offre', () => {
    const options = [{ id: 'a', language: 'VFF' }, { id: 'b', language: 'MULTI.VFQ' }];
    expect(keepLanguage(options, 'VFQ', 'vff').map((o) => o.id)).toEqual(['b']);
    expect(keepLanguage(options, 'VOSTFR', 'vfq')).toEqual(options);
    expect(keepLanguage(options, null, 'vfq')).toEqual(options);
  });
});

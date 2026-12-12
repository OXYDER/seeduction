import { normalizeQuebec, quebecWhere } from './quebec';

describe('section Québec Only', () => {
  it('lit le paramètre de l\'adresse', () => {
    expect(normalizeQuebec('1')).toBe('all');
    expect(normalizeQuebec('all')).toBe('all');
    expect(normalizeQuebec('PROD')).toBe('prod');
    expect(normalizeQuebec('vfq')).toBe('vfq');
    expect(normalizeQuebec('autre')).toBeUndefined();
    expect(normalizeQuebec(undefined)).toBeUndefined();
  });

  it('production : origine Québec, ou fiche canadienne ET en français sans autre origine choisie', () => {
    const w: any = quebecWhere('prod');
    expect(w.OR[0]).toEqual({ origin: 'Québec' });
    const ficheBranch = w.OR[1].AND;
    expect(ficheBranch[0]).toEqual({ OR: [{ origin: null }, { origin: 'Québec' }] });
    expect(ficheBranch[1]).toEqual({ metadata: { path: ['countries'], array_contains: ['Canada'] } });
    expect(ficheBranch[2].OR.map((c: any) => c.metadata.array_contains[0])).toEqual(expect.arrayContaining(['Français', 'French']));
  });

  it('VFQ : toutes les étiquettes qui contiennent la version québécoise', () => {
    const w: any = quebecWhere('vfq');
    expect(w.language.in).toEqual(expect.arrayContaining(['VFQ']));
    expect(w.language.in.some((v: string) => /MULTI/i.test(v))).toBe(true);
  });

  it('tout : production ou VFQ', () => {
    const w: any = quebecWhere('all');
    expect(w.OR).toHaveLength(2);
  });
});

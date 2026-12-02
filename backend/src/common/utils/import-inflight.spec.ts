import { importEnd, importingExclusion, importingUploaders, importStart } from './import-inflight';

describe("envois de l'import en cours", () => {
  const t0 = 1_000_000;
  afterEach(() => { for (const id of importingUploaders(t0)) while (importingUploaders(t0).includes(id)) importEnd(id, t0); });

  it('ne cache rien quand aucun envoi n\'est en cours', () => {
    expect(importingExclusion(t0)).toEqual({});
  });

  it('cache le compte pendant un envoi, puis plus', () => {
    importStart('robot', t0);
    expect(importingExclusion(t0 + 1000)).toEqual({ uploaderId: { notIn: ['robot'] } });
    importEnd('robot', t0 + 2000);
    expect(importingExclusion(t0 + 3000)).toEqual({});
  });

  it('plusieurs envois en même temps : caché jusqu\'à la fin du dernier', () => {
    importStart('robot', t0); importStart('robot', t0 + 10);
    importEnd('robot', t0 + 100);
    expect(importingUploaders(t0 + 200)).toEqual(['robot']);
    importEnd('robot', t0 + 300);
    expect(importingUploaders(t0 + 400)).toEqual([]);
  });

  it('un envoi oublié ne cache plus rien après 10 minutes', () => {
    importStart('robot', t0);
    expect(importingUploaders(t0 + 11 * 60_000)).toEqual([]);
  });
});

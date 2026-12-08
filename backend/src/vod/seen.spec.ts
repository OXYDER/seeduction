import { seriesSeen, watchedThrough } from './vod.service';

describe('Déjà vu (coche sur l\'affiche)', () => {
  it('vu jusqu\'au bout : 90 % ou les 30 dernières secondes', () => {
    expect(watchedThrough({ positionSeconds: 5400, durationSeconds: 6000 })).toBe(true); // 90 %
    expect(watchedThrough({ positionSeconds: 5399, durationSeconds: 6000 })).toBe(false);
    expect(watchedThrough({ positionSeconds: 5975, durationSeconds: 6000 })).toBe(true);
    expect(watchedThrough({ positionSeconds: 5000, durationSeconds: null })).toBe(false); // durée inconnue : on ne sait pas
    expect(watchedThrough({ positionSeconds: 100, durationSeconds: 0 })).toBe(false);
  });

  it('une série est vue quand tous ses épisodes connus le sont', () => {
    const all = new Set(['1x1', '1x2', '1x3']);
    expect(seriesSeen(all, false, new Set(['1x1', '1x2', '1x3']))).toBe(true);
    expect(seriesSeen(all, false, new Set(['1x1', '1x2']))).toBe(false);
    expect(seriesSeen(all, false, new Set(['1x1', '1x2', '1x3', '2x1']))).toBe(true); // un épisode vu en trop ne gêne pas
  });

  it('un pack sans numéro d\'épisode, ou aucun épisode connu : pas de coche', () => {
    expect(seriesSeen(new Set(['1x1']), true, new Set(['1x1']))).toBe(false);
    expect(seriesSeen(new Set(), false, new Set(['1x1']))).toBe(false);
  });
});

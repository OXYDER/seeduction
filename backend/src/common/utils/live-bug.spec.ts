import { LOGO_B64_MAX, NO_GAME, bugBody, bugPayload, pickDelayed } from './live-bug';
import type { Game } from './nhl';

const game = (over: Partial<Game> = {}): Game => ({
  id: 1, date: '2026-12-01', startUtc: '2026-12-02T00:00:00Z', state: 'LIVE', kind: 'SAISON',
  home: { abbrev: 'MTL', name: 'Canadiens', score: 2, sog: 20 }, away: { abbrev: 'BOS', name: 'Bruins', score: 1, sog: 18 },
  venue: null, tv: [], period: '2e période', clock: { remaining: '12:34', running: true, intermission: false }, outcome: null, won: null, side: 'home', ...over,
});

describe('panneau incrusté dans la vidéo : lecture envoyée au relais', () => {
  it('match en cours : pointage du Canadien en premier, temps restant en secondes', () => {
    expect(bugPayload(game(), 4)).toEqual({ state: 'live', score: '2 – 1', mine: 'MTL', opp: 'BOS', period: '2e', remaining: 754, running: true, intermission: false, cheer: true, outcome: '', age: 4 });
  });
  it('quand le Canadien est visiteur, son pointage et son logo restent en premier', () => {
    const p = bugPayload(game({ side: 'away', home: { abbrev: 'BOS', name: 'Bruins', score: 3, sog: 1 }, away: { abbrev: 'MTL', name: 'Canadiens', score: 1, sog: 1 } }));
    expect(p.score).toBe('1 – 3');
    expect([p.mine, p.opp]).toEqual(['MTL', 'BOS']);
    expect(p.cheer).toBe(false);
  });
  it('« Go HABS Go! » à égalité, pas quand le Canadien tire de l\'arrière', () => {
    expect(bugPayload(game({ home: { abbrev: 'MTL', name: 'C', score: 0, sog: 0 }, away: { abbrev: 'BOS', name: 'B', score: 0, sog: 0 } })).cheer).toBe(true);
    expect(bugPayload(game({ home: { abbrev: 'MTL', name: 'C', score: 1, sog: 0 }, away: { abbrev: 'BOS', name: 'B', score: 2, sog: 0 } })).cheer).toBe(false);
  });
  it('avant le match : les logos et « avant-match », sans pointage ni chrono', () => {
    const p = bugPayload(game({ state: 'FUT', period: null, clock: null, home: { abbrev: 'MTL', name: 'C', score: null, sog: null }, away: { abbrev: 'BOS', name: 'B', score: null, sog: null } }));
    expect(p).toMatchObject({ state: 'pre', score: '', mine: 'MTL', opp: 'BOS', remaining: null, cheer: false });
  });
  it('match terminé : pointage final et issue, pas de « Go HABS Go! »', () => {
    expect(bugPayload(game({ state: 'FINAL', outcome: 'Final (prolongation)', clock: null }))).toMatchObject({ state: 'final', score: '2 – 1', outcome: 'Final (prolongation)', cheer: false, running: false });
  });
  it('aucun match, ou match reporté : rien à afficher', () => {
    expect(bugPayload(null)).toEqual(NO_GAME);
    expect(bugPayload(game({ state: 'PPD' }))).toEqual(NO_GAME);
  });
  it('temps restant illisible : null ; entracte signalé', () => {
    const p = bugPayload(game({ clock: { remaining: '', running: false, intermission: true } }));
    expect(p.remaining).toBeNull();
    expect(p.intermission).toBe(true);
  });
});

describe('retard du pointage dans la vidéo', () => {
  const h = [{ at: 1000 }, { at: 6000 }, { at: 11000 }];
  it('sans retard : la plus récente', () => expect(pickDelayed(h, 12000, 0)).toEqual({ at: 11000 }));
  it('avec un retard : la plus récente assez ancienne', () => expect(pickDelayed(h, 12000, 10000)).toEqual({ at: 1000 }));
  it('historique plus court que le retard : rien', () => expect(pickDelayed(h, 12000, 60000)).toBeNull());
});

describe('limite de taille du relais (nginx : 8 ko)', () => {
  const size = (b: object) => Buffer.byteLength(JSON.stringify(b));
  const p = bugPayload(game({ state: 'FINAL', outcome: 'Final (tirs de barrage)', clock: null }), 600);
  it('deux logos à la taille visée passent avec le pointage', () => {
    const b = bugBody(p, { mineLogo: 'a'.repeat(LOGO_B64_MAX), oppLogo: 'b'.repeat(LOGO_B64_MAX) });
    expect(b.mineLogo).toBeDefined();
    expect(b.oppLogo).toBeDefined();
    expect(size(b)).toBeLessThanOrEqual(8192);
  });
  it('des logos trop lourds sont laissés de côté, jamais le pointage', () => {
    const b = bugBody(p, { mineLogo: 'a'.repeat(4736), oppLogo: 'b'.repeat(3420) });
    expect(b).toMatchObject({ score: '2 – 1', state: 'final' });
    expect(b.oppLogo).toBeUndefined();
    expect(size(b)).toBeLessThanOrEqual(8192);
    expect(bugBody(p, { mineLogo: 'a'.repeat(9000), oppLogo: null })).toEqual(p);
  });
});

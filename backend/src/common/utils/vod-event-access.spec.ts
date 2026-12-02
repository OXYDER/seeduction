import { defaultEventConfig, eventOpensVod, normalizeEventConfig } from './event-themes';
import { vodAccess } from './vod';

describe('Seeduction TV ouvert pendant un événement', () => {
  const noel = new Date('2026-12-10T15:00:00Z');
  const member = { role: 'USER', founderAt: null, donorUntil: null };

  it('par défaut aucun événement n\'ouvre le catalogue', () => {
    expect(defaultEventConfig().events.noel.vod).toBe(false);
    expect(eventOpensVod(noel, defaultEventConfig())).toBeNull();
  });

  it('un événement en cours dont l\'ouverture est cochée renvoie son identifiant', () => {
    const cfg = normalizeEventConfig({ events: { noel: { vod: true } } });
    expect(eventOpensVod(noel, cfg)).toBe('noel');
  });

  it("la case est ignorée hors période, ou si l'événement est désactivé", () => {
    const cfg = normalizeEventConfig({ events: { noel: { vod: true } } });
    expect(eventOpensVod(new Date('2026-08-10T15:00:00Z'), cfg)).toBeNull();
    expect(eventOpensVod(noel, normalizeEventConfig({ events: { noel: { vod: true, enabled: false } } }))).toBeNull();
    expect(eventOpensVod(noel, normalizeEventConfig({ enabled: false, events: { noel: { vod: true } } }))).toBeNull();
  });

  it('la case se garde quand on enregistre sans la renvoyer', () => {
    const first = normalizeEventConfig({ events: { noel: { vod: true } } });
    expect(normalizeEventConfig({ events: { noel: { from: '12-02' } } }, first).events.noel.vod).toBe(true);
  });

  it('un membre ordinaire a accès pendant l\'événement, pas autrement', () => {
    expect(vodAccess(member, noel, null)).toBeNull();
    expect(vodAccess(member, noel, 'Noël')).toBe('event');
  });

  it('les autres raisons gardent la priorité', () => {
    expect(vodAccess({ role: 'ADMIN' }, noel, 'Noël')).toBe('staff');
    expect(vodAccess({ role: 'USER', founderAt: new Date() }, noel, 'Noël')).toBe('founder');
    expect(vodAccess(null, noel, 'Noël')).toBeNull();
  });
});

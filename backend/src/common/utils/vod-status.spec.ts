import { vodStatusLine } from './vod';

describe('statut affiché en haut de Seeduction TV', () => {
  const now = new Date('2026-12-04T12:00:00Z');

  it('un don a une date de fin, avec le compte à rebours la dernière semaine', () => {
    expect(vodStatusLine('donor', new Date('2027-03-15T16:00:00Z'), null, now)).toEqual({ title: 'VIP Donateur', detail: "jusqu'au 15 mars 2027" });
    expect(vodStatusLine('donor', new Date('2026-12-06T11:00:00Z'), null, now)?.detail).toMatch(/^jusqu'au 6 .+ · 2 j$/);
  });

  it('les autres statuts n\'expirent pas ; sans accès, rien', () => {
    expect(vodStatusLine('founder', new Date('2027-01-01'), null, now)).toEqual({ title: 'Membre fondateur', detail: 'sans expiration' });
    expect(vodStatusLine('event', null, 'Noël', now)).toEqual({ title: 'Ouvert à tous', detail: 'Noël' });
    expect(vodStatusLine(null, null, null, now)).toBeNull();
  });
});

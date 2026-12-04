import { broadcastFor, remindAt } from './hockey-app';

const at = (h: number, m = 0) => Date.UTC(2026, 11, 5, h, m);

describe('hockey dans Seeduction TV', () => {
  it('retrouve la diffusion du match, même avec un avant-match', () => {
    const near = { start: at(23, 30), end: at(23, 30) + 3 * 3600_000 };
    expect(broadcastFor(at(24), [near])).toBe(near);
    const long = { start: at(22), end: at(27) };
    expect(broadcastFor(at(24), [long])).toBe(long);
    expect(broadcastFor(at(24), [{ start: at(18), end: at(20) }])).toBeNull();
    expect(broadcastFor(NaN, [near])).toBeNull();
  });

  it('prévient avec les délais du site', () => {
    const rules = { allowed: true, broadcastMinutes: 10, preGameMinutes: 15 };
    const b = { start: at(23, 30), end: at(27) };
    expect(remindAt(at(24), b, rules)).toBe(at(23, 20));
    expect(remindAt(at(24), null, rules)).toBe(at(23, 45));
  });

  it('ne prévient pas si le membre ou le site a coupé l’avis', () => {
    expect(remindAt(at(24), null, { allowed: false, broadcastMinutes: 10, preGameMinutes: 15 })).toBeNull();
    expect(remindAt(at(24), null, { allowed: true, broadcastMinutes: 10, preGameMinutes: 0 })).toBeNull();
    expect(remindAt(at(24), { start: at(24), end: at(27) }, { allowed: true, broadcastMinutes: 0, preGameMinutes: 15 })).toBeNull();
  });
});

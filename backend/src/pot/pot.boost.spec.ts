import { potBoost, runningUntil, siteBoost } from './pot.boost';

const now = new Date('2026-12-05T12:00:00Z');
const w = (startsAt: string, endsAt: string) => ({ startsAt, endsAt });

describe('barre du pot commun', () => {
  it('suit les fenêtres qui se suivent, et rien avant leur début', () => {
    expect(runningUntil([w('2026-12-05T10:00:00Z', '2026-12-05T14:00:00Z'), w('2026-12-05T14:00:00Z', '2026-12-06T14:00:00Z')], now)).toBe('2026-12-06T14:00:00.000Z');
    expect(runningUntil([w('2026-12-05T13:00:00Z', '2026-12-05T14:00:00Z')], now)).toBeNull();
    expect(runningUntil([w('2026-12-04T10:00:00Z', '2026-12-04T14:00:00Z')], now)).toBeNull();
  });

  it('dit ce qui est en cours et les cadeaux de la période', () => {
    const fl = [w('2026-12-05T10:00:00Z', '2026-12-05T14:00:00Z')];
    const du = [w('2026-12-05T10:00:00Z', '2026-12-05T20:00:00Z')];
    const gifts = [{ ...fl[0], lines: ['50 points'] }, { ...w('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'), lines: ['vieux'] }];
    expect(potBoost(fl, du, gifts, now)).toEqual({ freeleechUntil: '2026-12-05T14:00:00.000Z', doubleUploadUntil: '2026-12-05T20:00:00.000Z', gifts: ['50 points'] });
    expect(potBoost([], [], gifts, now)).toBeNull();
  });
});

describe('barre pour tout freeleech du site', () => {
  const pot = { name: 'Le Pot', icon: '🍯' };
  const row = (title: string, createdById: string | null) => ({ title, createdById, message: 'Bon congé', startsAt: '2026-12-05T10:00:00Z', endsAt: '2026-12-05T14:00:00Z' });

  it("distingue le pot de l'équipe", () => {
    expect(siteBoost([row('🍯 Le Pot', null)], null, [], [], pot, now)).toMatchObject({ fromPot: true, name: 'Le Pot', message: null });
    expect(siteBoost([row('Congé des Fêtes', 'admin')], null, [], [], pot, now)).toMatchObject({ fromPot: false, name: 'Congé des Fêtes', message: 'Bon congé' });
  });

  it("couvre le freeleech lancé à la main, sans événement", () => {
    expect(siteBoost([], '2026-12-05T18:00:00Z', [], [], pot, now)).toMatchObject({ fromPot: false, name: 'Freeleech sur tout le site', freeleechUntil: '2026-12-05T18:00:00.000Z' });
    expect(siteBoost([], '2026-12-05T09:00:00Z', [], [], pot, now)).toBeNull();
  });
});

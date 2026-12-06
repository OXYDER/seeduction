import { DiceService } from './dice.service';

/** Le lancer gratuit quotidien ne se joue qu'une fois, même avec des requêtes simultanées. */
describe('jeux : pas de partie gratuite en double par requêtes simultanées', () => {
  it('dés : dix lancers gratuits en parallèle = un seul passe les vérifications', async () => {
    let started = 0;
    const prisma: any = {
      user: { findUnique: jest.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return { status: 'ACTIVE', createdAt: new Date(0), gamesOptOut: false, parentId: null }; }) },
      diceRoll: { count: jest.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return started; }) },
    };
    const settings: any = { get: jest.fn(async () => ({ dailyFree: { enabled: true, stake: 10, maxWin: 100 }, enabled: true })) };
    const svc = new DiceService(prisma, settings, { log: jest.fn() } as any);
    // La partie elle-même n'est pas l'objet du test : on compte seulement combien de requêtes arrivent jusqu'au bout des vérifications.
    (svc as any).rollChecked = jest.fn(async () => { started++; await new Promise((r) => setTimeout(r, 20)); return { ok: true }; });
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => svc.roll('acc', { kind: 'over', n: 7, daily: true })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(started).toBe(1);
  });
});

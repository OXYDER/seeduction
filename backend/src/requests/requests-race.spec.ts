import { RequestsService } from './requests.service';

/** La prime d'une demande n'est versée qu'une fois, même si plusieurs appels « comblent » la même demande en même temps. */
describe('demandes : pas de double paiement de la prime', () => {
  const build = () => {
    const state = { filled: false, points: 0, deleted: false };
    const tx: any = {
      torrentRequest: {
        updateMany: jest.fn(async ({ where }: any) => { await Promise.resolve(); if (where.filledById === null && state.filled) return { count: 0 }; state.filled = true; return { count: 1 }; }),
        deleteMany: jest.fn(async ({ where }: any) => { if (where.filledById === null && state.filled) return { count: 0 }; state.deleted = true; return { count: 1 }; }),
      },
      user: { update: jest.fn(async ({ data }: any) => { state.points += data.bonusPoints.increment; return {}; }) },
    };
    const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)), torrentRequest: { findUnique: jest.fn() } };
    const notifications: any = { notify: jest.fn(async () => undefined) };
    const badges: any = { checkAndAward: jest.fn(async () => undefined) };
    return { svc: new RequestsService(prisma, notifications, badges), state, prisma };
  };
  const request = { id: 'r1', title: 'Film', bounty: 50_000, requestedById: 'req' };
  const torrent = { id: 't1', name: 'Film.2020', uploaderId: 'up' };

  it('vingt appels en parallèle : une seule récompense', async () => {
    const { svc, state } = build();
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => (svc as any).complete(request, torrent, null, null)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(state.points).toBe(50_000);
  });

  it('supprimer une demande qui vient d\'être comblée ne rembourse pas le demandeur', async () => {
    const { svc, state, prisma } = build();
    state.filled = true;
    prisma.torrentRequest.findUnique.mockResolvedValue({ id: 'r1', requestedById: 'req', filledById: null, backers: 1, bounty: 50_000 });
    await expect(svc.remove('r1', { userId: 'req', role: 'USER' })).rejects.toThrow(/comblée/);
    expect(state.points).toBe(0);
  });
});

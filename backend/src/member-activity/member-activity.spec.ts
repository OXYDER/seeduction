import { MemberActivityService } from './member-activity.service';

const action = (over: Record<string, unknown> = {}) => ({ accountId: 'a', userId: 'a', category: 'view', action: 'Consulte un torrent', targetType: 'torrent', targetId: 't1', detail: null, ip: null, ...over });

describe('journal des actions écrit par lots', () => {
  const prisma = () => ({ memberActivity: { createMany: jest.fn(async () => ({ count: 0 })) } });

  it('ne touche pas à la base à chaque requête, puis écrit tout d’un coup avec l’heure de chaque action', async () => {
    const db = prisma();
    const s = new MemberActivityService(db as any);
    await s.record(action({ dedupeMs: 60_000 }));
    await s.record(action({ dedupeMs: 60_000 })); // la même consultation : une seule ligne
    await s.record(action({ targetId: 't2' }));
    expect(db.memberActivity.createMany).not.toHaveBeenCalled();
    await s.flush();
    expect(db.memberActivity.createMany).toHaveBeenCalledTimes(1);
    const rows = (db.memberActivity.createMany.mock.calls[0] as any)[0].data;
    expect(rows).toHaveLength(2);
    expect(rows[0].createdAt).toBeInstanceOf(Date);
    await s.flush();
    expect(db.memberActivity.createMany).toHaveBeenCalledTimes(1);
  });

  it('un échec d’écriture ne casse rien', async () => {
    const db = { memberActivity: { createMany: jest.fn(async () => { throw new Error('base'); }) } };
    const s = new MemberActivityService(db as any);
    await s.record(action());
    await expect(s.flush()).resolves.toBeUndefined();
  });
});

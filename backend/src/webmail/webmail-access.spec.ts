import { WebmailService } from './webmail.service';

const box = (id: string, allowedUserIds: string[], createdById = 'admin1') => ({ id, label: id, allowedUserIds, createdById });

function setup(boxes: any[], member: any = { id: 'm1', username: 'Marie' }) {
  const prisma = {
    user: { findFirst: jest.fn().mockResolvedValue(member) },
    mailbox: {
      findMany: jest.fn().mockResolvedValue(boxes),
      update: jest.fn(({ where, data }: any) => { Object.assign(boxes.find((b) => b.id === where.id), data); return Promise.resolve(); }),
    },
  };
  const audit = { log: jest.fn() };
  return { service: new WebmailService(prisma as any, audit as any), prisma, audit };
}

const admin = { userId: 'admin1', username: 'a', role: 'ADMIN' };

describe("boîtes courriel d'un membre de l'équipe", () => {
  it('donne plusieurs boîtes à la même personne et retire celles décochées', async () => {
    const boxes = [box('a', []), box('b', []), box('c', ['m1', 'x'])];
    const { service, audit } = setup(boxes);
    await expect(service.setMemberBoxes(admin, 'm1', ['a', 'b'])).resolves.toEqual({ ok: true, changed: 3 });
    expect(boxes.map((b) => b.allowedUserIds)).toEqual([['m1'], ['m1'], ['x']]);
    expect(audit.log).toHaveBeenCalledTimes(1);
  });

  it("ne touche pas aux boîtes qu'un autre administrateur a ajoutées", async () => {
    const boxes = [box('a', []), box('autre', ['m1'], 'admin2')];
    const { service, prisma } = setup(boxes);
    await service.setMemberBoxes(admin, 'm1', ['a']);
    expect(prisma.mailbox.update).toHaveBeenCalledTimes(1);
    expect(boxes[1].allowedUserIds).toEqual(['m1']);
  });

  it("refuse une personne qui n'est pas de l'équipe", async () => {
    const { service, prisma } = setup([box('a', [])], null);
    await expect(service.setMemberBoxes(admin, 'inconnu', ['a'])).rejects.toThrow('introuvable');
    expect(prisma.mailbox.update).not.toHaveBeenCalled();
  });
});

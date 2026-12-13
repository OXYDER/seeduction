import { MemberMailService } from './member-mail.service';

const DAY = 86_400_000;

/** Une base en mémoire, juste ce que la tâche d'inactivité lit et écrit. */
function setup(o: { sendOk?: boolean; seeding?: boolean; exempt?: boolean } = {}) {
  const now = new Date('2027-06-01T15:00:00Z');
  const user = { id: 'u1', username: 'Camille', email: 'camille@example.org', lastVisitAt: new Date(now.getTime() - 120 * DAY), createdAt: new Date(now.getTime() - 400 * DAY), status: 'ACTIVE' };
  let row: any = o.exempt ? { userId: 'u1', disableCount: 0, exemptAt: now } : null;
  const sent: string[] = [];
  const apply = (data: any) => { row = { userId: 'u1', disableCount: 0, ...row, ...data }; };
  const prisma: any = {
    user: { findMany: async () => (user.status === 'ACTIVE' ? [user] : []), update: async ({ data }: any) => Object.assign(user, data) },
    memberMail: {
      findMany: async () => (row ? [row] : []), findUnique: async () => row,
      upsert: async ({ create, update }: any) => apply(row ? update : create), update: async ({ data }: any) => apply(data),
    },
    mailLink: { create: async () => undefined },
    peer: { findMany: async () => (o.seeding ? [{ userId: 'u1' }] : []) },
    snatch: { findMany: async () => [] },
    $transaction: async (list: any[]) => Promise.all(list),
  };
  const mail: any = { enabled: true, siteUrl: () => 'https://site.example', send: async (_to: string, subject: string) => { if (o.sendOk === false) return false; sent.push(subject); return true; } };
  const svc = new MemberMailService(prisma, mail, {} as any, { log: async () => undefined } as any, {} as any, {} as any, {} as any);
  const start = new Date(now.getTime() - 300 * DAY);
  const runDays = async (from: number, to: number) => { for (let d = from; d <= to; d++) await svc.inactivity(start, { left: 100 }, new Date(now.getTime() + d * DAY)); };
  return { user, sent, runDays, row: () => row };
}

describe('Tâche d’inactivité', () => {
  it('avertit trois fois avant de désactiver', async () => {
    const s = setup();
    await s.runDays(0, 59);
    expect(s.user.status).toBe('ACTIVE');
    await s.runDays(60, 70);
    expect(s.user.status).toBe('DISABLED');
    expect(s.sent).toEqual(['On ne t’a pas vu depuis un mois', 'Ton compte sera désactivé dans un mois', 'Dernier rappel : il te reste une semaine', 'Ton compte est désactivé']);
    expect(s.row()).toMatchObject({ disableCount: 1, warn1At: null });
  });

  it('ne touche jamais un compte protégé par l\'équipe', async () => {
    const s = setup({ exempt: true });
    await s.runDays(0, 200);
    expect(s.user.status).toBe('ACTIVE');
    expect(s.sent).toEqual([]);
  });

  it('ne désactive personne quand les courriels ne partent pas', async () => {
    const s = setup({ sendOk: false });
    await s.runDays(0, 200);
    expect(s.user.status).toBe('ACTIVE');
  });

  it('remercie une seule fois le membre qui partage encore, sans jamais le désactiver', async () => {
    const s = setup({ seeding: true });
    await s.runDays(0, 200);
    expect(s.user.status).toBe('ACTIVE');
    expect(s.sent).toEqual(['Merci de continuer à partager']);
  });

  it('après une réactivation à la main par l’équipe, avertit de nouveau avant tout', async () => {
    const s = setup();
    await s.runDays(0, 70);
    s.user.status = 'ACTIVE';
    s.sent.length = 0;
    await s.runDays(71, 72);
    expect(s.user.status).toBe('ACTIVE');
    expect(s.sent).toEqual(['On ne t’a pas vu depuis un mois']);
  });
});

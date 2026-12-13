import { MemberMailService } from './member-mail.service';

const DAY = 86_400_000;
const now = new Date('2026-12-15T15:00:00Z');

/** Une petite base en mémoire : deux membres, un freeleech dans deux jours. */
function setup(rows: Record<string, any> = {}, config: any = {}) {
  const event = { id: 'e1', title: 'Freeleech des Fêtes', sendMail: true, createdAt: new Date(now.getTime() - DAY), startNotifiedAt: null as Date | null, startsAt: new Date(now.getTime() + 2 * DAY), endsAt: new Date(now.getTime() + 4 * DAY) };
  const users = [{ id: 'u1', username: 'Camille', email: 'camille@exemple.org' }, { id: 'u2', username: 'Alex', email: 'alex@exemple.org' }];
  const sent: { to: string; subject: string; text: string }[] = [];
  const notified: any[] = [];
  const prisma: any = {
    freeleechEvent: {
      findMany: async ({ where }: any) => (where.startNotifiedAt === null
        ? (!event.startNotifiedAt && event.startsAt <= where.startsAt.lte ? [event] : [])
        : (event.startsAt > where.startsAt.gt && event.startsAt <= where.startsAt.lte ? [event] : [])),
      updateMany: async ({ data }: any) => { if (data.sendMail !== undefined) { event.sendMail = data.sendMail; return { count: 1 }; } if (event.startNotifiedAt) return { count: 0 }; event.startNotifiedAt = data.startNotifiedAt; return { count: 1 }; },
    },
    user: { findMany: async () => users },
    memberMail: {
      findMany: async () => Object.entries(rows).map(([userId, r]) => ({ userId, ...r })),
      upsert: async ({ where, create, update }: any) => { rows[where.userId] = rows[where.userId] ? { ...rows[where.userId], ...update } : { ...create }; },
    },
  };
  const mail: any = { siteUrl: () => 'https://seeduction.example', send: async (to: string, subject: string, text: string) => { sent.push({ to, subject, text }); return true; } };
  const stored: Record<string, any> = { eventThemes: config };
  const settings: any = { get: async (k: string) => stored[k], set: async (k: string, v: any) => { stored[k] = v; } };
  const notifications: any = { notifyAll: async (n: any) => { notified.push(n); } };
  const service = new MemberMailService(prisma, mail, settings, {} as any, notifications, {} as any, {} as any);
  return { service, sent, notified, event, rows };
}

describe('Courriel avant un freeleech', () => {
  it('part une seule fois par membre, et annonce Seeduction TV quand elle est ouverte', async () => {
    const s = setup();
    await s.service.eventMails({ left: 10 }, now);
    await s.service.eventMails({ left: 10 }, new Date(now.getTime() + 3_600_000));
    expect(s.sent.map((m) => m.to)).toEqual(['camille@exemple.org', 'alex@exemple.org']);
    expect(s.sent[0].text).toContain('Seeduction TV est ouverte');
  });

  it('ne parle pas de Seeduction TV si le freeleech ne l’ouvre pas', async () => {
    const s = setup({}, { freeleechVod: false });
    await s.service.eventMails({ left: 10 }, now);
    expect(s.sent[0].text).not.toContain('Seeduction TV');
  });

  it('respecte le désabonnement et ne revient pas dans la même semaine', async () => {
    const s = setup({ u1: { events: false }, u2: { eventMailId: 'autre', eventMailAt: new Date(now.getTime() - 3 * DAY) } });
    await s.service.eventMails({ left: 10 }, now);
    expect(s.sent).toEqual([]);
  });

  it('coche une seule fois les événements déjà ajoutés, puis respecte le choix de l’équipe', async () => {
    const s = setup();
    s.event.sendMail = false;
    await s.service.enableEventMails(now);
    expect(s.event.sendMail).toBe(true);
    s.event.sendMail = false;
    await s.service.enableEventMails(now);
    expect(s.event.sendMail).toBe(false);
  });

  it('lancé sur-le-champ : ni courriel ni deuxième avis', async () => {
    const s = setup();
    s.event.startsAt = new Date(now.getTime() - 60_000);
    s.event.createdAt = s.event.startsAt;
    await s.service.eventMails({ left: 10 }, now);
    await s.service.eventStarts(now);
    expect(s.sent).toEqual([]);
    expect(s.notified).toEqual([]);
  });

  it('le jour même, une seule notification et aucun courriel', async () => {
    const s = setup();
    const start = new Date(s.event.startsAt.getTime() + 60_000);
    await s.service.eventStarts(start);
    await s.service.eventStarts(new Date(start.getTime() + 600_000));
    expect(s.notified).toHaveLength(1);
    expect(s.sent).toEqual([]);
  });
});

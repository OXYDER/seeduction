import { NotificationType } from '@prisma/client';
import { NOTIFICATION_CATEGORIES, NotificationsService, categoryOfType, extractMentions } from './notifications.service';

describe('catégories de notifications', () => {
  const keys = NOTIFICATION_CATEGORIES.map((c) => c.key as string);

  it('chaque type de notification a une catégorie connue', () => {
    for (const type of Object.values(NotificationType)) expect(keys).toContain(categoryOfType(type));
  });

  it('un seul onglet ne peut pas être coupé : le système (sanctions, sécurité)', () => {
    expect(NOTIFICATION_CATEGORIES.filter((c) => c.locked).map((c) => c.key)).toEqual(['system']);
  });

  it('exemples de rattachement', () => {
    expect(categoryOfType('MESSAGE')).toBe('messages');
    expect(categoryOfType('FORUM_REPLY')).toBe('forum');
    expect(categoryOfType('TORRENT_APPROVED')).toBe('torrents');
    expect(categoryOfType('REQUEST_FILLED')).toBe('requests');
    expect(categoryOfType('SUPPORT')).toBe('support');
    expect(categoryOfType('SYSTEM')).toBe('system');
  });
});

describe('@mentions dans un texte', () => {
  it('trouve les pseudos, sans doublon ni casse', () => {
    expect(extractMentions('Salut @Alice et @bob.lee, encore @alice !')).toEqual(['Alice', 'bob.lee']);
  });
  it('ignore les courriels, les adresses, les citations et le code', () => {
    const t = 'écris à jean@exemple.com ou https://site.org/@carl [quote=Dan]@dan avait dit[/quote] [code]@zoe[/code] mais @eve oui';
    expect(extractMentions(t)).toEqual(['eve']);
  });
  it('accepte accents, soulignés et ponctuation finale, 10 au plus', () => {
    expect(extractMentions('Merci @Léa_92, @Émile.')).toEqual(['Léa_92', 'Émile']);
    expect(extractMentions(Array.from({ length: 15 }, (_, i) => `@membre${i}`).join(' ')).length).toBe(10);
  });
  it("un @ seul ou trop court n'est pas un pseudo", () => {
    expect(extractMentions('un @ seul, @a et @')).toEqual([]);
  });
});

describe('notifications de but retardées pour le direct', () => {
  const make = () => {
    const calls: any[] = [];
    const prisma: any = { notification: { count: async (a: any) => { calls.push(a); return 0; }, findMany: async (a: any) => { calls.push(a); return []; } } };
    return { calls, svc: new NotificationsService(prisma) };
  };

  it("sans délai, aucune notification n'est cachée", async () => {
    const { calls, svc } = make();
    await svc.unreadCount('u1');
    await svc.unreadCount('u1', 0);
    expect(calls[0].where.AND).toEqual([]);
    expect(calls[1].where.AND).toEqual([]);
  });

  it('avec un délai, seules les notifications de but récentes sont cachées', async () => {
    const { calls, svc } = make();
    const before = Date.now();
    await svc.unreadCount('u1', 24);
    const or = calls[0].where.AND[0].OR;
    expect(or).toHaveLength(3);
    const cutoff: Date = or[0].createdAt.lte;
    expect(before - 24_000 - cutoff.getTime()).toBeLessThan(2000);
    expect(or[1]).toEqual({ groupKey: null }); // une notification sans groupe n est jamais cachée
    expect(or[2]).toEqual({ NOT: { groupKey: { startsWith: 'goal-' } } });
  });

  it('le délai est borné à 3 minutes et la liste le respecte aussi', async () => {
    const { calls, svc } = make();
    await svc.list('u1', { hold: 99999 });
    const cutoff: Date = calls[0].where.AND[0].OR[0].createdAt.lte;
    const age = Date.now() - cutoff.getTime();
    expect(age).toBeGreaterThanOrEqual(179_000);
    expect(age).toBeLessThan(182_000);
  });
});

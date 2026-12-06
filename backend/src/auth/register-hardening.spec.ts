import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

/** Inscription : le mot de passe n'est haché qu'après vérification du code, les faux codes sont limités par adresse IP, et les champs sont contrôlés. */
describe('inscription : protections', () => {
  const build = () => {
    const prisma: any = {
      user: { count: jest.fn(async () => 5), findFirst: jest.fn(async () => null) },
      inviteCode: { findUnique: jest.fn(async () => null) },
    };
    const settings: any = { get: jest.fn(async () => null) };
    const svc = new AuthService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any, { required: false } as any, settings);
    return svc;
  };
  const good = 'Un-Mot-De-Passe-Long-4821!';

  it('un faux code ne déclenche aucun hachage de mot de passe', async () => {
    const spy = jest.spyOn(bcrypt, 'hash');
    const svc = build();
    await expect(svc.register('FAUX', 'nouveau', 'a@b.ca', good, '1.2.3.4')).rejects.toThrow(/invalide/);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('au bout de 10 faux codes, l\'adresse IP est bloquée un moment', async () => {
    const svc = build();
    for (let i = 0; i < 10; i++) await expect(svc.register('FAUX' + i, 'nouveau', 'a@b.ca', good, '9.9.9.9')).rejects.toThrow(/invalide/);
    await expect(svc.register('FAUX11', 'nouveau', 'a@b.ca', good, '9.9.9.9')).rejects.toThrow(/Trop de tentatives/);
    // une autre adresse n'est pas touchée
    await expect(svc.register('FAUX', 'nouveau', 'a@b.ca', good, '8.8.8.8')).rejects.toThrow(/invalide/);
  });

  it('un code inconnu, utilisé ou expiré donne le même message', async () => {
    const svc = build();
    const prisma: any = (svc as any).prisma;
    const messages = new Set<string>();
    for (const row of [null, { used: true }, { disabled: true }, { used: false, disabled: false, useCount: 0, maxUses: 1, expiresAt: new Date(0) }]) {
      prisma.inviteCode.findUnique.mockResolvedValue(row);
      messages.add(await svc.register('X', 'nouveau', 'a@b.ca', good, null).then(() => 'ok', (e) => e.message));
    }
    expect(messages.size).toBe(1);
  });

  it('refuse un courriel à plusieurs adresses et un pseudo démesuré ou avec des espaces', async () => {
    const svc = build();
    await expect(svc.register('X', 'nouveau', 'a@b.ca,victime@c.ca', good)).rejects.toThrow(/Courriel invalide/);
    await expect(svc.register('X', 'x'.repeat(200), 'a@b.ca', good)).rejects.toThrow(/Pseudo invalide/);
    await expect(svc.register('X', 'deux mots', 'a@b.ca', good)).rejects.toThrow(/Pseudo invalide/);
  });
});

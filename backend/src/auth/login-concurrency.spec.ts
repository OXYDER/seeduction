import { UnauthorizedException } from '@nestjs/common';
import * as speakeasy from 'speakeasy';
import { AuthService } from './auth.service';

/** Les essais de connexion sont comptés avant la vérification : des essais simultanés ne contournent pas la limite. */
describe('connexion : essais simultanés et codes à usage unique', () => {
  const build = () => {
    const prisma: any = { user: { updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})) } };
    const audit: any = { log: jest.fn(async () => undefined) };
    const svc = new AuthService(prisma, { sign: () => 'jeton' } as any, {} as any, {} as any, audit, {} as any, { required: false } as any, { get: jest.fn(async () => null) } as any);
    return { svc, prisma };
  };

  it('200 mots de passe essayés en parallèle sur un compte : au plus 8 vérifications', async () => {
    const { svc } = build();
    const check = jest.fn(async () => { await new Promise((r) => setTimeout(r, 5)); throw new UnauthorizedException('Identifiants invalides'); });
    (svc as any).validateUser = check;
    const results = await Promise.allSettled(Array.from({ length: 200 }, (_, i) => svc.login('victime', 'essai' + i, undefined, '5.5.5.' + (i % 250))));
    expect(check.mock.calls.length).toBeLessThanOrEqual(8);
    expect(results.filter((r) => r.status === 'rejected' && /Trop de tentatives/.test(String((r as any).reason?.message))).length).toBeGreaterThanOrEqual(190);
  });

  it('les connexions réussies ne comptent pas contre la limite', async () => {
    const { svc } = build();
    (svc as any).validateUser = jest.fn(async () => ({ id: 'u1', username: 'ok', role: 'USER', passkey: 'k', status: 'ACTIVE', twoFactorEnabled: false, familyEnabled: false, mustResetPassword: false }));
    (svc as any).alertNewIp = jest.fn(async () => undefined);
    for (let i = 0; i < 60; i++) await expect(svc.login('ok', 'bon', undefined, '7.7.7.7')).resolves.toHaveProperty('accessToken');
  });

  it('un code 2FA déjà utilisé est refusé quand on le rejoue, un code de secours ne sert qu\'une fois', async () => {
    const { svc, prisma } = build();
    const secret = speakeasy.generateSecret().base32;
    const code = speakeasy.totp({ secret, encoding: 'base32' });
    const user = { id: 'u1', twoFactorSecret: secret, twoFactorRecovery: [] as string[] };
    expect(await (svc as any).verifySecondFactor(user, code)).toBe(true);
    expect(await (svc as any).verifySecondFactor(user, code)).toBe(false);
    // code de secours : si deux connexions arrivent en même temps, la base ne le consomme qu'une fois
    const { createHash } = await import('crypto');
    const hash = createHash('sha256').update('abcd-1234').digest('hex');
    const withRecovery = { ...user, twoFactorSecret: null, twoFactorRecovery: [hash] };
    prisma.user.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const both = await Promise.all([(svc as any).verifySecondFactor(withRecovery, 'abcd-1234'), (svc as any).verifySecondFactor(withRecovery, 'abcd-1234')]);
    expect(both.filter(Boolean)).toHaveLength(1);
  });
});

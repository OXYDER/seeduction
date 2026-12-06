import * as bcrypt from 'bcrypt';
import { FamilyService } from './family.service';

/** Un profil secondaire (enfant) ne doit jamais ouvrir le profil principal sans son NIP, ni en forçant le NIP par essais répétés. */
describe('Compte famille : un enfant ne peut pas ouvrir le profil principal', () => {
  const master = (pinHash: string | null) => ({ id: 'm', username: 'parent', role: 'USER', parentId: null, familyEnabled: true, status: 'ACTIVE', pinHash, pinFailures: 0, pinLockedUntil: null, profileBlocked: false, passkey: 'pk', profileName: null });
  const kid = { id: 'k', username: 'Léa·parent', role: 'USER', parentId: 'm', status: 'ACTIVE', pinHash: null, pinFailures: 0, pinLockedUntil: null, profileBlocked: false, profileName: 'Léa', profilePerms: null, profileType: 'KID' };

  const build = (pinHash: string | null) => {
    const prisma: any = {
      user: {
        findUnique: jest.fn(async () => master(pinHash)),
        findFirst: jest.fn(async () => kid),
        update: jest.fn(async () => ({})),
      },
      familyActivity: { create: jest.fn(async () => ({})), findFirst: jest.fn(async () => null) },
    };
    const jwt: any = { sign: jest.fn((payload: any) => JSON.stringify(payload)) };
    return { svc: new FamilyService(prisma, jwt), jwt };
  };

  it('refuse le profil principal sans NIP quand la demande vient d\'un autre profil', async () => {
    const { svc } = build(null);
    await expect(svc.select('m', 'm', '', null, true)).rejects.toThrow(/pas de NIP/);
  });

  it('laisse le propriétaire entrer sans NIP quand il vient de se connecter avec son mot de passe', async () => {
    const { svc } = build(null);
    await expect(svc.select('m', 'm', '', null, false)).resolves.toHaveProperty('accessToken');
  });

  it('exige le bon NIP depuis un autre profil', async () => {
    const { svc } = build(await bcrypt.hash('4821', 4));
    await expect(svc.select('m', 'm', '0000', null, true)).rejects.toThrow(/NIP incorrect/);
    await expect(svc.select('m', 'm', '4821', null, true)).resolves.toHaveProperty('accessToken');
  });

  it('bloque les essais répétés, même lancés en parallèle', async () => {
    const { svc } = build(await bcrypt.hash('4821', 4));
    const tries = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => svc.select('m', 'm', String(1000 + i), null, true)));
    const wrong = tries.filter((t) => t.status === 'rejected' && /NIP incorrect/.test(String((t as any).reason?.message))).length;
    const blocked = tries.filter((t) => t.status === 'rejected' && /Trop de tentatives/.test(String((t as any).reason?.message))).length;
    expect(wrong).toBeLessThanOrEqual(5);
    expect(blocked).toBeGreaterThanOrEqual(25);
    // le bon NIP est lui aussi refusé tant que la fenêtre n'est pas passée
    await expect(svc.select('m', 'm', '4821', null, true)).rejects.toThrow(/Trop de tentatives/);
  });

  it('le jeton obtenu en quittant un profil secondaire porte la marque « viaProfile »', async () => {
    const { svc, jwt } = build('x');
    await svc.exit('m', true);
    await svc.exit('m', false);
    expect(JSON.parse(jwt.sign.mock.results[0].value).viaProfile).toBe(true);
    expect(JSON.parse(jwt.sign.mock.results[1].value).viaProfile).toBeUndefined();
  });
});

describe('Compte famille : NIP des profils et essais simultanés', () => {
  it('30 essais en parallèle sur un profil : au plus 5 vérifications', async () => {
    const hash = await bcrypt.hash('4821', 4);
    const owner = { id: 'm', username: 'parent', role: 'USER', parentId: null, familyEnabled: true, status: 'ACTIVE', pinHash: null, pinFailures: 0, pinLockedUntil: null, profileBlocked: false, passkey: 'pk', profileName: null };
    const kid = { id: 'k', username: 'Léa·parent', role: 'USER', parentId: 'm', status: 'ACTIVE', pinHash: hash, pinFailures: 0, pinLockedUntil: null, profileBlocked: false, profileName: 'Léa', profilePerms: null, profileType: 'KID' };
    const prisma: any = { user: { findUnique: jest.fn(async () => owner), findFirst: jest.fn(async () => kid), update: jest.fn(async () => ({})) }, familyActivity: { create: jest.fn(async () => ({})), findFirst: jest.fn(async () => null) } };
    const svc = new FamilyService(prisma, { sign: jest.fn(() => 'jeton') } as any);
    const tries = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => svc.select('m', 'k', String(1000 + i), null, false)));
    const checked = tries.filter((x) => x.status === 'rejected' && /NIP incorrect/.test(String((x as any).reason?.message))).length;
    expect(checked).toBeLessThanOrEqual(5);
    await expect(svc.select('m', 'k', '4821', null, false)).rejects.toThrow(/Trop de tentatives/);
  });
});

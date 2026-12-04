import * as bcrypt from 'bcrypt';
import { VodAdultService } from './vod-adult.service';

/** Un compte en mémoire, avec juste ce que le service lit et écrit. */
function setup(over: Record<string, unknown> = {}) {
  const user: any = { showAdult: true, parentId: null, profilePerms: null, profileType: 'MASTER', adultPinHash: null, adultPinFailures: 0, adultPinLockedUntil: null, passwordHash: bcrypt.hashSync('motdepasse', 4), ...over };
  const prisma: any = { user: { findUnique: async () => ({ ...user }), update: async ({ data }: any) => { Object.assign(user, data); return user; } } };
  return { user, gate: new VodAdultService(prisma) };
}

const status = (p: Promise<unknown>) => p.then(() => 200, (e: any) => e.getStatus?.() ?? 500);

describe('section XXX : NIP et laissez-passer', () => {
  it('s’ouvre avec « 0000 » tant que le NIP n’est pas changé, et le laissez-passer vaut pour ce seul membre', async () => {
    const { gate } = setup();
    expect(await gate.state('u')).toEqual({ enabled: true, defaultPin: true, unlocked: false });
    expect(await status(gate.assertOpen('u', null))).toBe(423);
    const { pass } = await gate.unlock('u', '0000');
    expect(await status(gate.assertOpen('u', pass))).toBe(200);
    expect(await status(gate.assertOpen('autre', pass))).toBe(423);
    gate.lock(pass);
    expect(await status(gate.assertOpen('u', pass))).toBe(423);
  });

  it('n’existe pas sans le contenu adulte activé, ni pour un profil sans ce droit', async () => {
    for (const over of [{ showAdult: false }, { parentId: 'p', profilePerms: { adult: false } }]) {
      const { gate } = setup(over);
      expect((await gate.state('u')).enabled).toBe(false);
      expect(await status(gate.unlock('u', '0000'))).toBe(404);
      expect(await status(gate.assertOpen('u', 'x'))).toBe(404);
    }
  });

  it('refuse avec un code qui ne déconnecte pas, puis bloque après cinq essais', async () => {
    const { gate, user } = setup();
    for (let i = 0; i < 5; i++) expect(await status(gate.unlock('u', '1111'))).toBe(400);
    expect(user.adultPinLockedUntil).toBeInstanceOf(Date);
    expect(await status(gate.unlock('u', '0000'))).toBe(429);
  });

  it('change de NIP avec le NIP actuel ou le mot de passe, et referme les appareils', async () => {
    const { gate } = setup();
    const { pass } = await gate.unlock('u', '0000');
    expect(await status(gate.changePin('u', 'u', { newPin: '4821', currentPin: '9999' }))).toBe(400);
    await gate.changePin('u', 'u', { newPin: '4821', currentPin: '0000' });
    expect(await status(gate.assertOpen('u', pass))).toBe(423);
    expect(await status(gate.unlock('u', '0000'))).toBe(400);
    expect((await gate.unlock('u', '4821')).defaultPin).toBe(false);
    expect(await status(gate.changePin('u', 'u', { newPin: '12', currentPin: '4821' }))).toBe(400);
    expect(await status(gate.changePin('u', 'u', { newPin: '1357', password: 'faux' }))).toBe(400);
    await gate.changePin('u', 'u', { newPin: '1357', password: 'motdepasse' });
    expect(await status(gate.unlock('u', '1357'))).toBe(200);
  });
});

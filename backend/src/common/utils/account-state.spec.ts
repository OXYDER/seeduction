import { isShutOut } from './account-state';

describe('Compte désactivé et robot d\'import', () => {
  it('bloque un membre désactivé mais jamais le robot, qui seede les torrents importés', () => {
    expect(isShutOut({ status: 'DISABLED', profileType: 'MASTER' })).toBe(true);
    expect(isShutOut({ status: 'DISABLED' })).toBe(true);
    expect(isShutOut({ status: 'DISABLED', profileType: 'BOT' })).toBe(false);
    expect(isShutOut({ status: 'ACTIVE', profileType: 'MASTER' })).toBe(false);
  });
});

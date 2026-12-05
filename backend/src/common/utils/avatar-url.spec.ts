import { isAvatarUrl } from './avatar-url';

describe('adresse d’avatar', () => {
  it('accepte une image envoyée au site ou un dessin fourni', () => {
    expect(isAvatarUrl('/api/covers/abc-123.webp')).toBe(true);
    expect(isAvatarUrl('/avatars/renard.png')).toBe(true);
  });

  it('refuse le reste', () => {
    for (const bad of ['https://exemple.com/a.png', '//exemple.com/avatars/a.png', '/avatars/../api/x.png', '/avatars/a.svg', '/api/users/me', 'javascript:alert(1)']) expect(isAvatarUrl(bad)).toBe(false);
  });
});

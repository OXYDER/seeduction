import { categoriesFor, prefAllows } from './notifications.service';

describe('categoriesFor', () => {
  const keys = (role?: string) => categoriesFor(role).map((c) => c.key);
  it('un membre ne voit ni les types de l\'équipe ni ceux de l\'administration', () => {
    expect(keys('USER')).not.toContain('staff');
    expect(keys('USER')).not.toContain('admin');
    expect(keys(undefined)).toContain('system');
  });
  it('un modérateur voit « équipe » mais pas « administration »', () => {
    expect(keys('MODERATOR')).toContain('staff');
    expect(keys('SUPER_MODERATOR')).toContain('staff');
    expect(keys('MODERATOR')).not.toContain('admin');
  });
  it('un administrateur voit les deux', () => {
    expect(keys('ADMIN')).toEqual(expect.arrayContaining(['staff', 'admin']));
    expect(keys('OWNER')).toEqual(expect.arrayContaining(['staff', 'admin']));
  });
});

describe('prefAllows', () => {
  it('tout est permis par défaut', () => {
    expect(prefAllows(null, 'forum')).toBe(true);
    expect(prefAllows({}, 'admin')).toBe(true);
  });
  it('une catégorie décochée est coupée, les autres non', () => {
    expect(prefAllows({ forum: false }, 'forum')).toBe(false);
    expect(prefAllows({ forum: false }, 'messages')).toBe(true);
  });
  it("l'interrupteur général coupe tout sauf les catégories verrouillées (sanctions, sécurité du compte)", () => {
    expect(prefAllows({ all: false }, 'forum')).toBe(false);
    expect(prefAllows({ all: false }, 'admin')).toBe(false);
    expect(prefAllows({ all: false }, 'system')).toBe(true);
  });
  it('la catégorie verrouillée ne peut pas être coupée à la main', () => {
    expect(prefAllows({ system: false }, 'system')).toBe(true);
  });
});

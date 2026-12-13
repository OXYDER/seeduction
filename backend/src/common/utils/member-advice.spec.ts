import { advise, IDEAS, monthComment, type MemberFacts } from './member-advice';
import { middle, star, struggling } from './member-advice.fixtures';

describe('Banque d’idées', () => {
  it('ne dit jamais « torrent » ni « tracker »', () => {
    for (const idea of IDEAS) for (const text of idea.texts) for (const f of [star, middle, struggling]) {
      expect(text({ ...f, ratio: f.ratio ?? 1 })).not.toMatch(/torrent|tracker/i);
    }
  });

  it('retient au plus trois idées de chaque côté, adaptées au membre', () => {
    for (const f of [star, middle, struggling]) {
      const a = advise(f);
      expect(a.good.length).toBeLessThanOrEqual(3);
      expect(a.improve.length).toBeLessThanOrEqual(3);
      expect(a.good.length).toBeGreaterThan(0);
    }
    expect(advise(struggling).improve.join(' ')).toContain('avertissement');
    expect(advise(star).improve.join(' ')).not.toContain('avertissement');
    expect(monthComment(struggling)).toContain('surveiller');
    expect(monthComment(star)).toContain('Beau mois');
  });

  it('change de formulation d’un envoi à l’autre, et encourage même un membre sans activité', () => {
    expect(advise(star, 1).good).not.toEqual(advise(star, 0).good);
    const idle: MemberFacts = { ...middle, ratio: null, upload: 0, download: 0, seedDays: 0, seedingNow: 0, toComplete: 0, completed: 0, watched: 0, hnr: 1 };
    expect(advise(idle).good).toEqual(['Tu es là, et c’est déjà un bon départ.']);
  });
});

import { descriptionToBbcode, MAX_DESCRIPTION } from './description-format';
import { pruneEmptyLines } from './bbcode';

/** Textes conçus pour faire exploser les expressions régulières : chacun doit être traité (ou refusé) en une fraction de seconde. */
describe('textes hostiles : pas de blocage du serveur', () => {
  const fast = (fn: () => unknown) => { const t0 = Date.now(); try { fn(); } catch { /* un refus est une réponse valable */ } return Date.now() - t0; };

  it('les descriptions de torrent (BBCode, HTML, Markdown) restent rapides', () => {
    const n = 59_000;
    for (const text of ['[b='.repeat(n / 3), '<b '.repeat(n / 3), '['.repeat(n), '[a'.repeat(n / 2) + '](', '<details><summary>'.repeat(n / 18), '![' + 'x'.repeat(n)]) {
      expect(fast(() => descriptionToBbcode(text))).toBeLessThan(1500);
      expect(fast(() => descriptionToBbcode(text, 'html'))).toBeLessThan(1500);
      expect(fast(() => descriptionToBbcode(text, 'markdown'))).toBeLessThan(1500);
    }
  });

  it('refuse une description démesurée', () => {
    expect(() => descriptionToBbcode('a'.repeat(MAX_DESCRIPTION + 1))).toThrow(/trop longue/);
    expect(descriptionToBbcode('a'.repeat(1000))).toBe('a'.repeat(1000));
  });

  it('le générateur de modèles reste rapide sur une ligne pleine d\'espaces', () => {
    expect(fast(() => pruneEmptyLines('{a}:' + ' '.repeat(90_000) + 'x', {}))).toBeLessThan(500);
    expect(fast(() => pruneEmptyLines('{a}:' + '[/b]'.repeat(20_000) + ' ', {}))).toBeLessThan(500);
  });
});

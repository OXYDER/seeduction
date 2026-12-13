import { HOLD_NOTE_MAX, HOLD_REASONS, holdMessage, normalizeHold, presentationGaps } from './torrent-hold';

describe('Torrent en attente de correction', () => {
  it('garde les motifs connus, sans doublon, dans l\'ordre de la liste', () => {
    const h = normalizeHold({ reasons: ['nfo', 'noseed', 'nfo', 'inconnu', 42], note: '' });
    expect(h.reasons).toEqual(['noseed', 'nfo']);
  });

  it('accepte un message seul ou des motifs seuls', () => {
    expect(normalizeHold({ reasons: [], note: 'Le NFO est celui d\'un autre film' }).note).toContain('NFO');
    expect(normalizeHold({ reasons: ['fiche'] }).reasons).toEqual(['fiche']);
  });

  it('refuse une demande vide', () => {
    expect(() => normalizeHold({ reasons: [], note: '   ' })).toThrow();
    expect(() => normalizeHold({})).toThrow();
    expect(() => normalizeHold({ reasons: ['inconnu'] })).toThrow();
  });

  it('coupe un message trop long', () => {
    expect(normalizeHold({ note: 'x'.repeat(5000) }).note).toHaveLength(HOLD_NOTE_MAX);
  });

  it('compose le message envoyé au membre', () => {
    const m = holdMessage('Mon.Film.2024', { reasons: ['noseed', 'description'], note: 'Merci de revérifier', approveOnSeed: false }, 'Alice');
    expect(m).toContain('Mon.Film.2024');
    expect(m).toContain(HOLD_REASONS.noseed);
    expect(m).toContain(HOLD_REASONS.description);
    expect(m).toContain('Alice : « Merci de revérifier »');
  });

  it('n\'accepte l\'approbation automatique que pour « Pas de seed » seul', () => {
    expect(normalizeHold({ reasons: ['noseed'], approveOnSeed: true }).approveOnSeed).toBe(true);
    expect(normalizeHold({ reasons: ['noseed'] }).approveOnSeed).toBe(false);
    expect(() => normalizeHold({ reasons: ['noseed', 'category'], approveOnSeed: true })).toThrow();
    expect(holdMessage('Film', normalizeHold({ reasons: ['noseed'], approveOnSeed: true }), 'Alice')).toContain('approuvé automatiquement');
  });

  it('relève ce qui manque à la présentation ou une catégorie qui ne concorde pas', () => {
    const ok = { description: '[b]Synopsis[/b] : une histoire assez longue pour être utile.', coverImage: '/x.jpg', hasNfo: true, categoryKind: 'FILM', metaKind: 'movie', season: null };
    expect(presentationGaps(ok)).toEqual([]);
    expect(presentationGaps({ ...ok, description: '[b] [/b]', coverImage: null, hasNfo: false })).toEqual(['description', 'pochette', 'NFO']);
    expect(presentationGaps({ ...ok, metaKind: 'tv' })[0]).toContain('catégorie');
    expect(presentationGaps({ ...ok, categoryKind: 'SERIE' })[0]).toContain('catégorie');
    expect(presentationGaps({ ...ok, categoryKind: null, metaKind: null })).toEqual([]);
  });
});

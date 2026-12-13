import { scrubTerm } from './usage-scrub';
import { UsageService } from './usage.service';

const service = () => {
  const written: any[] = [];
  const prisma: any = {
    $transaction: (ops: any[]) => Promise.all(ops),
    usageStat: { upsert: (a: any) => { written.push(a); return Promise.resolve(); } },
  };
  return { usage: new UsageService(prisma), written };
};

describe('nettoyage des textes comptés', () => {
  it('garde une recherche ordinaire, tirets et année compris', () => {
    expect(scrubTerm('  The Office   S01 ')).toBe('the office s01');
    expect(scrubTerm('spider-man-no-way-home-2021')).toBe('spider-man-no-way-home-2021');
    expect(scrubTerm('pourquoi mon ratio baisse')).toBe('pourquoi mon ratio baisse');
  });

  it('retire ce qui désigne quelqu\'un ou ouvre un compte', () => {
    expect(scrubTerm('écris à jean.tremblay@exemple.ca svp')).toBe('écris à svp');
    expect(scrubTerm('merci @JeanT pour le film')).toBe('merci pour le film');
    expect(scrubTerm('passkey 0123456789abcdef0123456789abcdef ne marche pas')).toBe('passkey ne marche pas');
    expect(scrubTerm('clé 1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed refusée')).toBe('clé refusée');
    expect(scrubTerm('mon ip 192.168.1.20 est bloquée')).toBe('mon ip est bloquée');
    expect(scrubTerm('voir https://exemple.org/x?passkey=abc ici')).toBe('voir ici');
    expect(scrubTerm('mon numéro 5145551234')).toBe('mon numéro');
  });

  it('ne compte rien quand il ne reste rien', () => {
    expect(scrubTerm('@Jean')).toBeNull();
    expect(scrubTerm(42)).toBeNull();
    expect(scrubTerm('')).toBeNull();
  });
});

describe('compteurs', () => {
  it('additionne en mémoire et écrit une seule ligne par clé, sans membre', async () => {
    const { usage, written } = service();
    usage.record([{ kind: 'page', key: '/browse' }, { kind: 'page', key: '/browse', count: 2 }, { kind: 'torrent-miss', key: 'Dune 3' }]);
    expect(written).toHaveLength(0);
    await usage.flush();
    expect(written.map((w) => [w.create.kind, w.create.key, w.create.count])).toEqual([['page', '/browse', 3], ['torrent-miss', 'dune 3', 1]]);
    expect(Object.keys(written[0].create).sort()).toEqual(['count', 'day', 'key', 'kind', 'ms']);
  });

  it('ignore les genres inconnus, les clés mal formées et les compteurs exagérés', async () => {
    const { usage, written } = service();
    usage.record([
      { kind: 'slow', key: 'GET /x' }, { kind: 'question', key: 'invente une question' }, { kind: 'constructor', key: 'x' },
      { kind: 'page', key: '/torrents?search=secret' }, { kind: 'device', key: 'grille-pain' }, { kind: 'helpful', key: 'guide-vpn', count: 9999 },
    ]);
    usage.record('pas une liste');
    await usage.flush();
    expect(written.map((w) => [w.create.kind, w.create.key, w.create.count])).toEqual([['helpful', 'guide-vpn', 20]]);
  });
});

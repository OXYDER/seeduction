import { cleanMessage, errorSink, fingerprintOf, normalizeError, normalizeRoute, recordError } from './error-sink';

const PRISMA = "\nInvalid `this.prisma.importEvent.findMany()` invocation in\n/app/dist/importer/importer.service.js:181:40\n\n\n  178     return { retried: true };\n  179 }\n  180 events(sourceId, limit = 100) {\n→ 181     return this.prisma.importEvent.findMany(\nTimed out fetching a new connection from the connection pool. More info: http://pris.ly/d/connection-pool (Current connection pool timeout: 30, connection limit: 15)";

describe('cleanMessage', () => {
  it("garde le vrai motif d'une erreur Prisma et l'appel fautif, sans l'extrait de code", () => {
    const c = cleanMessage(PRISMA);
    expect(c.sql).toBe(true);
    expect(c.context).toBe('this.prisma.importEvent.findMany()');
    expect(c.message).toMatch(/^Timed out fetching a new connection from the connection pool/);
    expect(c.message).not.toContain('178');
  });
  it('reconnaît une erreur de base sans extrait de code', () => {
    expect(cleanMessage("Can't reach database server at `postgres:5432` (P1001)")).toMatchObject({ sql: true, code: 'P1001' });
    expect(cleanMessage('Cannot read properties of undefined').sql).toBe(false);
  });
});

describe('normalizeRoute', () => {
  it('retire les paramètres et les identifiants', () => {
    expect(normalizeRoute('/api/torrents/3f2a1b4c-1111-2222-3333-444455556666/files?x=1')).toBe('/api/torrents/:id/files');
    expect(normalizeRoute('/api/users/12345/profile')).toBe('/api/users/:id/profile');
    expect(normalizeRoute(undefined)).toBeUndefined();
  });
});

describe('normalizeError', () => {
  it('classe une erreur Prisma en « sql » même venue d\'une route, et garde la route', () => {
    const n = normalizeError({ category: 'api', message: PRISMA, route: '/api/importer/events?limit=80', status: 500 });
    expect(n.category).toBe('sql');
    expect(n.route).toBe('/api/importer/events');
    expect(n.code).toBeNull();
  });
  it('ne reclasse pas une erreur du navigateur ni une tâche', () => {
    expect(normalizeError({ category: 'site', message: 'Prisma' }).category).toBe('site');
    expect(normalizeError({ category: 'tache', message: PRISMA }).category).toBe('tache');
  });
  it('coupe les textes trop longs', () => {
    const n = normalizeError({ message: 'x'.repeat(5000), stack: 'y'.repeat(9000) });
    expect(n.message.length).toBe(600);
    expect(n.stack!.length).toBe(4000);
  });
});

describe('fingerprintOf', () => {
  const base = { category: 'api', level: 'error', route: '/api/a', context: null };
  it('ignore les identifiants et les nombres', () => {
    expect(fingerprintOf({ ...base, message: 'Torrent 123456 introuvable' })).toBe(fingerprintOf({ ...base, message: 'Torrent 987654 introuvable' }));
  });
  it('distingue des messages ou des routes différents', () => {
    expect(fingerprintOf({ ...base, message: 'a' })).not.toBe(fingerprintOf({ ...base, message: 'b' }));
    expect(fingerprintOf({ ...base, message: 'a' })).not.toBe(fingerprintOf({ ...base, route: '/api/b', message: 'a' }));
  });
});

describe('errorSink', () => {
  beforeEach(() => errorSink.clear());

  it('regroupe les erreurs identiques avec un compteur', () => {
    for (let i = 0; i < 5; i++) recordError({ category: 'api', message: `Échec ${1000 + i}`, route: '/api/x' });
    const all = errorSink.snapshot();
    expect(all).toHaveLength(1);
    expect(all[0].count).toBe(5);
  });

  it("ne lève jamais d'exception, même avec une entrée absurde", () => {
    expect(() => recordError({ message: undefined as any })).not.toThrow();
    expect(() => recordError(null as any)).not.toThrow();
  });

  it("donne ce qu'il reste à écrire, le remet en file en cas d'échec", () => {
    recordError({ message: 'a' }); recordError({ message: 'a' }); recordError({ message: 'b' });
    const first = errorSink.take();
    expect(first.map((x) => x.delta).sort()).toEqual([1, 2]);
    expect(errorSink.take()).toEqual([]);
    errorSink.restore(first);
    recordError({ message: 'a' });
    expect(errorSink.take().find((x) => x.entry.message === 'a')!.delta).toBe(3);
  });

  it('plafonne la mémoire', () => {
    for (let i = 0; i < 1200; i++) recordError({ message: `erreur-${'x'.repeat(i % 50)}-${String.fromCharCode(97 + (i % 26))}${i}`, context: `ctx${i}` });
    expect(errorSink.size()).toBeLessThanOrEqual(1000);
  });
});

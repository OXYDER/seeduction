import { isStandbyPing } from '../auth/strategies/jwt.strategy';
import { ONLINE_MS } from '../common/utils/vod-live';
import { STANDBY_WAIT_MS, VodLiveService } from './vod-live.service';

const KEY = 'appareil-0001';
const message = (over: Record<string, unknown> = {}) => ({ deviceKey: KEY, name: 'Télé Salon', kind: 'tv', appVersion: '1.7.12', ...over });
const standby = () => message({ standby: true });

function setup() {
  const writes: any[] = [];
  const prisma: any = {
    vodDevice: {
      upsert: async (args: any) => { writes.push(args); return { id: 'd1' }; },
      findFirst: async () => ({ id: 'd1', deviceKey: KEY }),
      delete: async () => ({}),
    },
    torrent: { findFirst: async () => ({ id: 't1' }), findMany: async () => [], findUnique: async () => null },
    vodWatch: { upsert: async () => ({}) },
  };
  const live = new VodLiveService(prisma, { adultCategoryIds: async () => [] } as any);
  return { live, writes };
}

/** Laisse passer les attentes internes (lectures « en base ») sans avancer l'horloge. */
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const watch = <T>(p: Promise<T>) => { const s: { value?: T; done: boolean } = { done: false }; void p.then((v) => { s.value = v; s.done = true; }); return s; };
const start = { type: 'start', torrentId: 't1', fileIndex: 0, title: 'Un film' };

describe('Seeduction TV : appareil toujours joignable (veille)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('la demande de veille attend, puis part à l’instant quand le site lance un titre', async () => {
    const { live } = setup();
    const answer = watch(live.ping('u', standby()));
    await tick();
    expect(answer.done).toBe(false);
    await live.command('u', 'd1', start);
    await tick();
    expect(answer.value?.standby).toBe(true);
    expect(answer.value?.commands.map((c) => c.type)).toEqual(['start']);
  });

  it('le match en direct peut être lancé sur un appareil qui ne joue rien', async () => {
    const { live } = setup();
    const answer = watch(live.ping('u', standby()));
    await tick();
    await live.command('u', 'd1', { type: 'live' });
    await tick();
    expect(answer.value?.commands.map((c) => c.type)).toEqual(['live']);
    await expect(live.command('u', 'd1', { type: 'pause' })).rejects.toThrow(); // les autres commandes exigent une lecture en cours
  });

  it('sans commande, elle répond après 25 s et l’appareil reste en ligne entre deux demandes', async () => {
    const { live } = setup();
    expect(STANDBY_WAIT_MS).toBeLessThan(ONLINE_MS);
    const answer = watch(live.ping('u', standby()));
    await tick();
    await jest.advanceTimersByTimeAsync(STANDBY_WAIT_MS - 1);
    expect(answer.done).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(answer.value).toEqual({ commands: [], standby: true });
    await jest.advanceTimersByTimeAsync(ONLINE_MS - 1000);
    await expect(live.command('u', 'd1', start)).resolves.toEqual({ ok: true });
    // la commande arrivée entre deux demandes est remise tout de suite à la suivante
    expect((await live.ping('u', standby())).commands.map((c) => c.type)).toEqual(['start']);
  });

  it('un appareil qui raccroche ne se fait pas remettre la commande : elle attend son retour', async () => {
    const { live } = setup();
    let gone = () => {};
    const first = watch(live.ping('u', standby(), (cb) => { gone = cb; }));
    await tick();
    gone();
    await tick();
    expect(first.value?.commands).toEqual([]);
    await live.command('u', 'd1', start);
    expect((await live.ping('u', standby())).commands).toHaveLength(1);
  });

  it('un autre message du même appareil libère la demande en attente et reçoit les commandes', async () => {
    const { live } = setup();
    const waiting = watch(live.ping('u', standby()));
    await tick();
    expect(await live.ping('u', message())).toEqual({ commands: [] });
    await tick();
    expect(waiting.value).toEqual({ commands: [], standby: true });
  });

  it('la veille n’efface pas une lecture en cours sur le même appareil', async () => {
    const { live } = setup();
    await live.ping('u', message({ playing: { torrentId: 't1', title: 'Un film', position: 10, duration: 100 } }));
    expect(await live.ping('u', standby())).toEqual({ commands: [], standby: true });
    expect(live.watchingNow()).toBe(1);
  });

  it('la veille n’écrit rien en base et ne compte pas comme une visite', async () => {
    const { live, writes } = setup();
    const call = async () => { void live.ping('u', standby()); await tick(); await jest.advanceTimersByTimeAsync(STANDBY_WAIT_MS); };
    for (let i = 0; i < 40; i++) await call(); // plus d'un quart d'heure
    expect(writes).toHaveLength(1);
    expect(writes[0].update).not.toHaveProperty('lastSeenAt');
    await live.ping('u', message()); // l'application est ouverte : la visite est notée
    expect(writes[1].update).toHaveProperty('lastSeenAt');

    expect(isStandbyPing({ method: 'POST', originalUrl: '/api/vod/devices/ping', body: { standby: true } })).toBe(true);
    expect(isStandbyPing({ method: 'POST', originalUrl: '/api/vod/devices/ping', body: {} })).toBe(false);
    expect(isStandbyPing({ method: 'POST', originalUrl: '/api/torrents', body: { standby: true } })).toBe(false);
  });
});

describe('Seeduction TV : application hors écran', () => {
  const device = async (over: Record<string, unknown>) => {
    const { live } = setup();
    (live as any).prisma.vodDevice.findMany = async () => [{ id: 'd1', name: 'Télé Salon', room: null, kind: 'tv', appVersion: '1.11.0', lastSeenAt: new Date() }];
    await live.ping('u', message(over));
    return (await live.devices('u'))[0];
  };

  it('reprend ce que dit l’appareil', async () => {
    expect(await device({ background: true, alone: false })).toMatchObject({ background: true, canOpenAlone: false });
    expect(await device({ background: false, alone: true })).toMatchObject({ background: false, canOpenAlone: true });
  });

  it('ancienne version : un message ordinaire compte comme à l’écran, la permission reste inconnue', async () => {
    expect(await device({})).toMatchObject({ background: false, canOpenAlone: null });
  });
});

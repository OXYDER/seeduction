import { FLUSH_SOON_MS, PeerStore } from './peer-store.service';
import { REPEAT_MS, TrackerService } from './tracker.service';

const GB = 1_000_000_000;

/** Fausse base : garde les pairs, compte les appels, et rejoue les écritures « ligne par ligne » du filet de sécurité. */
function fakeDb() {
  const state = { peers: [] as any[], uploaded: 0n, downloaded: 0n, batches: 0, calls: 0, failBatch: null as any };
  const torrent = { id: 't1', name: 'Film', size: BigInt(4 * GB), createdAt: new Date(0), uploaderId: 'other', freeleech: false, doubleUpload: false, status: 'APPROVED', diedAt: null, revivedByUserId: null, seeders: 1, leechers: 0, zeroSeedersSince: null, updatedAt: new Date() };
  const user = { id: 'u1', username: 'membre', passkey: 'key', role: 'USER', profileType: 'MAIN', status: 'ACTIVE', uploaded: 0n, downloaded: 0n, minRatio: 0.5, freeleechUntil: null };
  const call = <T>(v: T) => { state.calls++; return Promise.resolve(v); };
  const prisma: any = {
    user: {
      findUnique: () => call({ ...user, uploaded: state.uploaded, downloaded: state.downloaded }),
      updateMany: ({ data }: any) => ({ run: () => { state.uploaded += data.uploaded.increment; state.downloaded += data.downloaded.increment; } }),
    },
    torrent: { findUnique: () => call(torrent), update: () => call(torrent), updateMany: () => call({ count: 0 }) },
    personalFreeleech: { findUnique: () => call(null) },
    snatch: { findFirst: () => call(null), count: () => call(0), create: () => call({}), update: () => call({}) },
    peer: {
      findMany: ({ where }: any) => call(state.peers.filter((p) => !where.torrentId || p.torrentId === where.torrentId)),
      upsert: ({ create }: any) => ({ run: () => { state.peers = [...state.peers.filter((p) => p.peerId !== create.peerId), create]; } }),
      deleteMany: ({ where }: any) => ({ run: () => { state.peers = state.peers.filter((p) => p.peerId !== where.peerId); } }),
    },
    $executeRaw: (_s: TemplateStringsArray, ...values: any[]) => ({ raw: values }),
    $transaction: async (ops: any[]) => {
      state.calls++;
      if (ops.some((o) => o.raw)) {
        if (state.failBatch) throw state.failBatch;
        state.batches++;
        for (const o of ops) {
          const rows = JSON.parse(o.raw[0]);
          if (rows[0]?.up !== undefined) for (const r of rows) { state.uploaded += BigInt(r.up); state.downloaded += BigInt(r.down); }
          else if (rows[0]?.uploaded !== undefined) for (const r of rows) state.peers = [...state.peers.filter((p) => p.peerId !== r.peerId), { ...r, uploaded: BigInt(r.uploaded), downloaded: BigInt(r.downloaded), left: BigInt(r.left), lastAnnounceAt: new Date(r.lastAnnounceAt), createdAt: new Date(r.createdAt) }];
          else if (rows[0]?.peerId !== undefined) state.peers = state.peers.filter((p) => !rows.some((r: any) => r.peerId === p.peerId));
        }
      } else for (const o of ops) o.run?.();
    },
  };
  return { state, prisma };
}

function makeTracker(prisma: any) {
  const store = new PeerStore(prisma);
  const anticheat: any = { onAnnounce: jest.fn(), noteFlood: jest.fn() };
  const settings: any = { freeleechUntil: async () => null, doubleUploadActive: async () => false };
  return { store, anticheat, tracker: new TrackerService(prisma, settings, {} as any, anticheat, store) };
}

const announce = (over: Partial<Parameters<TrackerService['announce']>[0]> = {}) => ({ infoHash: 'abc', peerId: '-qB4600-aaaaaaaaaaaa', passkey: 'key', ip: '1.2.3.4', port: 5000, uploaded: 0, downloaded: 0, left: 0, ...over });

describe('PeerStore : le tracker garde les pairs en mémoire et écrit par lots', () => {
  let now = Date.now();
  beforeEach(() => { now = Date.now(); jest.spyOn(Date, 'now').mockImplementation(() => now); jest.useFakeTimers({ now, doNotFake: ['nextTick', 'setImmediate'] }); });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });
  const later = (ms: number) => { now += ms; jest.setSystemTime(now); };

  it('crédite exactement la différence, en un seul lot', async () => {
    const { state, prisma } = fakeDb();
    const { tracker, store } = makeTracker(prisma);
    await tracker.announce(announce({ event: 'started' }));
    later(REPEAT_MS + 1000);
    await tracker.announce(announce({ uploaded: 3 * GB }));
    expect(state.uploaded).toBe(0n); // pas encore écrit
    await store.flush();
    expect(state.uploaded).toBe(BigInt(3 * GB));
    expect(state.batches).toBe(1);
    expect(state.peers).toHaveLength(1);
    await store.flush(); // rien de neuf : rien n'est écrit ni recrédité
    expect(state.batches).toBe(1);
    expect(state.uploaded).toBe(BigInt(3 * GB));
  });

  it('une annonce répétée trop tôt ne touche pas à la base, et rien n’est perdu', async () => {
    const { state, prisma } = fakeDb();
    const { tracker, store, anticheat } = makeTracker(prisma);
    await tracker.announce(announce({ event: 'started' }));
    const before = state.calls;
    later(30_000);
    const res = await tracker.announce(announce({ uploaded: GB }));
    expect(state.calls).toBe(before);
    expect(res).toMatchObject({ complete: 1, incomplete: 0, interval: 1800, minInterval: 900 });
    expect(anticheat.noteFlood).toHaveBeenCalledTimes(1);
    later(30_000);
    await tracker.announce(announce({ uploaded: GB }));
    expect(anticheat.noteFlood).toHaveBeenCalledTimes(1); // le signal est limité
    later(REPEAT_MS);
    await tracker.announce(announce({ uploaded: 2 * GB }));
    await store.flush();
    expect(state.uploaded).toBe(BigInt(2 * GB));
  });

  it('un événement est toujours traité, même juste après une annonce', async () => {
    const { state, prisma } = fakeDb();
    const { tracker, store } = makeTracker(prisma);
    await tracker.announce(announce({ event: 'started' }));
    await store.flush();
    later(10_000);
    await tracker.announce(announce({ event: 'stopped', uploaded: GB }));
    await store.flush();
    expect(state.peers).toHaveLength(0);
    expect(state.uploaded).toBe(BigInt(GB));
  });

  it('deux annonces simultanées du même pair ne comptent qu’une fois', async () => {
    const { state, prisma } = fakeDb();
    const { tracker, store } = makeTracker(prisma);
    await tracker.announce(announce({ event: 'started' }));
    later(REPEAT_MS + 1000);
    await Promise.all([tracker.announce(announce({ uploaded: GB })), tracker.announce(announce({ uploaded: GB }))]);
    await store.flush();
    expect(state.uploaded).toBe(BigInt(GB));
  });

  it('après un arrêt brutal avant l’écriture, le volume est crédité une seule fois', async () => {
    const { state, prisma } = fakeDb();
    const first = makeTracker(prisma);
    await first.tracker.announce(announce({ event: 'started' }));
    await first.store.flush();
    later(REPEAT_MS + 1000);
    await first.tracker.announce(announce({ uploaded: 2 * GB })); // jamais écrit : le serveur s'arrête ici
    const second = makeTracker(prisma);
    later(REPEAT_MS + 1000);
    await second.tracker.announce(announce({ uploaded: 5 * GB }));
    await second.store.flush();
    expect(state.uploaded).toBe(BigInt(5 * GB));
  });

  it('base indisponible : tout reste en attente puis part au lot suivant', async () => {
    const { state, prisma } = fakeDb();
    const { tracker, store } = makeTracker(prisma);
    await tracker.announce(announce({ event: 'started' }));
    later(REPEAT_MS + 1000);
    await tracker.announce(announce({ uploaded: GB }));
    state.failBatch = Object.assign(new Error("Can't reach database server"), { code: 'P1001' });
    await store.flush();
    expect(state.uploaded).toBe(0n);
    expect(store.pendingCredit('u1').up).toBe(BigInt(GB));
    state.failBatch = null;
    await store.flush();
    expect(state.uploaded).toBe(BigInt(GB));
    expect(state.peers).toHaveLength(1);
  });

  it('écriture groupée refusée : reprise ligne par ligne', async () => {
    const { state, prisma } = fakeDb();
    const { tracker, store } = makeTracker(prisma);
    await tracker.announce(announce({ event: 'started' }));
    later(REPEAT_MS + 1000);
    await tracker.announce(announce({ uploaded: GB }));
    state.failBatch = new Error('syntax error at or near "x"');
    await store.flush();
    expect(state.uploaded).toBe(BigInt(GB));
    expect(state.peers).toHaveLength(1);
  });

  it('Seeduction TV : un début et un arrêt de lecture sont écrits en quelques secondes', async () => {
    const { state, prisma } = fakeDb();
    const { tracker } = makeTracker(prisma);
    await tracker.announce(announce({ event: 'started', vod: true }));
    expect(state.peers).toHaveLength(0);
    await jest.advanceTimersByTimeAsync(FLUSH_SOON_MS);
    expect(state.peers).toHaveLength(1);
    await tracker.announce(announce({ event: 'stopped', vod: true }));
    await jest.advanceTimersByTimeAsync(FLUSH_SOON_MS);
    expect(state.peers).toHaveLength(0);
  });

  it('le ratio minimum tient compte du téléchargement pas encore écrit', async () => {
    const { prisma } = fakeDb();
    const { tracker } = makeTracker(prisma);
    await tracker.announce(announce({ event: 'started', left: 3 * GB }));
    later(REPEAT_MS + 1000);
    await tracker.announce(announce({ left: GB, downloaded: 50 * GB }));
    later(REPEAT_MS + 1000);
    await expect(tracker.announce(announce({ left: GB / 2, downloaded: 51 * GB }))).rejects.toThrow('Ratio insuffisant');
  });
});

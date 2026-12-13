import { STALL_PER_ACCOUNT, VodStallService } from './vod-stall.service';

const viewer: any = { userId: 'viewer', accountId: 'viewer' };

function setup(over: { seeders?: string[]; recentSnatch?: boolean; snatchers?: string[]; torrent?: Record<string, unknown> } = {}) {
  const torrent: any = { id: 't1', name: 'La Petite Vie S05E01', status: 'APPROVED', uploaderId: 'up', stallAlertAt: null, reseedRequestedAt: null, updatedAt: new Date(0), ...over.torrent };
  const prisma: any = {
    torrent: {
      findUnique: async () => ({ ...torrent }),
      updateMany: async ({ where, data }: any) => {
        if (where.stallAlertAt !== torrent.stallAlertAt) return { count: 0 };
        Object.assign(torrent, data);
        return { count: 1 };
      },
    },
    peer: { findMany: async () => (over.seeders ?? ['seed']).map((userId) => ({ userId })) },
    snatch: {
      findFirst: async () => (over.recentSnatch ? { id: 's' } : null),
      findMany: async () => (over.snatchers ?? ['a', 'b']).map((userId) => ({ userId })),
    },
  };
  const sent: any[] = [];
  const service = new VodStallService(prisma, { notify: async (n: any) => { sent.push(n); } } as any);
  return { service, sent, torrent };
}
const settle = () => new Promise((r) => setImmediate(r));

describe('Avis à l’uploader (vidéo qui ne démarre pas)', () => {
  it('avertit l’uploader et demande un reseed, une seule fois dans la journée', async () => {
    const { service, sent, torrent } = setup();
    expect(await service.warn(viewer, 't1')).toEqual({ state: 'sent', reseed: 2 });
    await settle();
    expect(sent.map((n) => n.userId)).toEqual(['up', 'a', 'b']);
    expect(JSON.stringify(sent)).not.toContain('viewer');
    expect(torrent.updatedAt).toEqual(new Date(0));
    expect(await service.warn(viewer, 't1')).toEqual({ state: 'already', reseed: 0 });
    await settle();
    expect(sent).toHaveLength(3);
  });

  it('peut recommencer le lendemain', async () => {
    const { service } = setup({ torrent: { stallAlertAt: new Date(Date.now() - 2 * 86400_000) } });
    expect((await service.warn(viewer, 't1')).state).toBe('sent');
  });

  it('ne dit rien quand la panne peut venir d’ailleurs', async () => {
    for (const over of [{ seeders: ['x', 'y'] }, { recentSnatch: true }, { seeders: ['viewer'] }, { torrent: { status: 'PENDING' } }]) {
      const { service, sent } = setup(over);
      expect(await service.warn(viewer, 't1')).toEqual({ state: 'no', reseed: 0 });
      expect(sent).toHaveLength(0);
    }
  });

  it('avertit aussi quand plus personne ne partage, même après un téléchargement récent', async () => {
    const { service } = setup({ seeders: [], recentSnatch: true });
    expect((await service.warn(viewer, 't1')).state).toBe('sent');
  });

  it('ne répète pas une demande de reseed déjà partie aujourd’hui', async () => {
    const { service, sent } = setup({ torrent: { reseedRequestedAt: new Date() } });
    expect(await service.warn(viewer, 't1')).toEqual({ state: 'sent', reseed: 0 });
    await settle();
    expect(sent.map((n) => n.userId)).toEqual(['up']);
  });

  it('limite le nombre d’avis qu’un compte peut envoyer par jour', async () => {
    const { service, torrent } = setup();
    for (let i = 0; i < STALL_PER_ACCOUNT; i++) { torrent.stallAlertAt = null; expect((await service.warn(viewer, 't1')).state).toBe('sent'); }
    torrent.stallAlertAt = null;
    expect((await service.warn(viewer, 't1')).state).toBe('no');
  });
});

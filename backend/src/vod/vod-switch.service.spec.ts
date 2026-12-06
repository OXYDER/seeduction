import { StreamService } from '../stream/stream.service';
import { VodService } from './vod.service';

const GB = 1e9;
const film = (id: string, over: any = {}) => ({ id, name: `Un.Film.2024.${id}`, season: null, episode: null, fileList: [{ path: `${id}.mkv`, size: 4 * GB }], size: 4 * GB, seeders: 3, status: 'APPROVED', resolution: '1080p', language: 'VFF', durationMinutes: 100, metadata: {}, ...over });

function vod(current: any, others: any[]) {
  const service = Object.create(VodService.prototype) as any;
  service.assertAccess = async () => 'donor';
  service.prisma = { torrent: { findUnique: async () => current } };
  service.loadGroup = async () => ({ rows: others });
  return service as VodService;
}
const viewer = { userId: 'u', accountId: 'u' } as any;

describe('que proposer quand une version bloque', () => {
  it('dit combien partagent encore la version et propose la plus proche et une plus légère', async () => {
    const r = await vod(film('a', { seeders: 0 }), [film('b'), film('c', { resolution: '720p', size: 2 * GB, fileList: [{ path: 'c.mkv', size: 2 * GB }] })]).alternatives(viewer, 'a', '0');
    expect(r.removed).toBe(false);
    expect(r.seeders).toBe(0);
    expect(r.bitrateMbps).toBe(5.3);
    expect(r.best?.torrentId).toBe('b');
    expect(r.lighter?.torrentId).toBe('c');
  });

  it('reconnaît une version retirée du site', async () => {
    const r = await vod(film('a', { status: 'REJECTED' }), [film('b')]).alternatives(viewer, 'a', '0');
    expect(r.removed).toBe(true);
    expect(r.best?.torrentId).toBe('b');
  });

  it('ne propose rien pour une release supprimée', async () => {
    await expect(vod(null, []).alternatives(viewer, 'a', '0')).resolves.toMatchObject({ removed: true, best: null, lighter: null });
  });
});

describe('la position suit d’une version à l’autre', () => {
  function stream(own: any, elsewhere: any[]) {
    const service = Object.create(StreamService.prototype) as any;
    service.positionOwner = async (id: string) => id;
    service.prisma = {
      user: { findUnique: async () => ({ id: 'u', parentId: null }) },
      torrent: { findUnique: async () => ({ name: 'Show.S01E02.1080p', season: '1', episode: '2', fileList: [], metaSource: 'tmdb', metaExternalId: '7' }) },
      playbackPosition: { findUnique: async () => own, findMany: async () => elsewhere },
    };
    return service as StreamService;
  }
  const watched = (name: string, positionSeconds: number) => ({ fileIndex: 0, positionSeconds, durationSeconds: 2700, torrent: { name, season: null, episode: null, fileList: [] } });

  it('reprend la position du même épisode sur une autre version', async () => {
    await expect(stream(null, [watched('Show.S01E03.720p', 900), watched('Show.S01E02.720p', 600)]).resumeByPasskey('cle', 't', 0))
      .resolves.toEqual({ positionSeconds: 600, durationSeconds: 2700, otherVersion: true });
  });

  it('garde la sienne quand rien de plus récent n’existe ailleurs', async () => {
    await expect(stream({ positionSeconds: 300, durationSeconds: 2700, updatedAt: new Date() }, []).resumeByPasskey('cle', 't', 0))
      .resolves.toEqual({ positionSeconds: 300, durationSeconds: 2700 });
  });
});

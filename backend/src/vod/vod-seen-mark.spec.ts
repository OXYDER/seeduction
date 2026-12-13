import { isFinished } from '../common/utils/watch-progress';
import { VodService } from './vod.service';

const viewer = { userId: 'moi', accountId: 'moi' } as any;

function run(torrent: any, mine: any[], fileIndex?: number) {
  const saved: any[] = [];
  const prisma = {
    torrent: { findUnique: async () => torrent },
    playbackPosition: { findMany: async () => mine, upsert: async (a: any) => { saved.push(a.create); } },
  };
  return VodService.prototype.setSeen.call({ prisma } as any, viewer, 'a', fileIndex).then(() => saved);
}

const episode = { id: 'a', status: 'APPROVED', metaSource: 'tmdb', metaExternalId: '7', season: '01', episode: '02', category: { contentKind: 'SERIE' } };

describe('Marquer comme vu', () => {
  it('met la position à la fin, sans passer pour une lecture en cours', async () => {
    const [p] = await run(episode, [{ torrentId: 'a', fileIndex: 0, durationSeconds: 2600 }]);
    expect(isFinished(p)).toBe(true);
    expect(p.durationSeconds).toBe(2600);
    expect(Date.now() - p.updatedAt.getTime()).toBeGreaterThan(10_000);
  });

  it('marque aussi les autres versions commencées, la version choisie en dernier', async () => {
    const saved = await run(episode, [{ torrentId: 'b', fileIndex: 0, durationSeconds: 2500 }], 3);
    expect(saved.map((p) => [p.torrentId, p.fileIndex])).toEqual([['b', 0], ['a', 3]]);
    expect(saved[1].updatedAt.getTime()).toBeGreaterThan(saved[0].updatedAt.getTime());
    expect(saved.every((p) => isFinished(p))).toBe(true);
  });

  it('« non vu » efface la version choisie et les autres', async () => {
    let where: any;
    const prisma = {
      torrent: { findUnique: async () => episode },
      playbackPosition: { findMany: async () => [{ torrentId: 'b', fileIndex: 0, durationSeconds: 2500 }], deleteMany: async (a: any) => { where = a.where; } },
    };
    await VodService.prototype.setSeen.call({ prisma } as any, viewer, 'a', 2, false);
    expect(where).toEqual({ userId: 'moi', OR: [{ torrentId: 'b', fileIndex: 0 }, { torrentId: 'a', fileIndex: 2 }] });
  });

  it('refuse un titre introuvable', async () => {
    await expect(run(null, [])).rejects.toThrow('Titre introuvable');
  });
});

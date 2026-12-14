import { isNewEpisode, notifyPodcastNews, notifyTorrentNews } from './favorite-news';

const ep = (season: string, episode: string | null = null) => ({ season, episode });

describe('nouveautés des favoris', () => {
  it('ne compte que ce que le site n’avait pas encore', () => {
    expect(isNewEpisode(ep('2', '05'), [ep('2', '4'), ep('1', '10')])).toBe(true);
    expect(isNewEpisode(ep('2', '05'), [ep('2', '5')])).toBe(false); // une autre qualité
    expect(isNewEpisode(ep('1', '03'), [ep('2', '1')])).toBe(false); // vieil épisode ajouté
    expect(isNewEpisode(ep('2', '05'), [ep('2')])).toBe(false); // le coffret de la saison est déjà là
    expect(isNewEpisode(ep('3'), [ep('2', '10')])).toBe(true);
    expect(isNewEpisode({ season: null, episode: null }, [])).toBe(false);
  });

  it('prévient le compte une seule fois pour un balado, même gardé par deux profils', async () => {
    const sent: any[] = [];
    const prisma: any = {
      podcastFavorite: { findMany: async () => [{ userId: 'enfant' }, { userId: 'parent' }] },
      podcastEpisodeFavorite: { findMany: async () => [] },
      user: { findMany: async () => [{ id: 'enfant', parentId: 'parent' }, { id: 'parent', parentId: null }] },
      podcast: { findUnique: async () => ({ title: 'Émission', hidden: false }) },
    };
    const notifications = { notify: async (n: any) => { sent.push(n); return n; } };
    expect(await notifyPodcastNews(prisma, notifications, 'a', [{ title: 'Nouveau', publishedAt: new Date() }])).toBe(1);
    expect(sent[0]).toMatchObject({ userId: 'parent', category: 'favorites', title: '🎙 Nouvel épisode : Émission', body: 'Nouveau' });
    expect(await notifyPodcastNews(prisma, notifications, 'a', [{ title: 'Archive', publishedAt: new Date('2020-01-01') }])).toBe(0);
  });

  it('prévient pour un nouvel épisode de série, sauf ceux qui la suivent déjà', async () => {
    const sent: any[] = [];
    const torrent = { id: 't5', name: 'Série S01E05', season: '1', episode: '5', metaSource: 'tmdb', metaExternalId: '9', metadata: { kind: 'tv' }, uploaderId: 'u0' };
    const prisma: any = {
      torrent: { findUnique: async () => torrent, findMany: async () => [ep('1', '4')] },
      favorite: { findMany: async () => [{ userId: 'u1' }, { userId: 'u2' }] },
      vodEpisodeFavorite: { findMany: async () => [{ userId: 'u3' }] },
      seriesFollow: { findMany: async () => [{ userId: 'u2' }] },
      user: { findMany: async ({ where }: any) => where.id.in.map((id: string) => ({ id, parentId: null })) },
    };
    await notifyTorrentNews(prisma, { notify: async (n: any) => { sent.push(n); return n; } }, 't5');
    expect(sent.map((n) => n.userId)).toEqual(['u1', 'u3']);
    expect(sent[0]).toMatchObject({ title: '📺 Série S01E05 : S01E05 est disponible', link: '/torrents/t5' });
  });
});

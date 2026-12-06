import { WatchHistoryService } from './watch-history.service';

const users = [
  { id: 'acc', username: 'marie', profileName: null, avatarUrl: null, parentId: null },
  { id: 'kid', username: 'leo·marie', profileName: 'Léo', avatarUrl: '/avatars/chat.png', parentId: 'acc' },
];
const row = (over: any) => ({
  id: 'p1', userId: 'kid', torrentId: 't1', fileIndex: 0, positionSeconds: 600, durationSeconds: 1200, updatedAt: new Date('2026-12-01T10:00:00Z'),
  torrent: { name: 'Youth.S01E05.MULTI.1080p.WEB', coverImage: null, season: '1', episode: '5', metadata: null, fileList: [] },
  ...over,
});

function make(rows: any[], adult: string[] = ['xxx']) {
  const prisma = {
    user: {
      findMany: jest.fn(async ({ where }: any) => {
        if (where.parentId) return users.filter((u) => (where.parentId.in ?? [where.parentId]).includes(u.parentId));
        if (where.id) return users.filter((u) => where.id.in.includes(u.id));
        const q = where.OR[0].username.contains.toLowerCase();
        return users.filter((u) => u.username.toLowerCase().includes(q) || (u.profileName ?? '').toLowerCase().includes(q));
      }),
    },
    playbackPosition: { findMany: jest.fn(async (_args: any) => rows) },
  };
  const service = new WatchHistoryService(prisma as any, { adultCategoryIds: async () => adult } as any);
  return { service, prisma };
}

describe('historique de visionnement', () => {
  it('limite la famille à ses profils et écarte toujours le contenu adulte', async () => {
    const { service, prisma } = make([row({})]);
    const out = await service.family('acc', {});
    const where = prisma.playbackPosition.findMany.mock.calls[0][0].where;
    expect(where.userId).toEqual({ in: ['acc', 'kid'] });
    expect(where.torrent).toEqual({ categoryId: { notIn: ['xxx'] } });
    expect(out.items[0]).toMatchObject({ title: 'Youth', episode: 'S01E05', percent: 50, seen: false, member: { account: 'marie', profile: 'Léo' } });
    expect(out.next).toBeNull();
  });

  it('ne lit rien pour un profil d\'une autre famille', async () => {
    const { service, prisma } = make([row({})]);
    expect(await service.family('acc', { profileId: 'etranger' })).toEqual({ items: [], next: null });
    expect(prisma.playbackPosition.findMany).not.toHaveBeenCalled();
  });

  it('cherche un membre et inclut les profils de sa famille', async () => {
    const { service, prisma } = make([row({})]);
    await service.everyone({ q: 'marie' });
    expect(prisma.playbackPosition.findMany.mock.calls[0][0].where.userId.in.sort()).toEqual(['acc', 'kid']);
  });

  it('sans recherche, montre tout le monde et donne la suite quand la page est pleine', async () => {
    const { service, prisma } = make([row({ userId: 'acc', positionSeconds: 1190, torrent: { name: 'Film.2024.1080p', coverImage: null, season: null, episode: null, metadata: { title: 'Le Film' }, fileList: [] } })]);
    const out = await service.everyone({ limit: 1 });
    expect(prisma.playbackPosition.findMany.mock.calls[0][0].where.userId).toBeUndefined();
    expect(out.items[0]).toMatchObject({ title: 'Le Film', episode: null, seen: true, member: { account: 'marie', profile: null } });
    expect(out.next).toEqual(new Date('2026-12-01T10:00:00Z'));
  });
});

describe('mon historique', () => {
  it('sans profil : seulement mes propres visionnements', async () => {
    const { service, prisma } = make([row({ userId: 'solo' })]);
    await service.mine({ userId: 'solo', accountId: 'solo' }, {});
    expect(prisma.playbackPosition.findMany.mock.calls[0][0].where.userId).toEqual({ in: ['solo'] });
  });
  it('profil principal : toute la famille ; un profil : seulement lui, même s\'il demande un autre profil', async () => {
    const a = make([row({})]);
    await a.service.mine({ userId: 'acc', accountId: 'acc' }, {});
    expect(a.prisma.playbackPosition.findMany.mock.calls[0][0].where.userId).toEqual({ in: ['acc', 'kid'] });
    const b = make([row({})]);
    await b.service.mine({ userId: 'kid', accountId: 'acc' }, { profileId: 'acc' });
    expect(b.prisma.playbackPosition.findMany.mock.calls[0][0].where.userId).toEqual({ in: ['kid'] });
  });
});

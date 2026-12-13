import { AdminService } from './admin.service';

const good = { description: 'Une présentation complète, assez longue pour passer.', coverImage: '/c.jpg', season: null, metadata: { kind: 'movie' }, nfoFile: { content: 'x'.repeat(40) }, category: { contentKind: 'FILM', parent: null } };

function setup(rows: any[], details: Record<string, any>) {
  const updates: any[] = [];
  const prisma: any = {
    torrent: {
      findMany: async () => rows,
      findUnique: async ({ where }: any) => details[where.id],
      update: async (a: any) => { updates.push(a); return a; },
    },
  };
  const service = new AdminService(prisma, ...([] as any[] as [any, any, any, any, any, any, any, any, any, any]));
  const approved: string[] = [];
  service.approveTorrent = (async (id: string) => { approved.push(id); return {} as any; }) as any;
  return { service, approved, updates };
}

describe('Approbation à l\'arrivée du seed', () => {
  it('approuve quand tout est en ordre', async () => {
    const t = setup([{ id: 'a', name: 'A', categoryId: 'films', approveOnSeedCategoryId: 'films' }], { a: good });
    await expect(t.service.approveSeeded()).resolves.toEqual({ approved: [{ id: 'a', name: 'A' }], review: [] });
    expect(t.approved).toEqual(['a']);
  });

  it('renvoie à la modération si la catégorie a changé ou s\'il manque quelque chose', async () => {
    const t = setup(
      [{ id: 'a', name: 'A', categoryId: 'series', approveOnSeedCategoryId: 'films' }, { id: 'b', name: 'B', categoryId: 'films', approveOnSeedCategoryId: 'films' }],
      { a: good, b: { ...good, coverImage: null } },
    );
    await expect(t.service.approveSeeded()).resolves.toEqual({ approved: [], review: ['a', 'b'] });
    expect(t.approved).toEqual([]);
    expect(t.updates[0].data.approveOnSeedCategoryId).toBeNull();
    expect(t.updates[0].data.resubmitNote).toContain('catégorie');
    expect(t.updates[1].data.resubmitNote).toContain('pochette');
  });
});

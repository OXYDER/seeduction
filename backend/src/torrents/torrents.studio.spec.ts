import { TorrentsService } from './torrents.service';

const link = (torrentId: string, name: string) => ({ torrentId, entity: { name } });

function setup() {
  const prisma: any = {
    torrentEntity: { findMany: async () => [link('1', 'Vivid'), link('2', 'vivid'), link('2', 'Vivid'), link('3', 'Alpha')] },
    category: { findMany: async () => [{ id: 'adulte' }] },
  };
  const adult = { hiddenFor: async () => [], adultCategoryIds: async () => ['adulte'] };
  return new TorrentsService(prisma, {} as any, adult as any, {} as any) as any;
}

describe('Studios (catégories adultes)', () => {
  it('les liste par ordre alphabétique, un même nom ne comptant qu’une fois', async () => {
    expect(await setup().studioFacet({ categoryId: 'adulte' })).toEqual([{ value: 'Alpha', count: 1 }, { value: 'Vivid', count: 2 }]);
  });

  it('ne les propose pas ailleurs que dans une catégorie adulte', async () => {
    expect(await setup().studioFacet({ categoryId: 'films' })).toEqual([]);
    expect(await setup().studioFacet({})).toEqual([]);
  });

  it('filtre la liste sur le studio choisi, par son nom', async () => {
    const where = await setup().buildWhere({ studio: 'Vivid' });
    expect(where.AND).toContainEqual({ entities: { some: { role: 'STUDIO', entity: { name: { equals: 'Vivid', mode: 'insensitive' } } } } });
  });
});

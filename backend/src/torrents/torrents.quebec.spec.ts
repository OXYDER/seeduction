import { TorrentsService } from './torrents.service';

const updatedAt = new Date('2026-01-01T00:00:00Z');
const old = (id: string, tmdbId: number) => ({ id, origin: null, updatedAt, metadata: { kind: 'tv', tmdbId, countries: ['Canada'], languages: ['Français'] } });

describe('Québec Only : productions et doublage', () => {
  it('complète les anciennes fiches en arrière-plan (un appel TMDB par fiche), puis les affiche', async () => {
    const rows: any[] = [{ id: 'manuel', origin: 'Québec', updatedAt, metadata: null }, old('s1e1', 7), old('s1e2', 7)];
    const update = jest.fn(async ({ where, data }: any) => { rows.find((r) => r.id === where.id).metadata = data.metadata; });
    const prisma = {
      category: { findMany: async () => [{ id: 'c1', name: 'Films', parentId: null }] },
      torrent: { findMany: async () => rows, update },
    };
    const tmdbOrigin = jest.fn(async () => ({ originalLanguage: 'fr', originCountries: ['CA'] }));
    const svc = new TorrentsService(prisma as any, { tmdbOrigin } as any, { hiddenFor: async () => [] } as any, {} as any);
    const idsOf = async (params: any) => (await svc.buildWhere(params)).AND;

    expect(await idsOf({ quebec: true })).toEqual([{ id: { in: ['manuel'] } }]);
    await new Promise((r) => setImmediate(r));
    expect(tmdbOrigin).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[0][0].data.updatedAt).toBe(updatedAt); // la date de modification ne bouge pas
    expect(await idsOf({ quebec: true })).toEqual([{ id: { in: ['manuel', 's1e1', 's1e2'] } }]);

    const dub = await idsOf({ dubbing: true });
    expect(dub[1]).toEqual({ id: { notIn: ['manuel', 's1e1', 's1e2'] } });
  });
});

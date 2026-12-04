import { VodService } from './vod.service';

const serviceWith = (existing: string[]) => {
  const findMany = jest.fn().mockResolvedValue(existing.map((id) => ({ id })));
  const service = Object.assign(Object.create(VodService.prototype), { prisma: { torrent: { findMany } } }) as VodService;
  return { service, findMany };
};

describe('torrents gardés par l’application qui ne sont plus offerts', () => {
  it('renvoie seulement ceux qui n’existent plus ou sont rejetés', async () => {
    const { service, findMany } = serviceWith(['a', 'c']);
    await expect(service.goneTorrents(['a', 'b', 'c', 'b'])).resolves.toEqual({ gone: ['b'] });
    expect(findMany).toHaveBeenCalledWith({ where: { id: { in: ['a', 'b', 'c'] }, status: { not: 'REJECTED' } }, select: { id: true } });
  });

  it('ne conclut rien d’une demande vide ou mal formée', async () => {
    const { service, findMany } = serviceWith([]);
    for (const raw of [undefined, 'a', [], [1, null, {}]]) await expect(service.goneTorrents(raw)).resolves.toEqual({ gone: [] });
    expect(findMany).not.toHaveBeenCalled();
  });
});

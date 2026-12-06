import { NotFoundException } from '@nestjs/common';
import { VodService } from './vod.service';

const card = (id: string, over: any = {}) => ({ id, title: `Titre ${id}`, cover: `c-${id}.jpg`, backdrop: `b-${id}.jpg`, ...over });

function vod(opts: { group?: any; found?: any[]; cards?: any[] }) {
  const service = Object.create(VodService.prototype) as any;
  service.assertAccess = async () => 'donor';
  service.loadGroup = async () => { if (opts.group === null) throw new NotFoundException(); return opts.group ?? { xxx: false, scope: {}, rows: [{ id: 'a' }] }; };
  service.recommendations = { forUser: async () => opts.found ?? [] };
  service.idsRail = async (_scope: any, ids: string[]) => (opts.cards ?? []).filter((c) => ids.includes(c.id));
  return service as VodService;
}
const viewer = { userId: 'u', accountId: 'u' } as any;

describe('« Et maintenant ? » à la fin d’un film', () => {
  it('propose des titres proches avec la raison de chacun, quatre au plus', async () => {
    const found = ['b', 'c', 'd', 'e', 'f'].map((id) => ({ id, reason: `Même saga ${id}` }));
    const r = await vod({ found, cards: found.map((f) => card(f.id)) }).after(viewer, 'a');
    expect(r.items.map((i) => i.id)).toEqual(['b', 'c', 'd', 'e']);
    expect(r.items[0].reason).toBe('Même saga b');
  });

  it('laisse de côté ce qui n’est que « populaire » et les autres versions du même titre', async () => {
    const found = [{ id: 'a', reason: 'Réalisé par X' }, { id: 'b', reason: 'Populaire en ce moment' }, { id: 'c', reason: 'Avec Y' }];
    const r = await vod({ found, cards: found.map((f) => card(f.id)) }).after(viewer, 'a');
    expect(r.items.map((i) => i.id)).toEqual(['c']);
  });

  it('montre d’abord ceux qui ont une image', async () => {
    const found = [{ id: 'b', reason: 'x' }, { id: 'c', reason: 'y' }];
    const r = await vod({ found, cards: [card('b', { cover: null, backdrop: null }), card('c')] }).after(viewer, 'a');
    expect(r.items.map((i) => i.id)).toEqual(['c', 'b']);
  });

  it('ne propose rien depuis la section XXX, ni pour un titre que ce profil ne voit pas', async () => {
    await expect(vod({ group: { xxx: true, scope: {}, rows: [] }, found: [{ id: 'b', reason: 'x' }], cards: [card('b')] }).after(viewer, 'a')).resolves.toEqual({ items: [] });
    await expect(vod({ group: null }).after(viewer, 'a')).resolves.toEqual({ items: [] });
  });

  it('ne plante pas quand les offres ne répondent pas', async () => {
    const service = vod({});
    (service as any).recommendations = { forUser: async () => { throw new Error('panne'); } };
    await expect(service.after(viewer, 'a')).resolves.toEqual({ items: [] });
  });
});

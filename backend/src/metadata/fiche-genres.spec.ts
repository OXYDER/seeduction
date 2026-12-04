import { ficheGenres } from '../common/utils/genres';
import { MetadataService } from './metadata.service';

const genre = (name: string) => ({ type: 'GENRE', role: 'GENRE', name, source: 'seeduction', externalId: name.toLowerCase(), position: 0 });

function setup(current: string[] | null) {
  const updates: any[] = [];
  const prisma: any = {
    torrent: { update: async (a: any) => { updates.push(a.data); }, findUnique: async () => ({ genres: current }) },
    entity: { upsert: async () => ({ id: 'e', imageUrl: 'x' }) },
    torrentEntity: { upsert: async () => ({}) },
  };
  const service: any = new MetadataService({} as any, prisma, {} as any);
  service.assertSearchable = () => {};
  service.rich = async () => ({ source: 'tmdb', info: {}, entities: [genre('Comédie'), genre('Action')], coverUrl: null, backdropUrl: null });
  service.storeReleaseDate = async () => {};
  service.downloadImages = async () => {};
  return { service: service as MetadataService, written: () => updates.find((u) => u.genres)?.genres };
}

describe('genres d’une fiche recopiés sur le torrent', () => {
  it('ne garde que les genres, sans répétition', () => {
    expect(ficheGenres([genre('Drame'), genre('Drame'), genre(' '), { type: 'PERSON', name: 'Quelqu’un' }])).toEqual(['Drame']);
  });

  it('un torrent sans genre (envoi automatique) reçoit ceux de la fiche', async () => {
    for (const empty of [[], null]) {
      const { service, written } = setup(empty);
      await service.attach('t', 'FILM', '1');
      expect(written()).toEqual(['Comédie', 'Action']);
    }
  });

  it('des genres déjà choisis restent, sauf quand on remplace la fiche', async () => {
    const kept = setup(['Horreur']);
    await kept.service.attach('t', 'FILM', '1');
    expect(kept.written()).toBeUndefined();
    const replaced = setup(['Horreur']);
    await replaced.service.attach('t', 'FILM', '1', { replaceGenres: true });
    expect(replaced.written()).toEqual(['Comédie', 'Action']);
  });
});

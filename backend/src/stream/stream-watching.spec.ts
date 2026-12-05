import { StreamService } from './stream.service';

/** « 🎬 Regarde … » : le statut ne reste que si le film avance. */
function setup(position: number | null, show = true) {
  const calls = { upsert: 0, set: 0, clear: 0 };
  let stored = position;
  const prisma: any = {
    user: {
      findUnique: async () => ({ id: 'u', showWatchingStatus: show }),
      update: async () => { calls.set++; },
      updateMany: async () => { calls.clear++; },
    },
    torrent: { findUnique: async () => ({ name: 'Un film', category: { adult: false, parent: null } }) },
    playbackPosition: {
      findUnique: async () => (stored == null ? null : { positionSeconds: stored }),
      upsert: async (a: any) => { stored = a.update.positionSeconds; calls.upsert++; },
    },
  };
  const service = Object.create(StreamService.prototype) as any;
  service.prisma = prisma;
  service.recordPlayerUse = async () => undefined;
  service.positionOwner = async (id: string) => id;
  const ping = (sec: number, playing?: boolean) => service.pingWatching('cle', 't1', sec, 6000, 0, undefined, undefined, playing);
  return { ping, calls };
}

describe('statut « Regarde »', () => {
  it('s’affiche tant que la position avance', async () => {
    const { ping, calls } = setup(null);
    await ping(10); await ping(13);
    expect(calls).toEqual({ upsert: 2, set: 2, clear: 0 });
  });

  it('disparaît quand la position ne bouge plus (ancienne application en pause), sans réécrire la position', async () => {
    const { ping, calls } = setup(null);
    await ping(40); await ping(40); await ping(40);
    expect(calls).toEqual({ upsert: 1, set: 1, clear: 2 });
  });

  it('disparaît quand l’application annonce la pause, la position restant enregistrée', async () => {
    const { ping, calls } = setup(10);
    await ping(25, false);
    expect(calls).toEqual({ upsert: 1, set: 0, clear: 1 });
  });

  it('n’est pas posé si le membre a désactivé l’affichage', async () => {
    const { ping, calls } = setup(null, false);
    await ping(10);
    expect(calls).toEqual({ upsert: 1, set: 0, clear: 0 });
  });
});

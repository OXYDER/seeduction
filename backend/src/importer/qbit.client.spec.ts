import { Qbit } from './qbit.client';

describe('qBittorrent derrière un proxy à mot de passe HTTP', () => {
  const real = global.fetch;
  afterEach(() => { global.fetch = real; });

  it("renvoie l'identifiant en Basic quand le proxy répond 401, puis l'envoie à chaque appel", async () => {
    const seen: { url: string; auth?: string }[] = [];
    global.fetch = (async (url: any, init: any) => {
      const auth = init?.headers?.authorization;
      seen.push({ url: String(url), auth });
      if (!auth) return new Response('<html>401</html>', { status: 401, headers: { 'www-authenticate': 'Basic realm="x"' } });
      if (String(url).endsWith('/auth/login')) return new Response(null, { status: 204, headers: { 'set-cookie': 'QBT_SID_8080=abc; HttpOnly' } });
      return new Response('[]', { status: 200 });
    }) as any;
    const q = new Qbit('https://hote.exemple/qbittorrent', 'oxyde', 'secret');
    await q.login();
    expect(seen[0].auth).toBeUndefined();
    expect(seen[1].auth).toBe('Basic ' + Buffer.from('oxyde:secret').toString('base64'));
    await q.completed({});
    expect(seen[seen.length - 1].auth).toBe(seen[1].auth);
  });

  it("continue sans cookie si le proxy accepte mais que qBittorrent ouvre déjà son API à ce proxy", async () => {
    global.fetch = (async (url: any, init: any) => {
      if (!init?.headers?.authorization) return new Response('no', { status: 401, headers: { 'www-authenticate': 'Basic' } });
      if (String(url).endsWith('/auth/login')) return new Response('Fails.', { status: 200 });
      return new Response('v5.0.0', { status: 200 });
    }) as any;
    await expect(new Qbit('https://hote.exemple/qbittorrent', 'u', 'p').login()).resolves.toBeUndefined();
  });

  it("dit clairement que c'est le proxy qui refuse quand le mot de passe HTTP est mauvais", async () => {
    global.fetch = (async () => new Response('no', { status: 401, headers: { 'www-authenticate': 'Basic' } })) as any;
    await expect(new Qbit('https://hote.exemple/qbittorrent', 'u', 'p').login()).rejects.toThrow(/proxy/);
  });
});

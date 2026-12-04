import { clientIp, peerIp } from './client-ip';

const req = (xff?: string, ip = '172.18.0.5') => ({ headers: xff ? { 'x-forwarded-for': xff } : {}, ip });

describe('adresse du visiteur', () => {
  const before = process.env.TRUSTED_PROXY_HOPS;
  beforeEach(() => { delete process.env.TRUSTED_PROXY_HOPS; });
  afterAll(() => { if (before === undefined) delete process.env.TRUSTED_PROXY_HOPS; else process.env.TRUSTED_PROXY_HOPS = before; });

  it('ignore une fausse adresse envoyée par le visiteur', () => {
    const r = req('8.8.8.8, 51.38.12.4, 172.18.0.1');
    expect(clientIp(r)).toBe('51.38.12.4');
    expect(peerIp(r)).toBe('51.38.12.4');
  });

  it('respecte le nombre de proxys réglé', () => {
    process.env.TRUSTED_PROXY_HOPS = '3';
    expect(clientIp(req('8.8.8.8, 51.38.12.4, 172.18.0.2, 172.18.0.1'))).toBe('51.38.12.4');
  });

  it("sans en-tête, prend l'adresse de la connexion", () => {
    expect(clientIp(req(undefined, '51.38.12.4'))).toBe('51.38.12.4');
    expect(peerIp(req(undefined, '51.38.12.4'))).toBe('51.38.12.4');
  });

  it("tracker : ne donne pas l'adresse d'un proxy interne à tous les pairs si le réglage est trop court", () => {
    expect(peerIp(req('51.38.12.4, 172.18.0.2, 172.18.0.1'))).toBe('51.38.12.4');
  });
});

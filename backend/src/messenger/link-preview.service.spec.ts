import { isPublicIp, parsePreview } from './link-preview.service';

describe('aperçu des liens : adresses', () => {
  it('refuse le réseau interne', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.10', '172.16.5.5', '172.31.255.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '::1', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
      expect(isPublicIp(ip)).toBe(false);
    }
  });
  it('accepte les adresses publiques', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) expect(isPublicIp(ip)).toBe(true);
  });
  it('refuse ce qui n\'est pas une adresse', () => {
    expect(isPublicIp('localhost')).toBe(false);
    expect(isPublicIp('')).toBe(false);
  });
});

describe('aperçu des liens : lecture de la page', () => {
  it('Open Graph en premier, balise title en secours', () => {
    const og = '<html><head><title>Titre brut</title><meta property="og:title" content="Titre &amp; OG"><meta content="Une description" name="description"><meta property="og:site_name" content="Exemple"></head></html>';
    expect(parsePreview(og, 'https://exemple.org/a')).toEqual({ url: 'https://exemple.org/a', title: 'Titre & OG', description: 'Une description', siteName: 'Exemple' });
    expect(parsePreview('<title> Seulement  le titre </title>', 'https://x.org').title).toBe('Seulement le titre');
  });
  it('tronque et ne renvoie que du texte', () => {
    const p = parsePreview(`<meta property="og:title" content="${'a'.repeat(300)}"><meta property="og:image" content="https://x.org/i.jpg">`, 'https://x.org');
    expect(p.title?.length).toBe(140);
    expect(JSON.stringify(p)).not.toMatch(/i\.jpg/);
  });
});

describe('aperçu des liens : adresses IPv6 déguisées et pages hostiles', () => {
  it('refuse une adresse IPv4 interne cachée dans une adresse IPv6, sous toutes ses formes', () => {
    for (const ip of ['::ffff:7f00:1', '::ffff:c0a8:101', '0:0:0:0:0:ffff:7f00:1', '::7f00:1', '64:ff9b::7f00:1', '64:ff9b::10.0.0.1', '2002:7f00:1::', '2002:c0a8:101::1', 'fec0::1', '2001:0:1::1', 'ff02::1']) {
      expect([ip, isPublicIp(ip)]).toEqual([ip, false]);
    }
  });

  it('accepte une vraie adresse publique', () => {
    expect(isPublicIp('2606:4700:4700::1111')).toBe(true);
    expect(isPublicIp('::ffff:8.8.8.8')).toBe(true);
    expect(isPublicIp('8.8.8.8')).toBe(true);
  });

  it('lit le titre et la description d’une page ordinaire', () => {
    const html = '<html><head><title>  Bonjour &eacute;t&eacute;  </title><meta property="og:description" content="Une page">' + "<meta content='Mon site' name='og:site_name'></head></html>";
    expect(parsePreview(html, 'https://x.test/')).toMatchObject({ title: 'Bonjour été', description: 'Une page', siteName: 'Mon site' });
  });

  it('ne se bloque pas sur une page conçue pour faire exploser les expressions régulières', () => {
    for (const html of ['<meta '.repeat(60000), '<title' + ' '.repeat(300000), '<meta property="og:title" ' + 'content=" '.repeat(30000), '<meta name=' + '"'.repeat(200000)]) {
      const t0 = Date.now();
      parsePreview(html, 'https://x.test/');
      expect(Date.now() - t0).toBeLessThan(500);
    }
  });
});

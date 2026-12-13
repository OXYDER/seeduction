import { officialSite, originLink, parseOffers, providerLink, safeUrl } from './watch';

const all = 'https://www.themoviedb.org/movie/1/watch?locale=CA';

describe('Où regarder', () => {
  it('donne la page du titre quand le site officiel est chez la plateforme', () => {
    const official = safeUrl('https://www.netflix.com/title/80057281');
    expect(providerLink('Netflix', 'Stranger Things', official, all)).toEqual({ url: 'https://www.netflix.com/title/80057281', link: 'direct' });
  });

  it('sinon une recherche, l’accueil, ou la page de toutes les offres', () => {
    expect(providerLink('Netflix', 'La Petite Vie', null, all)).toEqual({ url: 'https://www.netflix.com/search?q=La%20Petite%20Vie', link: 'search' });
    expect(providerLink('Crave Amazon Channel', 'X', null, all)?.url).toContain('primevideo.com');
    expect(providerLink('Disney Plus', 'X', null, all)).toEqual({ url: 'https://www.disneyplus.com/', link: 'home' });
    expect(providerLink('Service inconnu', 'X', null, all)).toEqual({ url: all, link: 'all' });
    expect(providerLink('Service inconnu', 'X', null, null)).toBeNull();
  });

  it('ne donne aucun lien vers une plateforme qui n’offre plus le titre', () => {
    const official = safeUrl('https://www.netflix.com/title/80057281');
    const chezNetflix = parseOffers({ link: all, flatrate: [{ provider_name: 'Netflix' }] }, 'X', official, () => null);
    const chezCrave = parseOffers({ link: all, flatrate: [{ provider_name: 'Crave' }] }, 'X', official, () => null);
    expect(originLink('Netflix', chezNetflix)).toBe('https://www.netflix.com/title/80057281');
    expect(officialSite(official, chezNetflix)?.host).toBe('netflix.com');
    expect(originLink('Netflix', chezCrave)).toBeNull();
    expect(officialSite(official, chezCrave)).toBeNull();
    expect(originLink('Netflix', [])).toBeNull();
    // le site propre d’une émission n’est pas une plateforme : il reste
    expect(officialSite(safeUrl('https://emission.example/saison'), [])?.host).toBe('emission.example');
  });

  it('refuse les adresses qui ne sont pas du web', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('https://moi:secret@exemple.com/')).toBeNull();
    expect(safeUrl('')).toBeNull();
  });

  it('groupe les offres par façon de regarder, sans doublon « with Ads »', () => {
    const ca = {
      link: all,
      flatrate: [{ provider_name: 'Netflix Standard with Ads', display_priority: 1 }, { provider_name: 'Netflix', display_priority: 2, logo_path: '/n.jpg' }],
      rent: [{ provider_name: 'Apple TV', display_priority: 1 }],
    };
    const offers = parseOffers(ca, 'Titre', null, (p) => '/api/covers' + p);
    expect(offers.map((o) => o.kind)).toEqual(['flatrate', 'rent']);
    expect(offers[0].providers).toEqual([{ name: 'Netflix', logo: '/api/covers/n.jpg', url: 'https://www.netflix.com/search?q=Titre', link: 'search' }]);
    expect(parseOffers(null, 'Titre', null, () => null)).toEqual([]);
  });
});

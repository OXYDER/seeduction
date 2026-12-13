import { describeLogin } from './login-device';

describe('appareil et application d’une connexion', () => {
  it('reconnaît les navigateurs courants', () => {
    expect(describeLogin('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0')).toEqual({ app: 'Edge (navigateur)', device: 'Ordinateur Windows' });
    expect(describeLogin('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')).toEqual({ app: 'Safari (navigateur)', device: 'iPhone' });
    expect(describeLogin('Mozilla/5.0 (Linux; Android 14; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36')).toEqual({ app: 'Chrome (navigateur)', device: 'Tablette Android' });
    expect(describeLogin('Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0')).toEqual({ app: 'Firefox (navigateur)', device: 'Ordinateur Linux' });
  });

  it('reconnaît Seeduction TV avec le modèle de l’appareil', () => {
    expect(describeLogin('Seeduction-Android/1.18.28', 'Google Chromecast')).toEqual({ app: 'Seeduction TV 1.18.28', device: 'Google Chromecast' });
    expect(describeLogin('Seeduction-Android/1.18.28')).toEqual({ app: 'Seeduction TV 1.18.28', device: 'Appareil Android' });
  });

  it('ne reprend jamais un texte libre de l’appareil', () => {
    expect(describeLogin('Écris à pirate.example pour confirmer')).toEqual({ app: 'Application inconnue', device: 'Appareil inconnu' });
    expect(describeLogin('Seeduction-Android/1.0', 'va sur <b>pirate.example</b>').device).not.toMatch(/[<>.\/]/);
    expect(describeLogin(undefined)).toEqual({ app: 'Application inconnue', device: 'Appareil inconnu' });
  });
});

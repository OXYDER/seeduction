import { applyMapping, dirScore, fallbackNfo, flatName, FtpConnectError, hasNfo, isTransientFtpError, learnMapping, withFtpRetry } from './release-files';

describe('recherche d\'une release sur le FTP : correspondance des chemins', () => {
  it('apprend le préfixe qui change entre qBittorrent et le FTP', () => {
    // le FTP est « enraciné » plus bas : le préfixe de qBittorrent disparaît
    expect(learnMapping('/home/user/downloads/Films', '/downloads/Films')).toEqual({ q: '/home/user', f: '' });
    // le FTP a des niveaux en plus devant
    expect(learnMapping('/torrents/completed', '/apps/qbit.exemple.co/torrents/completed')).toEqual({ q: '', f: '/apps/qbit.exemple.co' });
    // les deux préfixes diffèrent
    expect(learnMapping('/data/seed/Films', '/mnt/ftp/Films')).toEqual({ q: '/data/seed', f: '/mnt/ftp' });
    // même chemin
    expect(learnMapping('/downloads', '/downloads')).toEqual({ q: '', f: '' });
  });

  it('applique la correspondance apprise à une autre release du même client', () => {
    const m = learnMapping('/home/user/downloads/Films', '/downloads/Films');
    expect(applyMapping(m, '/home/user/downloads/Series/Show')).toBe('/downloads/Series/Show');
    expect(applyMapping(m, '/home/user')).toBe('/');
    expect(applyMapping(m, '/autre/endroit')).toBeNull();
    const n = learnMapping('/torrents/completed', '/apps/qbit.exemple.co/torrents/completed');
    expect(applyMapping(n, '/torrents/completed/Cat')).toBe('/apps/qbit.exemple.co/torrents/completed/Cat');
  });

  it('compare les noms sans accents, casse ni ponctuation', () => {
    expect(flatName('Cœur.de Motard (2025)')).toBe(flatName('Coeur de motard 2025'.replace('Coeur', 'Cœur')));
    expect(flatName('Été.2024')).toBe('ete2024');
  });

  it('explore d\'abord les dossiers du chemin qBittorrent, puis les dossiers classiques, et les dossiers inutiles en dernier', () => {
    const wanted = new Set(['torrents', 'completed']);
    const s = (n: string) => dirScore(n, wanted, 1);
    expect(s('torrents')).toBeGreaterThan(s('downloads'));
    expect(s('downloads')).toBeGreaterThan(s('photos'));
    expect(s('photos')).toBeGreaterThan(s('incomplete'));
    expect(s('photos')).toBeGreaterThan(s('.cache'));
    expect(s('photos')).toBeGreaterThan(s('@eaDir'));
    expect(dirScore('photos', wanted, 1)).toBeGreaterThan(dirScore('photos', wanted, 6));
  });
});

describe('description de secours quand MediaInfo ne lit pas la vidéo', () => {
  it('tirée du nom de la release, assez longue pour être acceptée, et jamais présentée comme un MediaInfo', () => {
    const t = fallbackNfo('L.Arene.S01E07.FRENCH.AD.1080p.WEB.EAC3.5.1.x264-MTLQC.mkv', 2_287_000_000);
    expect(hasNfo(t)).toBe(true);
    expect(t).toMatch(/MediaInfo indisponible/);
    expect(t).toMatch(/1080p/);
    expect(t).toMatch(/2\.13 GiB/);
  });
});

describe('FTP : pannes passagères du transfert', () => {
  it('reconnaît les délais de la connexion de données, pas les erreurs de réglage', () => {
    expect(isTransientFtpError(new Error('Timeout (data socket)'))).toBe(true);
    expect(isTransientFtpError(new Error("None of the available transfer strategies work. Last error response was 'Error: Timeout when trying to open data connection to 89.0.0.1:21044'."))).toBe(true);
    expect(isTransientFtpError(new Error('release introuvable sur le serveur FTP'))).toBe(false);
    expect(isTransientFtpError(new FtpConnectError('le FTP ne répond pas (délai dépassé)'))).toBe(false);
  });

  it('réessaie puis réussit', async () => {
    let calls = 0;
    await expect(withFtpRetry(async () => { if (++calls < 3) throw new Error('Timeout (data socket)'); return 'ok'; }, [1, 1])).resolves.toBe('ok');
    expect(calls).toBe(3);
  });

  it('abandonne après trois essais avec une explication, et ne réessaie pas une autre erreur', async () => {
    let calls = 0;
    await expect(withFtpRetry(async () => { calls++; throw new Error('Timeout (data socket)'); }, [1, 1])).rejects.toThrow(/après 3 essais \(Timeout/);
    expect(calls).toBe(3);
    calls = 0;
    await expect(withFtpRetry(async () => { calls++; throw new Error('release introuvable'); }, [1, 1])).rejects.toThrow('release introuvable');
    expect(calls).toBe(1);
  });
});

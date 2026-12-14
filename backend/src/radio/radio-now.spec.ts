import { combine, nowSources, readSource, tidyText, tritonMount } from './radio-now';
import { RadioNowService } from './radio-now.service';

// Le 14 décembre 2026 à 12 h 30, heure du Québec.
const NOON = Date.UTC(2026, 11, 14, 17, 30);
const STW = 'https://playerservices.streamtheworld.com/api/livestream-redirect/CKOIFMAAC.aac';

const track = (ago: number, title: string, artist: string, more = '') =>
  `<nowplaying-info mountName="CKOIFM" timestamp="${Math.floor((NOON - ago) / 1000)}" type="track">${more}<property name="cue_time_duration"><![CDATA[230]]></property>`
  + `<property name="cue_title"><![CDATA[${title}]]></property><property name="track_artist_name"><![CDATA[${artist}]]></property></nowplaying-info>`;
const feed = (...tracks: string[]) => `<?xml version="1.0" encoding="UTF-8"?><nowplaying-info-list>${tracks.join('')}</nowplaying-info-list>`;

describe('ce qui joue : les sources', () => {
  it('tire le nom du flux Triton de l’adresse, et rien des autres adresses', () => {
    expect(tritonMount(STW)).toBe('CKOIFMAAC');
    expect(tritonMount('https://14923.live.streamtheworld.com/CHOIFMAAC_SC')).toBe('CHOIFMAAC');
    expect(tritonMount('https://20073.live.streamtheworld.com/CJADAM.mp3?x=1')).toBe('CJADAM');
    expect(tritonMount('https://streamtheworld.com.exemple.net/CKOI.aac')).toBeNull();
    expect(tritonMount('http://192.168.1.1/admin')).toBeNull();
    expect(tritonMount('pas une adresse')).toBeNull();
  });

  it('n’interroge que des adresses écrites dans le code, jamais celle de la station', () => {
    expect(nowSources({ url: 'http://10.0.0.5:8000/flux', callSign: 'XXXX-FM' }, NOON)).toEqual([]);
    expect(nowSources({ url: 'https://stream.statsradio.com:8046/stream', callSign: 'CIEL-FM' }, NOON).map((s) => s.url)).toEqual(['https://www.ciel103.com/jouees-recemment']);
    const arsenal = nowSources({ url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/CHEQ_FMAAC.aac', callSign: 'CHEQ-FM' }, NOON);
    expect(arsenal.map((s) => s.parser)).toEqual(['triton', 'arsenal']);
    expect(arsenal[1].url).toBe('https://o1015.ca/api/fetch-programmation?date=12%2F14%2F2026');
  });

  it('rend lisible un titre crié, sans abîmer les autres', () => {
    expect(tidyText('  LUC DE LAROCHELLIÈRE &amp; FLORENT VOLLANT ')).toBe('Luc De Larochellière & Florent Vollant');
    expect(tidyText('AC/DC')).toBe('AC/DC');
    expect(tidyText('Marie-Mai')).toBe('Marie-Mai');
    expect(tidyText('J&#039;APPELLE UN AMI')).toBe('J\'appelle Un Ami');
  });
});

describe('ce qui joue : lecture des réponses', () => {
  it('Triton : la chanson en cours, les précédentes et l’émission', () => {
    const body = feed(track(60_000, 'Closing Time', 'Semisonic', '<property name="program_title"><![CDATA[Les midis CKOI]]></property>'), track(300_000, 'Is This Love', 'Bob Marley'));
    const now = readSource('triton', body, NOON);
    expect(now.song).toMatchObject({ title: 'Closing Time', artist: 'Semisonic' });
    expect(now.show).toBe('Les midis CKOI');
    expect(now.recent.map((s) => s.title)).toEqual(['Is This Love']);
  });

  it('Triton : une chanson finie depuis longtemps n’est plus « en cours », et une très vieille disparaît', () => {
    const now = readSource('triton', feed(track(20 * 60_000, 'Ancienne', 'A'), track(10 * 3600_000, 'Hier', 'B')), NOON);
    expect(now.song).toBeNull();
    expect(now.recent.map((s) => s.title)).toEqual(['Ancienne']);
    expect(readSource('triton', feed(), NOON)).toEqual({ song: null, show: null, recent: [] });
  });

  it('Simard : les heures du site sont celles du Québec', () => {
    const row = (title: string, artist: string, when: string) => `<div class="titre">${title}<br><strong>${artist}</strong></div>\r\n <div class="date">${when}</div>`;
    const now = readSource('simard', row('NOEL ENSEMBLE', 'MARC DUPRE', '14/12/26 12:27') + row('MONSTER', 'IMAGINE DRAGONS', '14/12/26 12:22') + row('VIEILLE', 'PERSONNE', '07/09/18 18:21'), NOON);
    expect(now.song).toEqual({ title: 'Noel Ensemble', artist: 'Marc Dupre', at: NOON - 3 * 60_000 });
    expect(now.recent.map((s) => s.title)).toEqual(['MONSTER']);
  });

  it('CFNJ : les annonces de la station ne sont pas des chansons', () => {
    const body = JSON.stringify([
      { titre: 'CFNJ, La vraie radio du Temps des Fêtes', date: '2026-12-14 12:29:00' },
      { titre: 'Michael Bublé - Holly Jolly Christmas', date: '2026-12-14 12:26:00' },
    ]);
    const now = readSource('winmedia', body, NOON);
    expect(now.song).toBeNull();
    expect(now.recent).toEqual([{ title: 'Holly Jolly Christmas', artist: 'Michael Bublé', at: NOON - 4 * 60_000 }]);
  });

  it('les émissions : grille Arsenal à l’heure du Québec, et les autres sites', () => {
    const grid = JSON.stringify({ programmations: [{ title: 'LES 100 000 MATINS', startTime: '06:00', endTime: '08:59' }, { title: 'LARAQUE & GONZALEZ', startTime: '12:00', endTime: '12:59' }] });
    expect(readSource('arsenal', grid, NOON).show).toBe('Laraque & Gonzalez');
    expect(readSource('arsenal', grid, NOON + 12 * 3600_000).show).toBeNull();
    expect(readSource('leclerc', JSON.stringify({ currentShow: { titre: 'Marceau le matin' } }), NOON).show).toBe('Marceau le matin');
    expect(readSource('qub', JSON.stringify({ CurrentShow: { name: '99,5 la nuit' } }), NOON).show).toBe('99,5 la nuit');
    expect(readSource('rnc', JSON.stringify({ data: { title: 'Radio X - Best Of' } }), NOON).show).toBe('Radio X - Best Of');
    expect(readSource('torres', JSON.stringify({ artist: '', title: '' }), NOON).song).toBeNull();
  });

  it('une réponse inattendue ne donne rien, sans planter', () => {
    for (const parser of ['triton', 'simard', 'winmedia', 'torres', 'leclerc', 'qub', 'rnc', 'arsenal'] as const) {
      expect(readSource(parser, '<!DOCTYPE html><p>Page non trouvée</p>', NOON)).toEqual({ song: null, show: null, recent: [] });
      expect(() => readSource(parser, 'null', NOON)).not.toThrow();
    }
  });

  it('combine plusieurs sources et écarte les noms d’émission vides', () => {
    const song = { title: 'T', artist: 'A', at: NOON };
    expect(combine([{ song, show: 'N/A', recent: [] }, { song: null, show: 'Musique', recent: [] }, { song: null, show: 'Le Lunch', recent: [] }])).toEqual({ song, show: 'Le Lunch', recent: [] });
  });
});

describe('ce qui joue : le service', () => {
  const real = global.fetch;
  afterEach(() => { global.fetch = real; });

  it('ne redemande pas au diffuseur avant la fin de la période, peu importe le nombre d’auditeurs', async () => {
    const calls: string[] = [];
    global.fetch = (async (url: string) => { calls.push(String(url)); return new Response(feed(track(30_000, 'Une', 'X'))); }) as any;
    const live = new RadioNowService();
    const station = { url: STW, callSign: 'CKOI-FM' };
    const [a, b] = await Promise.all([live.of(station, NOON), live.of(station, NOON + 1000)]);
    expect([a.song?.title, b.song?.title, calls.length]).toEqual(['Une', 'Une', 1]);
    await live.of(station, NOON + 30_000);
    expect(calls.length).toBe(2);
  });

  it('un diffuseur en panne donne une réponse vide, pas une erreur', async () => {
    global.fetch = (async () => { throw new Error('panne'); }) as any;
    await expect(new RadioNowService().of({ url: STW, callSign: null }, NOON)).resolves.toEqual({ song: null, show: null, recent: [] });
  });
});

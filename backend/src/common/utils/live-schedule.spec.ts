import { activeAt, dueReminders, reminderKey, occurrencesBetween, normalizeLiveConfig, normalizeLivePage, slotColor, slotImage, DEFAULT_LIVE_PAGE, upcoming, validStreamUrl, zonedToUtc, SlotLike } from './live-schedule';

const TZ = 'America/Toronto';
const slot = (over: Partial<SlotLike> = {}): SlotLike => ({ id: 's1', streamId: 'a', startsAt: new Date('2026-01-06T01:00:00Z'), durationMin: 120, repeat: 'NONE', enabled: true, ...over });

describe('zonedToUtc', () => {
  it('convertit l\'heure locale en hiver et en été', () => {
    expect(zonedToUtc(2026, 1, 6, 20, 0, TZ).toISOString()).toBe('2026-01-07T01:00:00.000Z'); // UTC-5
    expect(zonedToUtc(2026, 7, 7, 20, 0, TZ).toISOString()).toBe('2026-07-08T00:00:00.000Z'); // UTC-4
  });
});

describe('activeAt', () => {
  it('une diffusion unique : active seulement pendant sa période', () => {
    const s = slot();
    expect(activeAt([s], new Date('2026-01-06T00:59:00Z'))).toBeNull();
    expect(activeAt([s], new Date('2026-01-06T01:00:00Z'))?.slot.id).toBe('s1');
    expect(activeAt([s], new Date('2026-01-06T02:59:59Z'))?.slot.id).toBe('s1');
    expect(activeAt([s], new Date('2026-01-06T03:00:00Z'))).toBeNull();
  });

  it('ignore un créneau désactivé', () => {
    expect(activeAt([slot({ enabled: false })], new Date('2026-01-06T01:30:00Z'))).toBeNull();
  });

  it('tous les jours : même heure locale, y compris après le changement d\'heure', () => {
    // 1re occurrence : 20 h locales en hiver (01:00 UTC le lendemain)
    const s = slot({ startsAt: zonedToUtc(2026, 3, 1, 20, 0, TZ), repeat: 'DAILY' });
    expect(activeAt([s], zonedToUtc(2026, 3, 20, 20, 30, TZ))?.slot.id).toBe('s1'); // après le passage à l'heure d'été (8 mars)
    expect(activeAt([s], zonedToUtc(2026, 3, 20, 19, 59, TZ))).toBeNull();
    expect(activeAt([s], zonedToUtc(2026, 3, 20, 22, 0, TZ))).toBeNull();
  });

  it('chaque semaine : seulement le même jour', () => {
    const start = zonedToUtc(2026, 1, 6, 20, 0, TZ); // un mardi
    const s = slot({ startsAt: start, repeat: 'WEEKLY' });
    expect(activeAt([s], zonedToUtc(2026, 1, 13, 20, 30, TZ))).not.toBeNull(); // mardi suivant
    expect(activeAt([s], zonedToUtc(2026, 1, 14, 20, 30, TZ))).toBeNull(); // mercredi
    expect(activeAt([s], zonedToUtc(2025, 12, 30, 20, 30, TZ))).toBeNull(); // avant la première occurrence
  });

  it('une diffusion qui passe minuit reste active le lendemain', () => {
    const s = slot({ startsAt: zonedToUtc(2026, 1, 6, 23, 0, TZ), durationMin: 180, repeat: 'DAILY' });
    expect(activeAt([s], zonedToUtc(2026, 1, 8, 0, 30, TZ))).not.toBeNull();
    expect(activeAt([s], zonedToUtc(2026, 1, 8, 2, 30, TZ))).toBeNull();
  });

  it('la répétition s\'arrête à la date de fin', () => {
    const s = slot({ startsAt: zonedToUtc(2026, 1, 6, 20, 0, TZ), repeat: 'DAILY', repeatUntil: zonedToUtc(2026, 1, 10, 20, 0, TZ) });
    expect(activeAt([s], zonedToUtc(2026, 1, 10, 20, 30, TZ))).not.toBeNull();
    expect(activeAt([s], zonedToUtc(2026, 1, 11, 20, 30, TZ))).toBeNull();
  });

  it('si deux créneaux se chevauchent, le plus récent remplace l\'ancien', () => {
    const a = slot({ id: 'a', streamId: 'A', startsAt: new Date('2026-01-06T01:00:00Z'), durationMin: 180 });
    const b = slot({ id: 'b', streamId: 'B', startsAt: new Date('2026-01-06T02:00:00Z'), durationMin: 60 });
    expect(activeAt([a, b], new Date('2026-01-06T01:30:00Z'))?.slot.id).toBe('a');
    expect(activeAt([a, b], new Date('2026-01-06T02:30:00Z'))?.slot.id).toBe('b');
    expect(activeAt([a, b], new Date('2026-01-06T03:30:00Z'))?.slot.id).toBe('a'); // b est fini à 03:00 ; a dure jusqu'à 04:00 et reprend
  });
});

describe('upcoming', () => {
  it('liste les prochaines occurrences, la plus proche d\'abord', () => {
    const s = slot({ startsAt: zonedToUtc(2026, 1, 6, 20, 0, TZ), repeat: 'DAILY' });
    const list = upcoming([s], zonedToUtc(2026, 1, 8, 12, 0, TZ), 3, 10);
    expect(list.map((o) => o.start.toISOString())).toEqual([
      zonedToUtc(2026, 1, 8, 20, 0, TZ).toISOString(),
      zonedToUtc(2026, 1, 9, 20, 0, TZ).toISOString(),
      zonedToUtc(2026, 1, 10, 20, 0, TZ).toISOString(),
    ]);
  });
  it('respecte la limite', () => {
    const s = slot({ startsAt: zonedToUtc(2026, 1, 6, 20, 0, TZ), repeat: 'DAILY' });
    expect(upcoming([s], new Date('2026-01-07T00:00:00Z'), 30, 5)).toHaveLength(5);
  });
});

describe('occurrencesBetween', () => {
  it('ne renvoie rien pour une durée nulle', () => {
    expect(occurrencesBetween(slot({ durationMin: 0 }), new Date('2026-01-01'), new Date('2026-02-01'))).toEqual([]);
  });
});

describe('normalizeLiveConfig', () => {
  it('garde le secret existant quand le formulaire le laisse vide', () => {
    const prev = { ...normalizeLiveConfig({ secret: 'abc', controlUrl: 'https://r.example.com/controle/' }) };
    const next = normalizeLiveConfig({ secret: '', controlUrl: 'https://r.example.com/controle/', enabled: true }, prev);
    expect(next.secret).toBe('abc');
    expect(next.controlUrl).toBe('https://r.example.com/controle');
    expect(next.enabled).toBe(true);
  });
  it('refuse une adresse qui n\'est pas http(s) et un fuseau inconnu', () => {
    const next = normalizeLiveConfig({ controlUrl: 'javascript:alert(1)', playbackUrl: 'ftp://x', timezone: 'Mars/Olympus' });
    expect(next.controlUrl).toBe('');
    expect(next.playbackUrl).toBe('');
    expect(next.timezone).toBe('America/Toronto');
  });
});

describe('compatibilité navigateur', () => {
  it('convertit le son par défaut, accepte copy et full, refuse le reste', () => {
    expect(normalizeLiveConfig({}).transcode).toBe('audio');
    expect(normalizeLiveConfig({ transcode: 'copy' }).transcode).toBe('copy');
    expect(normalizeLiveConfig({ transcode: 'audio' }).transcode).toBe('audio');
    expect(normalizeLiveConfig({ transcode: 'full' }).transcode).toBe('full');
    expect(normalizeLiveConfig({ transcode: 'rm -rf' }, normalizeLiveConfig({ transcode: 'full' })).transcode).toBe('full');
  });

  it('décalage du chrono et du score : -30 à +60 s, inchangé si absent', () => {
    expect(normalizeLiveConfig({}).syncOffset).toBe(0);
    expect(normalizeLiveConfig({ syncOffset: -8 }).syncOffset).toBe(-8);
    expect(normalizeLiveConfig({ syncOffset: 12.6 }).syncOffset).toBe(13);
    expect(normalizeLiveConfig({ syncOffset: 999 }).syncOffset).toBe(60);
    expect(normalizeLiveConfig({ syncOffset: -999 }).syncOffset).toBe(-30);
    expect(normalizeLiveConfig({ syncOffset: 'abc' }).syncOffset).toBe(0);
    expect(normalizeLiveConfig({}, normalizeLiveConfig({ syncOffset: 7 })).syncOffset).toBe(7);
  });

  it('retard du pointage dans la vidéo : 0 à 120 s, inchangé si absent', () => {
    expect(normalizeLiveConfig({}).bugDelay).toBe(0);
    expect(normalizeLiveConfig({ bugDelay: 15 }).bugDelay).toBe(15);
    expect(normalizeLiveConfig({ bugDelay: 9999 }).bugDelay).toBe(120);
    expect(normalizeLiveConfig({ bugDelay: -5 }).bugDelay).toBe(0);
    expect(normalizeLiveConfig({ bugDelay: 'abc' }).bugDelay).toBe(0);
    expect(normalizeLiveConfig({}, normalizeLiveConfig({ bugDelay: 20 })).bugDelay).toBe(20);
  });
});

describe('validStreamUrl', () => {
  it('accepte les adresses de flux courantes et refuse le reste', () => {
    expect(validStreamUrl('http://100.64.0.2:9191/proxy/ts/stream/abc')).toBe(true);
    expect(validStreamUrl('rtmp://x/live/key')).toBe(true);
    expect(validStreamUrl('file:///etc/passwd')).toBe(false);
    expect(validStreamUrl('http://x/ a')).toBe(false);
    expect(validStreamUrl('http://x/"; rm -rf')).toBe(false);
    expect(validStreamUrl('')).toBe(false);
  });

  it('réglages de la page Direct : valeurs par défaut, bornes et rejet des valeurs invalides', () => {
    expect(normalizeLiveConfig({}).page).toEqual(DEFAULT_LIVE_PAGE);
    const p = normalizeLivePage({ horizonDays: 9999, upcomingCount: 0, todayColor: 'red', eventColor: '#ABCDEF', calendarView: 'year', posterUrl: 'javascript:alert(1)', endedMinutes: '15' });
    expect(p.horizonDays).toBe(365);
    expect(p.upcomingCount).toBe(1);
    expect(p.todayColor).toBe(DEFAULT_LIVE_PAGE.todayColor);
    expect(p.eventColor).toBe('#abcdef');
    expect(p.calendarView).toBe('month');
    expect(p.posterUrl).toBe('');
    expect(p.endedMinutes).toBe(15);
    // Un enregistrement partiel garde le reste.
    expect(normalizeLiveConfig({ page: { showCalendar: false } }, normalizeLiveConfig({ page: { banner: 'Salut' } })).page).toMatchObject({ showCalendar: false, banner: 'Salut' });
  });

  it('couleur et image d\'un créneau', () => {
    expect(slotColor(undefined)).toBeUndefined();
    expect(slotColor('#FF0000')).toBe('#ff0000');
    expect(slotColor('rouge')).toBeNull();
    expect(slotImage('/api/covers/a.jpg')).toBe('/api/covers/a.jpg');
    expect(slotImage('https://x.ca/a.png')).toBe('https://x.ca/a.png');
    expect(slotImage('javascript:alert(1)')).toBeNull();
  });
});

describe('dueReminders (avis avant le début)', () => {
  const start = new Date('2026-01-06T01:00:00Z');
  const at = (min: number) => new Date(start.getTime() + min * 60_000);

  it('prévient dans la fenêtre, pas avant, pas après le début', () => {
    expect(dueReminders([slot()], at(-30), 10, TZ, new Set())).toHaveLength(0); // trop tôt
    expect(dueReminders([slot()], at(-10), 10, TZ, new Set())).toHaveLength(1); // pile à la limite
    expect(dueReminders([slot()], at(-3), 10, TZ, new Set())).toHaveLength(1);
    expect(dueReminders([slot()], at(0), 10, TZ, new Set())).toHaveLength(0); // déjà commencée
    expect(dueReminders([slot()], at(30), 10, TZ, new Set())).toHaveLength(0);
  });

  it('une seule fois par diffusion', () => {
    const [o] = dueReminders([slot()], at(-5), 10, TZ, new Set());
    expect(dueReminders([slot()], at(-4), 10, TZ, new Set([reminderKey(o)]))).toHaveLength(0);
  });

  it('0 minute : jamais ; un créneau désactivé : jamais', () => {
    expect(dueReminders([slot()], at(-5), 0, TZ, new Set())).toHaveLength(0);
    expect(dueReminders([slot({ enabled: false })], at(-5), 10, TZ, new Set())).toHaveLength(0);
  });

  it('une répétition hebdomadaire prévient chaque semaine, avec une clé différente', () => {
    const weekly = slot({ repeat: 'WEEKLY' });
    const first = dueReminders([weekly], at(-5), 10, TZ, new Set())[0];
    const next = dueReminders([weekly], at(-5 + 7 * 24 * 60), 10, TZ, new Set())[0];
    expect(first && next).toBeTruthy();
    expect(reminderKey(first)).not.toBe(reminderKey(next));
  });
});

describe('notifyMinutes', () => {
  it('10 par défaut, borné entre 0 et 120, conservé si absent', () => {
    expect(normalizeLiveConfig({}).notifyMinutes).toBe(10);
    expect(normalizeLiveConfig({ notifyMinutes: 0 }).notifyMinutes).toBe(0);
    expect(normalizeLiveConfig({ notifyMinutes: 999 }).notifyMinutes).toBe(120);
    expect(normalizeLiveConfig({ notifyMinutes: -5 }).notifyMinutes).toBe(0);
    expect(normalizeLiveConfig({ notifyMinutes: 'abc' }).notifyMinutes).toBe(0);
    expect(normalizeLiveConfig({ enabled: true }, normalizeLiveConfig({ notifyMinutes: 25 })).notifyMinutes).toBe(25);
  });
});

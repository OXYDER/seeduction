import { defaultEventConfig, endOfLocalDay, normalizeEventConfig, vodOpeningNow } from './event-themes';
import { hnrBlock, ratioBlock } from './download-block';
import { vodStatusLine } from './vod';
import { nextOpening, openingPhase, vodEvent, VOD_GRACE_MS, type VodOpening } from './vod-event';
import { vodDecision, vodDownloadIsFree } from './vod-gate';
import { openingNotice } from './vod-notice';

const at = (iso: string) => new Date(iso);
const august = at('2026-08-10T15:00:00Z');
const fl = (until: string, title: string | null = null) => ({ until: at(until), event: title ? { title } : null });
const opening = (over: Partial<VodOpening> = {}): VodOpening => ({ name: 'Freeleech', icon: '🎁', kind: 'freeleech', until: '2026-08-12T00:00:00.000Z', since: '2026-08-10T00:00:00.000Z', closedAt: null, ...over });

describe('ce qui ouvre Seeduction TV', () => {
  it('un freeleech de tout le site ouvre, sauf si la case est décochée', () => {
    expect(vodOpeningNow(august, defaultEventConfig(), fl('2026-08-11T00:00:00Z', 'Rentrée'))).toMatchObject({ name: 'Rentrée', kind: 'freeleech', until: '2026-08-11T00:00:00.000Z' });
    expect(vodOpeningNow(august, normalizeEventConfig({ freeleechVod: false }), fl('2026-08-11T00:00:00Z'))).toBeNull();
    expect(vodOpeningNow(august, defaultEventConfig(), fl('2026-08-09T00:00:00Z'))).toBeNull();
    expect(vodOpeningNow(august, defaultEventConfig(), null)).toBeNull();
  });

  it("un événement donne la fin de sa période, à l'heure du fuseau", () => {
    const cfg = normalizeEventConfig({ events: { noel: { vod: true } } });
    expect(vodOpeningNow(at('2026-12-10T15:00:00Z'), cfg, null)).toMatchObject({ name: 'Noël', icon: '🎄', kind: 'event', until: '2026-12-28T05:00:00.000Z' });
    expect(endOfLocalDay('2026-07-01', 'America/Toronto').toISOString()).toBe('2026-07-02T04:00:00.000Z');
  });
});

describe("début, fin et délai pour finir", () => {
  it('garde le début tant que ça dure, puis note la fin', () => {
    const first = nextOpening(null, { name: 'Freeleech', icon: '🎁', kind: 'freeleech', until: '2026-08-12T00:00:00.000Z' }, august)!;
    expect(first.since).toBe(august.toISOString());
    const later = nextOpening(first, { name: 'Freeleech', icon: '🎁', kind: 'freeleech', until: '2026-08-13T00:00:00.000Z' }, at('2026-08-11T00:00:00Z'))!;
    expect(later.since).toBe(first.since);
    const stopped = nextOpening(later, null, at('2026-08-11T12:00:00Z'))!;
    expect(stopped.closedAt).toBe('2026-08-11T12:00:00.000Z');
    expect(nextOpening(stopped, null, at('2026-08-20T00:00:00Z'))).toBe(stopped);
    // une nouvelle ouverture après coup repart à neuf
    expect(nextOpening(stopped, { name: 'Noël', icon: '🎄', kind: 'event', until: null }, at('2026-12-01T12:00:00Z'))!.since).toBe('2026-12-01T12:00:00.000Z');
  });

  it('ferme à l\'heure prévue, puis laisse quatre heures', () => {
    const o = opening();
    expect(openingPhase(o, at('2026-08-11T23:59:00Z'))).toBe('open');
    expect(openingPhase(o, at('2026-08-12T00:01:00Z'))).toBe('grace');
    expect(openingPhase(o, new Date(Date.parse(o.until!) + VOD_GRACE_MS + 1))).toBe('closed');
    expect(openingPhase(null)).toBe('closed');
    expect(nextOpening(o, null, at('2026-08-12T00:00:40Z'))!.closedAt).toBe(o.until);
  });
});

describe('membres bloqués', () => {
  it('ratio sous le minimum après la période de grâce, ou trop de hit & run', () => {
    expect(ratioBlock({ uploaded: 1_000_000_000n, downloaded: 20_000_000_000n, minRatio: 0.5 }, 5)).toMatch(/ratio/);
    expect(ratioBlock({ uploaded: 0n, downloaded: 4_000_000_000n, minRatio: 0.5 }, 5)).toBeNull();
    expect(ratioBlock({ uploaded: 20n, downloaded: 0n, minRatio: 0.5 }, 5)).toBeNull();
    expect(hnrBlock(5, 5)).toMatch(/seed/);
    expect(hnrBlock(4, 5)).toBeNull();
  });
});

describe('accès pendant une ouverture', () => {
  const member = { id: 'm', role: 'USER', founderAt: null, donorUntil: null, uploaded: 10n, downloaded: 0n, minRatio: 0.5 };
  const bad = { ...member, id: 'b', uploaded: 1n, downloaded: 900_000_000_000n };
  const prisma = (hnr = 0, started = false) => ({
    peer: { findMany: jest.fn(async () => []) },
    snatch: { count: jest.fn(async () => hnr) },
    user: { findMany: jest.fn(async () => []) },
    playbackPosition: { findFirst: jest.fn(async () => (started ? { id: 'p' } : null)) },
  });
  const now = at('2026-08-11T00:00:00Z');
  afterEach(() => { vodEvent.opening = null; });

  it('ouvre au membre en règle, pas au membre bloqué, et ne change rien pour un donateur', async () => {
    vodEvent.opening = opening();
    expect((await vodDecision(prisma(), member, now)).reason).toBe('freeleech');
    const refused = await vodDecision(prisma(), bad, now);
    expect(refused.reason).toBeNull();
    expect(refused.blocked).toMatch(/ratio/);
    expect((await vodDecision(prisma(9), { ...member, id: 'h' }, now)).blocked).toMatch(/abandonnés/);
    expect((await vodDecision(prisma(9), { ...bad, id: 'd', donorUntil: at('2027-01-01') }, now)).reason).toBe('donor');
  });

  it('en fin d\'ouverture, seul ce qui était commencé reste non compté', async () => {
    vodEvent.opening = opening();
    const after = at('2026-08-12T01:00:00Z');
    expect((await vodDecision(prisma(), { ...member, id: 'g' }, after)).reason).toBe('grace');
    expect(await vodDownloadIsFree(prisma(0, true), { ...member, id: 'g2' }, 't', after)).toBe(true);
    expect(await vodDownloadIsFree(prisma(0, false), { ...member, id: 'g3' }, 't', after)).toBe(false);
    expect(await vodDownloadIsFree(prisma(0, true), { ...member, id: 'g4' }, 't', at('2026-08-12T05:00:00Z'))).toBe(false);
  });
});

describe('textes', () => {
  it('dit jusqu\'à quand, dans l\'application et dans la notification', () => {
    const until = at('2026-12-13T04:59:00Z');
    expect(vodStatusLine('freeleech', null, 'Freeleech', at('2026-12-10T00:00:00Z'), until)!.detail).toMatch(/^jusqu'au 12 déc/);
    const n = openingNotice({ reason: 'event', blocked: null, phase: 'open', opening: opening({ name: 'Noël', icon: '🎄', kind: 'event', until: until.toISOString() }) }, null);
    expect(n.access).toBe('open');
    expect(n.title).toBe('🎄 Noël : Seeduction TV est à toi !');
    expect(n.message).toMatch(/samedi 12 décembre/);
    expect(n.key).toBe('2026-08-10T00:00:00.000Z');
  });

  it('ne notifie ni les membres déjà abonnés, ni les bloqués, ni hors ouverture', () => {
    expect(openingNotice({ reason: 'donor', blocked: null, phase: 'open', opening: opening() }, null).access).toBe('permanent');
    expect(openingNotice({ reason: null, blocked: 'x', phase: 'open', opening: opening() }, null)).toMatchObject({ access: 'blocked', title: null });
    expect(openingNotice({ reason: null, blocked: null, phase: 'closed', opening: null }, '2026-09-01T00:00:00Z')).toMatchObject({ access: 'closed', nextAt: '2026-09-01T00:00:00.000Z' });
    expect(openingNotice({ reason: 'grace', blocked: null, phase: 'grace', opening: opening() }, null).title).toBeNull();
  });
});

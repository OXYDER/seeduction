import { ServiceUnavailableException } from '@nestjs/common';
import { MetadataService } from './metadata.service';

// Seule la régulation des requêtes ThePornDB est exercée : le reste du service n'est pas construit.
function make(fetchJson: jest.Mock) {
  const s: any = Object.create(MetadataService.prototype);
  s.porndbKey = 'k'; s.porndbNextAt = 0; s.porndbCooldownUntil = 0; s.porndbCache = new Map();
  s.logger = { warn: () => undefined };
  s.fetchJson = fetchJson;
  return s as { porndbJson(url: string, interactive?: boolean): Promise<any>; porndbCooldownUntil: number };
}

describe('ThePornDB : requêtes espacées et reprises après un refus (429)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('la même requête n\'est faite qu\'une fois', async () => {
    const f = jest.fn().mockResolvedValue({ data: [1] });
    const s = make(f);
    expect(await s.porndbJson('u1', true)).toEqual({ data: [1] });
    expect(await s.porndbJson('u1', true)).toEqual({ data: [1] });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('en tâche de fond, deux requêtes sont espacées d\'au moins 1,5 s', async () => {
    const f = jest.fn().mockResolvedValue({});
    const s = make(f);
    await s.porndbJson('a');
    const second = s.porndbJson('b');
    await jest.advanceTimersByTimeAsync(1000);
    expect(f).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(600);
    await second;
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('un refus 429 : pause puis nouvel essai qui réussit', async () => {
    const f = jest.fn().mockRejectedValueOnce(new ServiceUnavailableException('Erreur ThePornDB (429).')).mockResolvedValue({ ok: true });
    const s = make(f);
    const p = s.porndbJson('x');
    await jest.advanceTimersByTimeAsync(31_000);
    expect(await p).toEqual({ ok: true });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('une autre erreur n\'est pas rejouée', async () => {
    const f = jest.fn().mockRejectedValue(new ServiceUnavailableException('Erreur ThePornDB (500).'));
    const s = make(f);
    await expect(s.porndbJson('y')).rejects.toThrow('(500)');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('pendant une pause longue, une recherche manuelle reçoit un message clair au lieu d\'attendre', async () => {
    const f = jest.fn().mockResolvedValue({});
    const s = make(f);
    s.porndbCooldownUntil = Date.now() + 30_000;
    await expect(s.porndbJson('z', true)).rejects.toThrow(/réessaie dans 30 secondes/);
    expect(f).not.toHaveBeenCalled();
  });
});

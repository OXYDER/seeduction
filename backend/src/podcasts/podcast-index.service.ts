import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { openText, sealText } from '../common/utils/seal';
import { SettingsService } from '../settings/settings.service';

const BASE = 'https://api.podcastindex.org/api/1.0';
const SETTING = 'podcastIndex';

/** Notre clé n'est pas configurée, ou Podcast Index la refuse : ce n'est pas la faute d'un balado. */
export class PodcastIndexError extends Error {}

/** Le répertoire ouvert Podcast Index (https://podcastindex.org). La clé et son secret sont saisis dans Admin > Balados et gardés chiffrés. */
@Injectable()
export class PodcastIndexService {
  constructor(private settings: SettingsService) {}

  private async keys(): Promise<{ key: string; secret: string } | null> {
    const stored = await this.settings.get<{ key: string; secret: string }>(SETTING);
    const key = stored && openText(stored.key, SETTING);
    const secret = stored && openText(stored.secret, SETTING);
    return key && secret ? { key, secret } : null;
  }

  async configured(): Promise<boolean> {
    return !!(await this.keys());
  }

  private async call(keys: { key: string; secret: string }, path: string, params: Record<string, string | number>): Promise<any> {
    const now = String(Math.floor(Date.now() / 1000));
    const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    let r: Response;
    try {
      r = await fetch(`${BASE}${path}?${query}`, {
        headers: { 'User-Agent': 'podcast-directory-sync/1.0', 'X-Auth-Date': now, 'X-Auth-Key': keys.key, Authorization: createHash('sha1').update(keys.key + keys.secret + now).digest('hex') },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new PodcastIndexError('Podcast Index ne répond pas.');
    }
    if (r.status === 401 || r.status === 403) throw new PodcastIndexError('Podcast Index refuse la clé ou son secret (vérifie aussi l’heure du serveur).');
    if (!r.ok) throw new PodcastIndexError(`Podcast Index a répondu ${r.status}.`);
    return r.json();
  }

  async get(path: string, params: Record<string, string | number>): Promise<any> {
    const keys = await this.keys();
    if (!keys) throw new PodcastIndexError('La clé Podcast Index n’est pas encore saisie (Admin > Balados).');
    return this.call(keys, path, params);
  }

  /** Vérifie la clé avant de l'enregistrer. */
  async save(key: unknown, secret: unknown): Promise<void> {
    const k = String(key ?? '').trim(), s = String(secret ?? '').trim();
    if (!k || !s || k.length > 100 || s.length > 100) throw new BadRequestException('Il faut la clé et le secret fournis par Podcast Index.');
    try { await this.call({ key: k, secret: s }, '/search/byterm', { q: 'balado', max: 1 }); }
    catch (e: any) { throw new BadRequestException(e.message); }
    await this.settings.set(SETTING, { key: sealText(k, SETTING), secret: sealText(s, SETTING) });
  }
}

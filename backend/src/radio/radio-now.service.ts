import { Injectable, Logger } from '@nestjs/common';
import { combine, NowPlaying, nowSources, readSource } from './radio-now';

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; radio-directory-sync/1.0)' };
const MAX_BODY = 1_500_000;
const KEPT = 300;

/**
 * Va chercher ce qui joue chez les diffuseurs, seulement quand quelqu'un écoute. Tout reste en mémoire (aucune écriture sur le disque du NAS),
 * et une même adresse n'est demandée qu'une fois par période, peu importe le nombre d'auditeurs.
 */
@Injectable()
export class RadioNowService {
  private readonly log = new Logger(RadioNowService.name);
  private readonly memo = new Map<string, { until: number; body: Promise<string | null> }>();

  async of(station: { url: string; callSign: string | null }, now = Date.now()): Promise<NowPlaying> {
    const parts = await Promise.all(nowSources(station, now).map(async (source) => {
      const body = await this.body(source.url, source.ttl, now);
      return body === null ? null : readSource(source.parser, body, now);
    }));
    return combine(parts.filter((p): p is NowPlaying => !!p));
  }

  private body(url: string, ttl: number, now: number): Promise<string | null> {
    const kept = this.memo.get(url);
    if (kept && kept.until > now) return kept.body;
    const body = this.download(url);
    this.memo.delete(url);
    this.memo.set(url, { until: now + ttl, body });
    if (this.memo.size > KEPT) this.memo.delete(this.memo.keys().next().value as string);
    return body;
  }

  /** Un site en panne ne doit jamais gêner l'écoute : on répond « rien », et on redemandera à la période suivante. */
  private async download(url: string): Promise<string | null> {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const text = await res.text();
      return text.length > MAX_BODY ? null : text;
    } catch (e: any) {
      this.log.debug(`${new URL(url).hostname} : ${e?.message}`);
      return null;
    }
  }
}

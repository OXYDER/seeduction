import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Limite de requêtes en mémoire (fenêtre glissante simple) pour les routes qui s'identifient par passkey et échappent à la limite générale (lecteurs externes, application) :
 * sans elle, une boucle de requêtes à 2 à 4 écritures chacune pouvait saturer les disques du NAS.
 */
export class RateGate {
  private hits = new Map<string, { count: number; start: number }>();
  constructor(private limit: number, private windowMs: number) {}

  /** Compte une requête pour cette clé ; lève un 429 si la limite de la fenêtre est dépassée. */
  take(key: string, now = Date.now()) {
    const hit = this.hits.get(key);
    if (!hit || now - hit.start >= this.windowMs) {
      if (this.hits.size > 20_000) for (const [k, v] of this.hits) if (now - v.start >= this.windowMs) this.hits.delete(k);
      this.hits.set(key, { count: 1, start: now });
      return;
    }
    if (++hit.count > this.limit) throw new HttpException('Trop de requêtes : patiente un instant', HttpStatus.TOO_MANY_REQUESTS);
  }
}

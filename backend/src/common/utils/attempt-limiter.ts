import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Limiteur de tentatives en mémoire (connexion, NIP...) : par clé, `limit` échecs par fenêtre de `windowMs`.
 * Pour résister aux essais lancés en parallèle, on compte la tentative AVANT de vérifier le secret (`fail`), puis on l'efface si le secret était bon (`reset`).
 */
export class AttemptLimiter {
  private entries = new Map<string, { count: number; windowStart: number }>();
  constructor(private limit: number, private windowMs: number) {}

  /** Lève une erreur 429 si la clé a déjà épuisé ses tentatives dans la fenêtre. */
  assertAllowed(key: string) {
    const entry = this.entries.get(key);
    if (entry && Date.now() - entry.windowStart < this.windowMs && entry.count >= this.limit) {
      const minutes = Math.ceil((this.windowMs - (Date.now() - entry.windowStart)) / 60_000);
      throw new HttpException(`Trop de tentatives. Réessaie dans ${minutes} minute(s).`, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  fail(key: string) {
    const now = Date.now();
    const entry = this.entries.get(key);
    if (!entry || now - entry.windowStart >= this.windowMs) this.entries.set(key, { count: 1, windowStart: now });
    else entry.count++;
    if (this.entries.size > 5000) for (const [k, v] of this.entries) if (now - v.windowStart >= this.windowMs) this.entries.delete(k);
  }

  /** Annule un échec compté d'avance (le secret vérifié était le bon). */
  unfail(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.count <= 1) this.entries.delete(key);
    else entry.count--;
  }

  reset(key: string) {
    this.entries.delete(key);
  }
}

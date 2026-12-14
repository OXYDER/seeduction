/** Les compteurs des filtres (« Rock (312) ») : une seule lecture des fiches, comptée ici, gardée quelques minutes pour ménager le disque du NAS. */
const KEEP_MS = 10 * 60_000;
const KEEP_MAX = 100;

export function tally(values: (string | string[])[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const value of values) for (const v of Array.isArray(value) ? value : [value]) out[v] = (out[v] ?? 0) + 1;
  return out;
}

export class Memo<T> {
  private readonly kept = new Map<string, { until: number; value: Promise<T> }>();

  get(key: string, make: () => Promise<T>, now = Date.now()): Promise<T> {
    const hit = this.kept.get(key);
    if (hit && hit.until > now) return hit.value;
    const value = make();
    this.kept.delete(key);
    this.kept.set(key, { until: now + KEEP_MS, value });
    if (this.kept.size > KEEP_MAX) this.kept.delete(this.kept.keys().next().value as string);
    value.catch(() => this.kept.delete(key)); // un raté ne reste pas en mémoire
    return value;
  }

  clear(): void { this.kept.clear(); }
}

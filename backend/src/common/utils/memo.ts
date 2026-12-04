/**
 * Petit cache en mémoire pour les réponses lourdes et COMMUNES à tous les membres (statistiques, classements) : calculées une fois, puis servies à tout le monde
 * pendant `ttlMs`. Quand beaucoup de demandes arrivent en même temps sur un résultat expiré, un seul calcul est lancé et les autres l'attendent.
 * Un échec n'est jamais gardé. Ne pas y mettre de données propres à un membre.
 */
export function createMemo(ttlMs: number, max = 50) {
  const hits = new Map<string, { at: number; value: unknown }>();
  const running = new Map<string, Promise<unknown>>();
  return {
    get<T>(key: string, load: () => Promise<T>): Promise<T> {
      const hit = hits.get(key);
      if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.value as T);
      const pending = running.get(key);
      if (pending) return pending as Promise<T>;
      const run = load()
        .then((value) => {
          hits.delete(key);
          hits.set(key, { at: Date.now(), value });
          if (hits.size > max) hits.delete(hits.keys().next().value as string);
          return value;
        })
        .finally(() => running.delete(key));
      running.set(key, run);
      return run;
    },
    clear() { hits.clear(); },
  };
}

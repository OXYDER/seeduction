import { useCallback, useState } from 'react';
import { useAuthStore } from '../store/auth';

/**
 * Dernier contenu connu d'une page, gardé dans le navigateur : à la visite suivante il s'affiche tout de suite, puis les données fraîches le remplacent.
 * Propre à chaque compte (ou profil), effacé à la déconnexion et dès qu'un réglage du compte change (contenu adulte, confidentialité...).
 */
const PREFIX = 'sd-snap:';
const MAX_CHARS = 400_000;

const keyOf = (name: string, userId: string) => `${PREFIX}${userId}:${name}`;

export function readSnapshot<T>(name: string, userId: string | undefined): T | null {
  if (!userId) return null;
  try { const raw = localStorage.getItem(keyOf(name, userId)); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}

export function writeSnapshot(name: string, userId: string | undefined, value: unknown): void {
  if (!userId) return;
  try {
    const raw = JSON.stringify(value);
    if (raw && raw.length <= MAX_CHARS) localStorage.setItem(keyOf(name, userId), raw);
  } catch { /* stockage plein ou indisponible : la page se chargera simplement comme avant */ }
}

/** Les listes déjà vues pendant la visite (retour en arrière, changement d'onglet) : réaffichées tout de suite. La dernière de chaque page survit au rechargement. */
const seen = new Map<string, unknown>();

export function recallList<T>(page: string, key: string, userId: string | undefined): T | null {
  const hit = seen.get(`${userId}:${page}:${key}`) as T | undefined;
  if (hit) return hit;
  const last = readSnapshot<{ key: string; data: T }>(`list.${page}`, userId);
  return last && last.key === key ? last.data : null;
}

export function rememberList(page: string, key: string, userId: string | undefined, data: unknown): void {
  if (!userId) return;
  const id = `${userId}:${page}:${key}`;
  seen.delete(id);
  seen.set(id, data);
  if (seen.size > 40) seen.delete(seen.keys().next().value as string);
  writeSnapshot(`list.${page}`, userId, { key, data });
}

export function clearSnapshots(): void {
  seen.clear();
  try { for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key); } catch { /* rien à effacer */ }
}

/** Comme useState, mais repart du dernier état connu et le garde à chaque mise à jour. */
export function useSnapshot<T>(name: string, initial: T): [T, (value: T | ((current: T) => T)) => void] {
  const userId = useAuthStore((s) => s.user?.id);
  const [value, setValue] = useState<T>(() => readSnapshot<T>(name, userId) ?? initial);
  const set = useCallback((next: T | ((current: T) => T)) => {
    setValue((current) => {
      const result = typeof next === 'function' ? (next as (c: T) => T)(current) : next;
      writeSnapshot(name, userId, result);
      return result;
    });
  }, [name, userId]);
  return [value, set];
}

import { appendFileSync, readFileSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * Arrêt brutal du serveur : le processus meurt tout de suite, trop vite pour écrire dans la base. On note donc la cause dans un petit fichier (écriture synchrone),
 * que le démarrage suivant lit et verse dans Admin > Erreurs. Le fichier survit au redémarrage automatique de Docker (même conteneur).
 */
const FILE = process.env.CRASH_FILE || join(tmpdir(), 'seeduction-crash.jsonl');

export function noteCrash(err: unknown, origin: string): void {
  try {
    const e = err as Error;
    appendFileSync(FILE, JSON.stringify({ at: Date.now(), origin, message: String(e?.message ?? err).slice(0, 600), stack: String(e?.stack ?? '').slice(0, 4000) }) + '\n');
  } catch { /* rien d'autre à faire : le processus est en train de mourir */ }
}

/** Les arrêts notés avant le démarrage actuel (le fichier est vidé après lecture). */
export function takeCrashes(): { at: number; origin: string; message: string; stack: string }[] {
  try {
    const rows = readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    unlinkSync(FILE);
    return rows.slice(-20);
  } catch { return []; }
}

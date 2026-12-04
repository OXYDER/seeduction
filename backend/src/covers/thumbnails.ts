/**
 * Miniatures des affiches : les listes montrent les images en petit, inutile d'envoyer l'image complète (jusqu'à 2000 px).
 * Une miniature est fabriquée à la première demande puis gardée sur le disque (THUMB_CACHE_DIR). Ce n'est qu'un cache : il n'est pas sauvegardé,
 * il peut être effacé à tout moment, et il EST effacé lors d'une alerte générale (aucune image en clair ne doit rester).
 */
import * as fs from 'fs/promises';
import * as path from 'path';

export const THUMB_WIDTHS = [160, 420, 840];
const THUMB_QUALITY = 78;
const MAX_RUNNING = 2; // fabrication limitée : une page neuve pleine d'affiches ne doit pas ralentir le reste du site

export const thumbDir = () => path.resolve(process.env.THUMB_CACHE_DIR ?? './storage/thumbs');

const pending = new Map<string, Promise<string | null>>();
const useOriginal = new Set<string>();
let running = 0;
const queue: (() => void)[] = [];

async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) await new Promise<void>((free) => queue.push(free));
  else running++;
  try { return await work(); } finally {
    const next = queue.shift();
    if (next) next(); else running--;
  }
}

/** Chemin de la miniature à servir, ou `null` s'il faut servir l'image d'origine (largeur inconnue, GIF, image animée, déjà plus petite, erreur). */
export async function thumbnailFor(source: string, filename: string, width: number): Promise<string | null> {
  if (!THUMB_WIDTHS.includes(width) || /\.gif$/i.test(filename)) return null;
  const key = `${width}/${filename}`;
  if (useOriginal.has(key)) return null;
  const out = path.join(thumbDir(), String(width), `${filename}.webp`);
  try { await fs.access(out); return out; } catch { /* pas encore fabriquée */ }

  let job = pending.get(key);
  if (!job) {
    job = slot(() => build(source, out, key, width)).finally(() => pending.delete(key));
    pending.set(key, job);
  }
  return job;
}

async function build(source: string, out: string, key: string, width: number): Promise<string | null> {
  try {
    const m: any = await import('sharp');
    const sharp = m.default ?? m;
    const input = await fs.readFile(source);
    const opts = { failOn: 'none', limitInputPixels: 100_000_000 };
    const meta = await sharp(input, opts).metadata();
    const small: Buffer | null = (meta.pages ?? 1) > 1 ? null
      : await sharp(input, opts).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: THUMB_QUALITY, effort: 4 }).toBuffer();
    if (!small || small.length >= input.length) {
      if (useOriginal.size > 20_000) useOriginal.clear();
      useOriginal.add(key);
      return null;
    }
    await fs.mkdir(path.dirname(out), { recursive: true });
    const tmp = `${out}.${process.pid}.tmp`;
    await fs.writeFile(tmp, small);
    await fs.rename(tmp, out);
    return out;
  } catch {
    return null; // l'image d'origine est servie
  }
}

/** Efface toutes les miniatures (le dossier lui-même reste : c'est un volume monté). */
export async function purgeThumbnails(): Promise<void> {
  useOriginal.clear();
  let entries: string[];
  try { entries = await fs.readdir(thumbDir()); } catch { return; }
  for (const e of entries) await fs.rm(path.join(thumbDir(), e), { recursive: true, force: true });
}

/**
 * Miniatures des affiches : les listes montrent les images en petit, inutile d'envoyer l'image complète (jusqu'à 2000 px).
 * Les miniatures sont fabriquées dès qu'une image est enregistrée (personne n'attend à la première visite), puis gardées sur le disque
 * (THUMB_CACHE_DIR) sans limite de temps : elles ne sont retirées que si le torrent est supprimé ou son image remplacée. Celles qui manquent
 * (images d'avant, restauration) sont préparées en arrière-plan au démarrage, ou à la demande. Le dossier n'est pas sauvegardé (il se refabrique),
 * et il EST effacé lors d'une alerte générale (aucune image en clair ne doit rester).
 */
import * as fs from 'fs/promises';
import * as path from 'path';

/** 240 et 320 : les affiches d'une télé ou d'une rangée sur téléphone, qui recevaient jusque-là la taille 420. */
export const THUMB_WIDTHS = [160, 240, 320, 420, 840];
const THUMB_QUALITY = 78;
const MAX_RUNNING = 2; // fabrication limitée : une page neuve pleine d'affiches ne doit pas ralentir le reste du site

export const thumbDir = () => path.resolve(process.env.THUMB_CACHE_DIR ?? './storage/thumbs');

const pending = new Map<string, Promise<string | null>>();
const useOriginal = new Set<string>();
let running = 0;
/** Change à chaque effacement général : une fabrication commencée avant ne doit rien réécrire ensuite. */
let epoch = 0;
const outOf = (filename: string, width: number) => path.join(thumbDir(), String(width), `${filename}.webp`);
/** Témoin « pas de miniature utile pour cette image » (déjà petite, animée) : on ne la relit pas à chaque redémarrage. */
const markerOf = (out: string) => `${out}.orig`;
const exists = (file: string) => fs.access(file).then(() => true, () => false);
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
  const out = outOf(filename, width);
  if (await exists(out)) return out;
  if (await exists(markerOf(out))) { remember(key); return null; }

  let job = pending.get(key);
  if (!job) {
    job = slot(() => build(source, out, key, width)).finally(() => pending.delete(key));
    pending.set(key, job);
  }
  return job;
}

function remember(key: string) {
  if (useOriginal.size > 20_000) useOriginal.clear();
  useOriginal.add(key);
}

async function build(source: string, out: string, key: string, width: number): Promise<string | null> {
  const started = epoch;
  try {
    const m: any = await import('sharp');
    const sharp = m.default ?? m;
    const input = await fs.readFile(source);
    const opts = { failOn: 'none', limitInputPixels: 100_000_000 };
    const meta = await sharp(input, opts).metadata();
    const small: Buffer | null = (meta.pages ?? 1) > 1 ? null
      : await sharp(input, opts).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: THUMB_QUALITY, effort: 4 }).toBuffer();
    if (started !== epoch) return null;
    await fs.mkdir(path.dirname(out), { recursive: true });
    if (!small || small.length >= input.length) {
      remember(key);
      await fs.writeFile(markerOf(out), '');
      return null;
    }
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
  epoch++;
  useOriginal.clear();
  let entries: string[];
  try { entries = await fs.readdir(thumbDir()); } catch { return; }
  for (const e of entries) await fs.rm(path.join(thumbDir(), e), { recursive: true, force: true });
}

// ---------------------------------------------------------------- préparation à l'avance

/** Toutes les tailles d'une image. */
export async function prepareThumbnails(source: string, filename: string): Promise<void> {
  for (const width of THUMB_WIDTHS) await thumbnailFor(source, filename, width);
}

let lane: Promise<void> = Promise.resolve();
/** À l'enregistrement d'une image : ses miniatures sont fabriquées aussitôt, une image à la fois, sans faire attendre l'envoi. */
export function queueThumbnails(source: string, filename: string): Promise<void> {
  lane = lane.then(() => prepareThumbnails(source, filename)).catch(() => undefined);
  return lane;
}

async function prepared(filename: string): Promise<boolean> {
  for (const width of THUMB_WIDTHS) {
    const out = outOf(filename, width);
    if (!(await exists(out)) && !(await exists(markerOf(out)))) return false;
  }
  return true;
}

/**
 * Rattrapage : prépare les miniatures qui manquent aux images déjà enregistrées, les plus récentes d'abord (ce sont elles qu'on regarde),
 * une à la fois. Après chaque image, il se repose au moins aussi longtemps qu'il a travaillé : il n'occupe jamais plus de la moitié du temps,
 * et ralentit de lui-même quand le NAS est chargé. S'arrête si les miniatures sont effacées entre-temps. Renvoie le nombre d'images traitées.
 */
export async function prepareAllThumbnails(dir: string, pauseMs = 300): Promise<number> {
  const started = epoch;
  let names: string[];
  try { names = await fs.readdir(dir); } catch { return 0; }
  const missing: { name: string; time: number }[] = [];
  for (const name of names) {
    if (!/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(name) || (await prepared(name))) continue;
    const info = await fs.stat(path.join(dir, name)).catch(() => null);
    if (info) missing.push({ name, time: info.mtimeMs });
  }
  missing.sort((a, b) => b.time - a.time);
  let done = 0;
  for (const m of missing) {
    if (started !== epoch) break;
    const t0 = Date.now();
    await prepareThumbnails(path.join(dir, m.name), m.name);
    done++;
    if (pauseMs) await new Promise((r) => setTimeout(r, Math.min(10_000, Math.max(pauseMs, Date.now() - t0))));
  }
  return done;
}

// ---------------------------------------------------------------- retrait

const LOCAL = /^\/api\/covers\/([a-f0-9-]+\.(?:jpg|png|webp|gif))$/i;

/** Les images d'un torrent enregistrées sur Seeduction : affiche, décor, galerie, vignette de la bande-annonce. */
export function torrentImages(t: { coverImage?: string | null; metadata?: unknown } | null | undefined): string[] {
  const m = (t?.metadata ?? {}) as { backdrop?: unknown; gallery?: unknown; trailer?: { poster?: unknown } | null };
  const all = [t?.coverImage, m.backdrop, ...(Array.isArray(m.gallery) ? m.gallery : []), m.trailer?.poster];
  return [...new Set(all.filter((u): u is string => typeof u === 'string' && LOCAL.test(u)))];
}

export async function dropThumbnails(url: string): Promise<void> {
  const filename = LOCAL.exec(url)?.[1];
  if (!filename) return;
  for (const width of THUMB_WIDTHS) {
    useOriginal.delete(`${width}/${filename}`);
    const out = outOf(filename, width);
    await fs.rm(out, { force: true });
    await fs.rm(markerOf(out), { force: true });
  }
}

/**
 * Un torrent supprimé ou modifié : retire les miniatures des images qu'il ne montre plus, sauf si un autre torrent a la même affiche.
 * L'image d'origine n'est pas touchée : si elle sert encore ailleurs, sa miniature se refait toute seule. Jamais bloquant.
 */
export async function releaseThumbnails(stillUsed: (url: string) => Promise<number>, before: string[], after: string[] = []): Promise<void> {
  for (const url of before) {
    if (after.includes(url)) continue;
    try { if ((await stillUsed(url)) === 0) await dropThumbnails(url); } catch { /* la miniature reste : sans conséquence */ }
  }
}

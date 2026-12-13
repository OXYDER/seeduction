import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { THUMB_WIDTHS, dropThumbnails, prepareAllThumbnails, purgeThumbnails, queueThumbnails, releaseThumbnails, thumbDir, thumbnailFor, torrentImages } from './thumbnails';
import { createMemo } from '../common/utils/memo';

describe('miniatures des affiches', () => {
  let dir: string;
  let source: string;
  const name = 'aaaaaaaa-0000-0000-0000-000000000000.jpg';

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thumbs-'));
    process.env.THUMB_CACHE_DIR = path.join(dir, 'cache');
    source = path.join(dir, name);
    const sharp = require('sharp');
    const noise = Buffer.alloc(1200 * 1800 * 3);
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 7919) % 251;
    await sharp(noise, { raw: { width: 1200, height: 1800, channels: 3 } }).jpeg({ quality: 95 }).toFile(source);
  });
  afterAll(async () => { delete process.env.THUMB_CACHE_DIR; await fs.rm(dir, { recursive: true, force: true }); });

  it('fabrique une image plus petite, à la largeur demandée, puis la réutilise', async () => {
    const [a, b] = await Promise.all([thumbnailFor(source, name, 420), thumbnailFor(source, name, 420)]);
    expect(a).toBeTruthy();
    expect(b).toBe(a);
    const sharp = require('sharp');
    expect((await sharp(await fs.readFile(a!)).metadata()).width).toBe(420);
    expect((await fs.stat(a!)).size).toBeLessThan((await fs.stat(source)).size);
    expect(await thumbnailFor(source, name, 420)).toBe(a);
  });

  it('refuse les largeurs libres et les GIF : l’image d’origine est servie', async () => {
    expect(await thumbnailFor(source, name, 421)).toBeNull();
    expect(await thumbnailFor(source, 'a.gif', 420)).toBeNull();
  });

  it('une alerte générale efface toutes les miniatures', async () => {
    await thumbnailFor(source, name, 160);
    await purgeThumbnails();
    expect(await fs.readdir(thumbDir())).toEqual([]);
  });
});

describe('miniatures préparées à l’avance et gardées', () => {
  let dir: string;
  let covers: string;
  const big = 'bbbbbbbb-0000-0000-0000-000000000000.jpg';
  const small = 'cccccccc-0000-0000-0000-000000000000.webp';
  const thumbs = async (name: string) => Promise.all(THUMB_WIDTHS.map(async (w) => (await fs.readdir(path.join(thumbDir(), String(w))).catch(() => [] as string[])).filter((f) => f.startsWith(name))));

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thumbs2-'));
    process.env.THUMB_CACHE_DIR = path.join(dir, 'cache');
    covers = path.join(dir, 'covers');
    await fs.mkdir(path.join(covers, 'sounds'), { recursive: true });
    const sharp = require('sharp');
    const noise = Buffer.alloc(1200 * 1800 * 3);
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 7919) % 251;
    await sharp(noise, { raw: { width: 1200, height: 1800, channels: 3 } }).jpeg({ quality: 95 }).toFile(path.join(covers, big));
    await sharp({ create: { width: 20, height: 20, channels: 3, background: '#123' } }).webp({ quality: 1, effort: 6 }).toFile(path.join(covers, small));
  });
  afterAll(async () => { delete process.env.THUMB_CACHE_DIR; await fs.rm(dir, { recursive: true, force: true }); });

  it('dès l’enregistrement, toutes les tailles sont prêtes', async () => {
    await queueThumbnails(path.join(covers, big), big);
    expect(await thumbs(big)).toEqual(THUMB_WIDTHS.map(() => [`${big}.webp`]));
  });

  it('le rattrapage ne traite que ce qui manque, et retient les images qui n’ont pas besoin de miniature', async () => {
    expect(await prepareAllThumbnails(covers, 0)).toBe(1); // la petite image seulement
    expect((await thumbs(small))[0]).toEqual([`${small}.webp.orig`]);
    expect(await prepareAllThumbnails(covers, 0)).toBe(0);
    expect(await prepareAllThumbnails(path.join(dir, 'absent'), 0)).toBe(0);
  });

  it('retire les miniatures d’un torrent supprimé ou modifié, sauf si un autre torrent montre la même affiche', async () => {
    const url = `/api/covers/${big}`;
    await releaseThumbnails(async () => 1, [url]);
    expect((await thumbs(big))[1]).toHaveLength(1);
    await releaseThumbnails(async () => 0, [url], [url]); // l’image est toujours montrée
    expect((await thumbs(big))[1]).toHaveLength(1);
    await releaseThumbnails(async () => 0, [url]);
    expect(await thumbs(big)).toEqual(THUMB_WIDTHS.map(() => []));
    // elle se refabrique si on la redemande
    expect(await thumbnailFor(path.join(covers, big), big, 420)).toBeTruthy();
    await dropThumbnails('https://ailleurs.example/x.jpg'); // adresse externe : rien à faire
  });

  it('connaît toutes les images d’un torrent', () => {
    const u = (n: number) => `/api/covers/0000000${n}-aaaa.jpg`;
    expect(torrentImages({ coverImage: u(1), metadata: { backdrop: u(2), gallery: [u(3), u(2), 'https://x.example/y.jpg'], trailer: { poster: u(4) } } })).toEqual([u(1), u(2), u(3), u(4)]);
    expect(torrentImages(null)).toEqual([]);
  });
});

describe('cache partagé des réponses communes', () => {
  it('un seul calcul pour des demandes simultanées, puis le résultat gardé', async () => {
    const memo = createMemo(1000);
    const load = jest.fn(async () => 42);
    expect(await Promise.all([memo.get('a', load), memo.get('a', load)])).toEqual([42, 42]);
    await memo.get('a', load);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('un échec n’est pas gardé', async () => {
    const memo = createMemo(1000);
    await expect(memo.get('a', async () => { throw new Error('base'); })).rejects.toThrow('base');
    await expect(memo.get('a', async () => 1)).resolves.toBe(1);
  });
});

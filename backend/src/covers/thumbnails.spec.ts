import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { purgeThumbnails, thumbDir, thumbnailFor } from './thumbnails';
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

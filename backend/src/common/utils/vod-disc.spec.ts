import { isDiscCopy, videoFiles } from './vod';

const f = (path: string, size = 47 * 1024 ** 3) => ({ path, size });

describe('Copies de disque', () => {
  it('reconnaît une image ISO, un Blu-ray (BDMV) et un DVD (VIDEO_TS)', () => {
    expect(isDiscCopy([f('ulysse.31.s01d04.french.complete.bluray-hibou.iso'), f('ulysse.31.nfo', 3600)])).toBe(true);
    expect(isDiscCopy([f('Film/BDMV/STREAM/00001.m2ts'), f('Film/BDMV/index.bdmv', 200)])).toBe(true);
    expect(isDiscCopy([f('Film\\BDMV\\STREAM\\00001.m2ts')])).toBe(true);
    expect(isDiscCopy([f('Film/VIDEO_TS/VTS_01_1.VOB')])).toBe(true);
  });

  it('laisse passer les vidéos ordinaires, même à côté d’une image disque', () => {
    expect(isDiscCopy([f('Show.S01E01.mkv')])).toBe(false);
    expect(isDiscCopy([f('Film.m2ts')])).toBe(false);
    expect(isDiscCopy([f('Film.mkv'), f('bonus.iso')])).toBe(false);
    expect(isDiscCopy(undefined)).toBe(false);
  });

  it('ne compte pas les morceaux d’un Blu-ray parmi les vidéos lisibles, sans déplacer les numéros des autres', () => {
    expect(videoFiles([f('X/BDMV/STREAM/00001.m2ts'), f('X/bonus.mkv')]).map((v) => v.index)).toEqual([1]);
  });
});

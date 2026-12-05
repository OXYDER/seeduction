import { contentMismatch, isMostlyVideo, videoShare } from './content-check';

const f = (path: string, size: number) => ({ path, size });

describe('content-check', () => {
  const episode = [f('Le.Livre.De.La.Jungle.1989.E47.FRENCH.1080p.WEB.x264-D4KiD.mkv', 900_000_000), f('release.nfo', 4_000)];

  it('reconnaît un torrent surtout fait de vidéo', () => {
    expect(isMostlyVideo(episode)).toBe(true);
    expect(videoShare([])).toBe(0);
    expect(isMostlyVideo([f('livre.epub', 3_000_000), f('couverture.jpg', 200_000)])).toBe(false);
  });

  it('refuse une vidéo dans les livres, quel que soit le nom', () => {
    expect(contentMismatch('LIVRE', 'Le Livre de la jungle', episode)).toContain('vidéos');
    expect(contentMismatch('FILM', 'Le Livre de la jungle', episode)).toBeNull();
    expect(contentMismatch(null, 'Le Livre de la jungle', episode)).toBeNull();
  });

  it('laisse passer un livre avec une petite vidéo en bonus', () => {
    expect(contentMismatch('LIVRE', 'Manuel', [f('manuel.pdf', 80_000_000), f('bonus.mp4', 20_000_000)])).toBeNull();
  });

  it('musique : un clip ou un concert est accepté, un épisode de série non', () => {
    const clip = [f('concert.mkv', 4_000_000_000)];
    expect(contentMismatch('MUSIQUE', 'Artiste.Live.2024.1080p.BluRay', clip)).toBeNull();
    expect(contentMismatch('MUSIQUE', 'La.Voix.S02E05.FRENCH.720p', clip)).toContain('épisode');
  });
});

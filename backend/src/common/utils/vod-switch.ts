/**
 * Quand la version qu'on regardait n'est plus partagée : laquelle proposer à la place, et à quelles positions de lecture se fier. Logique pure (testée).
 */
import { parseEpisode, resolutionHeight, videoFiles } from './vod';
import { numOf } from './watch-progress';

export interface EpisodeRef { season: number; episode: number }
export interface ReleaseLike { name: string; season?: string | null; episode?: string | null; fileList?: unknown }

/** Quel épisode est ce fichier du torrent (null : un film, ou rien de reconnaissable). */
export function episodeRefOf(t: ReleaseLike, fileIndex: number): EpisodeRef | null {
  const files = videoFiles(t.fileList);
  const file = files.find((f) => f.index === fileIndex);
  const fromFile = file ? parseEpisode(file.path) : null;
  if (fromFile) return fromFile;
  if (files.length > 1) return null; // un pack dont ce fichier n'est pas numéroté : on ne devine pas
  const season = numOf(t.season), episode = numOf(t.episode);
  return season != null && episode != null ? { season, episode } : parseEpisode(t.name);
}

export const sameEpisode = (a: EpisodeRef | null, b: EpisodeRef | null): boolean =>
  (a === null && b === null) || (a !== null && b !== null && a.season === b.season && a.episode === b.episode);

/** Le fichier à lire dans une autre release : l'épisode voulu, ou la plus grosse vidéo pour un film ; null si elle ne le contient pas. */
export function matchingFile(t: ReleaseLike & { size: number }, ref: EpisodeRef | null): { fileIndex: number; size: number } | null {
  const files = videoFiles(t.fileList);
  if (!ref) {
    if (parseEpisode(t.name) || numOf(t.episode) != null) return null; // un épisode ne remplace pas un film
    const main = files.length ? files.reduce((a, b) => (b.size > a.size ? b : a)) : null;
    return { fileIndex: main?.index ?? 0, size: main?.size ?? t.size };
  }
  for (const f of files) if (sameEpisode(episodeRefOf(t, f.index), ref)) return { fileIndex: f.index, size: f.size };
  return !files.length && sameEpisode(episodeRefOf(t, 0), ref) ? { fileIndex: 0, size: t.size } : null;
}

export interface Alternative { torrentId: string; fileIndex: number; size: number; seeders: number; resolution: string | null; language: string | null }

const sameText = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * `best` : ce qui ressemble le plus à ce qu'on regardait (la langue d'abord, puis la définition la plus proche, puis les seeders).
 * `lighter` : pour une connexion trop lente, la plus belle des versions nettement plus petites (la même langue d'abord).
 * Jamais la version actuelle, jamais une version sans seeder.
 */
export function pickAlternatives(current: { torrentId: string; size: number; resolution?: string | null; language?: string | null }, options: Alternative[]): { best: Alternative | null; lighter: Alternative | null } {
  const usable = options.filter((o) => o.torrentId !== current.torrentId && o.seeders >= 1);
  const height = resolutionHeight(current.resolution ?? null);
  const language = (o: Alternative) => (sameText(o.language, current.language) ? 1 : 0);
  const gap = (o: Alternative) => Math.abs(resolutionHeight(o.resolution) - height);
  const best = [...usable].sort((a, b) => language(b) - language(a) || gap(a) - gap(b) || b.seeders - a.seeders)[0] ?? null;
  const lighter = usable.filter((o) => o.size > 0 && o.size <= current.size * 0.7)
    .sort((a, b) => language(b) - language(a) || resolutionHeight(b.resolution) - resolutionHeight(a.resolution) || b.seeders - a.seeders || b.size - a.size)[0] ?? null;
  return { best, lighter };
}

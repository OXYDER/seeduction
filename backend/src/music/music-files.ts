/**
 * Section « Musique » de Seeduction TV : ce qu'on lit dans un torrent de musique (logique pure, testée).
 * Le numéro d'un fichier est celui de la liste du torrent : l'application télécharge exactement ce fichier-là.
 */

import { releaseTitle } from '../torrents/group-key';

/** Les catégories « musique » du site (choisies par l'équipe) ; leurs sous-catégories sont comprises. */
export const MUSIC_CATEGORY_IDS = ['fc101c27-4055-4324-be65-55c139ad86ba', 'b67a440d-523c-4ca9-865c-054321acf449'];

export const AUDIO_FILE = /\.(mp3|flac|m4a|m4b|aac|ogg|oga|opus|wav|aif|aiff|wma|alac|ape|wv|dsf|dff|mka)$/i;

export interface AudioFile { index: number; path: string; size: number }

export interface Track {
  index: number;
  title: string;
  artist: string | null;
  number: number | null;
  disc: number | null;
  size: number;
  format: string;
}

export interface AlbumName { artist: string | null; album: string; year: number | null }

/** Les fichiers audio d'un torrent (les fichiers cachés laissés par un Mac n'en sont pas). */
export function audioFiles(fileList: unknown): AudioFile[] {
  if (!Array.isArray(fileList)) return [];
  const out: AudioFile[] = [];
  fileList.forEach((f: any, index) => {
    const path = String(f?.path ?? f?.name ?? '');
    const size = Number(f?.size ?? f?.length ?? 0);
    if (size > 0 && AUDIO_FILE.test(path) && !/(^|[\\/])(__MACOSX[\\/]|\._)/.test(path)) out.push({ index, path, size });
  });
  return out;
}

const extensionOf = (path: string) => (/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? '').toUpperCase();

/** Le format le plus présent : « FLAC », « MP3 »… */
export function formatOf(files: { path: string }[]): string {
  const counts = new Map<string, number>();
  for (const f of files) { const e = extensionOf(f.path); if (e) counts.set(e, (counts.get(e) ?? 0) + 1); }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

const DISC_FOLDER = /(?:^|[\s_\-([])(?:cd|disc|disk|disque)[\s_.-]?(\d{1,2})(?=$|[\s_\-)\]])/i;

function numberAndTitle(base: string): { disc: number | null; number: number | null; title: string } {
  let m = /^\s*(\d)[-.](\d{2})[\s._)\]-]+(.+)$/.exec(base); // « 1-01 Titre » : disque et piste
  if (m) return { disc: Number(m[1]), number: Number(m[2]), title: m[3] };
  m = /^\s*(\d{1,3})\s*[-._)\]]+\s*(.+)$/.exec(base) // « 01 - Titre », « 7. Titre »
    ?? /^\s*(0\d|\d{2,3})\s+(.+)$/.exec(base); // « 07 Titre » (un seul chiffre sans ponctuation fait partie du titre : « 7 Rings »)
  return m ? { disc: null, number: Number(m[1]), title: m[2] } : { disc: null, number: null, title: base };
}

const natural = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

/** Les pistes dans l'ordre d'écoute (disque, dossier, numéro), avec des titres lisibles. */
export function tracksOf(fileList: unknown): Track[] {
  const rows = audioFiles(fileList).map((f) => {
    const parts = f.path.split(/[\\/]/);
    const file = parts.pop()!;
    let base = file.replace(/\.[a-z0-9]+$/i, '');
    if (!base.includes(' ')) base = base.replace(/_/g, ' ').replace(/-/g, ' - ').replace(/ {2,}/g, ' '); // nom de « scène » sans espaces
    else base = base.replace(/_/g, ' ');
    const read = numberAndTitle(base.trim());
    const folderDisc = parts.map((p) => DISC_FOLDER.exec(p)?.[1]).filter(Boolean).pop();
    return {
      folder: parts.join('/'),
      track: {
        index: f.index, title: read.title.replace(/^[\s-]+|[\s-]+$/g, '') || base.trim(), artist: null as string | null,
        number: read.number, disc: folderDisc ? Number(folderDisc) : read.disc, size: f.size, format: extensionOf(f.path),
      },
    };
  });
  splitArtists(rows.map((r) => r.track));
  rows.sort((a, b) => (a.track.disc ?? 0) - (b.track.disc ?? 0) || natural.compare(a.folder, b.folder)
    || (a.track.number ?? 9999) - (b.track.number ?? 9999) || natural.compare(a.track.title, b.track.title));
  return rows.map((r) => r.track);
}

/** « Artiste - Titre » : quand toutes les pistes ont cette forme, l'artiste passe à part (compilation, ou le même partout). */
function splitArtists(tracks: Track[]): void {
  if (tracks.length < 2) return;
  const cut = tracks.map((t) => t.title.indexOf(' - '));
  if (cut.some((i) => i <= 0)) return;
  const names = tracks.map((t, i) => t.title.slice(0, cut[i]).trim());
  // Deux ou trois pistes aux débuts différents : ce sont peut-être des titres à tiret, on n'y touche pas.
  if (tracks.length < 4 && new Set(names.map((n) => n.toLowerCase())).size > 1) return;
  tracks.forEach((t, i) => { t.artist = names[i]; t.title = t.title.slice(cut[i] + 3).trim() || t.title; });
}

const QUALITY = /^(flac|mp3|aac|alac|wav|ogg|opus|web|cd|cdda|vinyl|vinyle|dsd|sacd|320|256|192|v0|v2|kbps|24bit|16bit|24b|16b|lossless|retail|proper|repack)$/i;

/** L'artiste, l'album et l'année d'après le nom de la release. */
export function parseAlbumName(name: string): AlbumName {
  const raw = name.replace(/\.(mp3|flac|m4a|m4b|aac|ogg|opus|wav|zip|rar)$/i, '').trim();
  const years = [...raw.matchAll(/(?:^|[\s._([-])((?:19|20)\d{2})(?=$|[\s._)\]-])/g)];
  const year = years.length ? Number(years[years.length - 1][1]) : null;
  const tidy = (s: string) => s.replace(/_/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s\-–.]+|[\s\-–.(]+$/g, '').trim();

  if (!raw.includes(' ')) {
    // « Artiste-Titre_de_l_album-WEB-2024-TEAM »
    const parts = raw.split('-').map((p) => tidy(p.replace(/\./g, ' '))).filter(Boolean);
    if (parts.length >= 3) return { artist: parts[0], album: parts[1], year };
    return { artist: null, album: tidy(releaseTitle(raw)) || raw, year };
  }

  // Ce qui est entre crochets, et les parenthèses d'année ou de qualité, ne font pas partie du titre.
  const bare = raw.replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(/\(([^)]*)\)/g, (all, inside: string) => (/\b(19|20)\d{2}\b|flac|mp3|320|\bweb\b|\bcd\b|vinyl|kbps|\d{2}\s?bit|khz/i.test(inside) ? ' ' : all));
  const parts = bare.split(/\s+[-–]\s+/).map(tidy).filter(Boolean)
    .filter((p, i) => i === 0 || !p.split(/[\s.]+/).every((w) => QUALITY.test(w) || /^(19|20)\d{2}$/.test(w)));
  const cutTail = (s: string) => {
    const words = s.split(' ');
    while (words.length > 1 && (QUALITY.test(words[words.length - 1]) || words[words.length - 1] === String(year))) words.pop();
    return tidy(words.join(' '));
  };
  if (parts.length >= 2) return { artist: parts[0], album: cutTail(parts.slice(1).join(' - ')) || parts[1], year };
  return { artist: null, album: cutTail(parts[0] ?? raw) || raw, year };
}

/** Sans accents ni majuscules, pour la recherche. */
export const plainText = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

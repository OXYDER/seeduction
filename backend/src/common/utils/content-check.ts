/**
 * Garde-fou contre les releases trompeuses : ce que le torrent CONTIENT a le dernier mot, pas son nom ni le libellé d'un flux.
 * « Le.Livre.De.La.Jungle.1989.E47 » n'est pas un livre : c'est un fichier vidéo.
 */
export interface ContentFile { path: string; size: number }

const VIDEO_FILE = /\.(mkv|mp4|m4v|avi|mov|wmv|ts|m2ts|mts|mpg|mpeg|vob|webm|flv|divx|ogm)$/i;

/** Part du poids du torrent faite de vidéos (0 à 1). */
export function videoShare(files: ContentFile[]): number {
  let total = 0, video = 0;
  for (const f of files) {
    const size = Number(f?.size) || 0;
    total += size;
    if (VIDEO_FILE.test(String(f?.path ?? ''))) video += size;
  }
  return total > 0 ? video / total : 0;
}

/** Surtout de la vidéo : un livre avec une vidéo en bonus, ou un album avec un clip, ne compte pas. */
export const isMostlyVideo = (files: ContentFile[]) => videoShare(files) >= 0.8;

/**
 * Pourquoi ces fichiers ne vont pas dans ce genre de catégorie, ou null s'ils peuvent y aller.
 * `kind` : le type de contenu de la catégorie (ou de sa catégorie principale). Seuls les livres sont refusés d'office ;
 * pour la musique, une vidéo peut être légitime (concert, clip) : on ne la refuse que si c'est un épisode de série.
 */
export function contentMismatch(kind: string | null | undefined, name: string, files: ContentFile[]): string | null {
  if (!isMostlyVideo(files)) return null;
  if (kind === 'LIVRE') return 'Ce torrent contient des vidéos, pas des livres : choisis une catégorie vidéo (Film, Série TV, Animation…), ou « Formation » pour un cours.';
  if (kind === 'MUSIQUE' && /(?:^|[. _-])(?:S\d{1,2}E\d{1,3}|E\d{2,4}|saison[ ._-]?\d+)(?=[. _-]|$)/i.test(name)) return 'Ce torrent est un épisode de série, pas de la musique : choisis une catégorie vidéo.';
  return null;
}

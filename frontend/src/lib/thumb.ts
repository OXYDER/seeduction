/**
 * Affiches en petit dans les listes : on demande au serveur une miniature (160, 420 ou 840 px de large) au lieu de l'image complète.
 * Seules les images hébergées par le site ont des miniatures ; les autres adresses sont rendues telles quelles.
 */
export function thumb(url: string | null | undefined, width: 160 | 420 | 840): string | undefined {
  if (!url) return undefined;
  if (!url.startsWith('/api/covers/') || url.includes('?') || /\.gif$/i.test(url)) return url;
  return `${url}?w=${width}`;
}

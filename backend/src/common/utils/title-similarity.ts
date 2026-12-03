/**
 * « Parce que tu as aimé… » et « Dans la même veine » : un titre proposé doit ressembler au titre de départ LUI-MÊME (logique pure, testée) :
 * même nature (film ou série), animation avec animation seulement, au moins un genre en commun. Une même saga passe avant tout.
 */
export interface SimInfo { kind: 'film' | 'serie' | null; genres: string[]; sagaId: string | null }

const norm = (g: string) => g.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const isAnimation = (genres: string[]) => genres.some((g) => /\banim(ation|e|es)?\b/.test(norm(g)));

/** Nature d'après le type de contenu de la catégorie (ou celui de la catégorie parente), sinon d'après la fiche. */
export function kindOf(categoryKind: string | null | undefined, metaKind?: unknown): 'film' | 'serie' | null {
  if (categoryKind === 'FILM') return 'film';
  if (categoryKind === 'SERIE') return 'serie';
  return metaKind === 'movie' ? 'film' : metaKind === 'tv' ? 'serie' : null;
}

/** Les genres du candidat partagés avec le titre de départ (dans la graphie du candidat). */
export const sharedGenres = (base: SimInfo, cand: SimInfo) => { const b = new Set(base.genres.map(norm)); return cand.genres.filter((g) => b.has(norm(g))); };

/** Note de ressemblance (plus haut = plus proche), ou null quand le candidat n'a rien à faire là. */
export function similarityTo(base: SimInfo, cand: SimInfo): number | null {
  if (base.sagaId && cand.sagaId === base.sagaId) return 100;
  if (base.kind && cand.kind && base.kind !== cand.kind) return null;
  if (base.genres.length === 0) return 0; // fiche sans genre : on ne peut rien exiger
  if (isAnimation(base.genres) !== isAnimation(cand.genres)) return null;
  const shared = sharedGenres(base, cand);
  if (shared.length === 0) return null;
  return (shared.length / base.genres.length) * 10 + (shared.length / Math.max(1, cand.genres.length)) * 5;
}

/**
 * Torrent « en attente de correction » : le staff le met en suspens et demande au membre de le corriger (pas de seed, erreur dans la description, mauvais NFO,
 * mauvaise fiche...). Le torrent reste « en attente » (invisible du public) ; il quitte la file à examiner jusqu'à ce que le membre le renvoie corrigé.
 */
export const HOLD_REASONS: Record<string, string> = {
  noseed: 'Pas de seed : ton client doit seeder ce torrent pour qu\'on puisse le valider',
  description: 'Erreur dans la description',
  nfo: 'NFO manquant ou ce n\'est pas le bon NFO',
  fiche: 'Mauvaise fiche sélectionnée',
  category: 'Mauvaise catégorie',
  name: 'Nom de la release à corriger',
  language: 'Langue ou qualité incorrecte',
  other: 'Autre (voir le message de l\'équipe)',
};

export const HOLD_NOTE_MAX = 600;
export const RESUBMIT_NOTE_MAX = 400;

export interface HoldRequest { reasons: string[]; note: string; approveOnSeed: boolean }

/** Motifs connus (sans doublon, dans l'ordre de la liste) et message nettoyé ; refuse une demande vide. */
export function normalizeHold(raw: any): HoldRequest {
  const asked = Array.isArray(raw?.reasons) ? raw.reasons.filter((r: unknown): r is string => typeof r === 'string') : [];
  const reasons = Object.keys(HOLD_REASONS).filter((k) => asked.includes(k));
  const note = typeof raw?.note === 'string' ? raw.note.replace(/\s+\n/g, '\n').trim().slice(0, HOLD_NOTE_MAX) : '';
  if (reasons.length === 0 && !note) throw new Error('Choisis au moins un motif ou écris un message au membre');
  const approveOnSeed = raw?.approveOnSeed === true;
  if (approveOnSeed && !(reasons.length === 1 && reasons[0] === 'noseed')) throw new Error('L\'approbation automatique n\'est possible que si « Pas de seed » est le seul problème');
  return { reasons, note, approveOnSeed };
}

/** Ce qu'il faut regarder avant d'approuver sans personne devant : la présentation est complète et la catégorie concorde avec la fiche. */
export interface Presentation {
  description: string | null; coverImage: string | null; hasNfo: boolean;
  /** Type de contenu de la catégorie (ou de sa catégorie parente) : FILM, SERIE... */
  categoryKind: string | null | undefined;
  /** Nature de la fiche rattachée : movie ou tv. */
  metaKind: string | null | undefined;
  season: string | null;
}

/** Ce qui manque ou cloche (vide = tout est en ordre). */
export function presentationGaps(p: Presentation): string[] {
  const gaps: string[] = [];
  const text = (p.description ?? '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  if (text.length < 30) gaps.push('description');
  if (!p.coverImage) gaps.push('pochette');
  if (!p.hasNfo) gaps.push('NFO');
  if (p.categoryKind === 'FILM' && (p.metaKind === 'tv' || !!p.season)) gaps.push('catégorie (une série rangée dans les films)');
  if (p.categoryKind === 'SERIE' && p.metaKind === 'movie') gaps.push('catégorie (un film rangé dans les séries)');
  return gaps;
}

/** Le texte envoyé au membre (notification) : la liste des motifs puis le message de l'équipe. */
export function holdMessage(torrentName: string, hold: HoldRequest, by: string): string {
  if (hold.approveOnSeed) return [
    torrentName,
    'Ton client ne seede pas ce torrent en ce moment. Dès qu\'il seede, le torrent est approuvé automatiquement : rien d\'autre à faire.',
    'Télécharge le fichier depuis sa fiche, ouvre-le dans ton client et choisis le dossier où se trouvent déjà les fichiers.',
    hold.note ? `${by} : « ${hold.note} »` : '',
  ].filter(Boolean).join('\n');
  const lines = hold.reasons.map((r) => `• ${HOLD_REASONS[r]}`);
  return [torrentName, ...lines, hold.note ? `${by} : « ${hold.note} »` : ''].filter(Boolean).join('\n');
}

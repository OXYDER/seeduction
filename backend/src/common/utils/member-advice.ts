/**
 * La banque d'idées des courriels « première semaine » et « bilan mensuel » : ce que le membre fait bien, et ce qu'il peut améliorer.
 * L'ordre des idées est leur importance ; on retient toujours les trois plus importantes de chaque côté. Deux formulations par idée, en alternance d'un envoi à l'autre.
 */

export interface MemberFacts {
  /** « cette semaine » ou « ce mois-ci ». */
  period: string;
  /** Nul tant que le membre n'a rien téléchargé. */
  ratio: number | null;
  upload: number;
  download: number;
  /** Jours avec du partage, sur `days` jours. */
  seedDays: number;
  days: number;
  seedingNow: number;
  /** Téléchargements dont le partage n'est pas encore complété. */
  toComplete: number;
  /** Partages abandonnés à reprendre (hit & run ouverts). */
  hnr: number;
  warnings: number;
  points: number;
  completed: number;
  uploadsApproved: number;
  messages: number;
  watched: number;
  badges: number;
  twoFactor: boolean;
  avatar: boolean;
  /** A accès à Seeduction TV, et l'a déjà utilisée. */
  tvAccess: boolean;
  tvUsed: boolean;
}

export interface Idea {
  kind: 'bien' | 'mieux';
  /** La condition, en clair (montrée dans l'aperçu). */
  when: string;
  if: (f: MemberFacts) => boolean;
  texts: [(f: MemberFacts) => string, (f: MemberFacts) => string];
}

const SEED_HOURS = 72;
const n = (v: number) => Math.round(v).toLocaleString('fr-CA');
const r = (v: number) => v.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const s = (v: number) => (v > 1 ? 's' : '');
const share = (f: MemberFacts) => (f.days ? f.seedDays / f.days : 0);

export const IDEAS: Idea[] = [
  // ------------------------------------------------------------------ les bons coups
  { kind: 'bien', when: 'Ratio de 2 et plus', if: (f) => (f.ratio ?? 0) >= 2, texts: [
    (f) => `Ratio de ${r(f.ratio!)} : tu donnes au moins deux fois plus que tu ne prends. Chapeau !`,
    (f) => `Avec un ratio de ${r(f.ratio!)}, tu fais partie de ceux qui portent la communauté.`] },
  { kind: 'bien', when: 'Ratio entre 1 et 2', if: (f) => (f.ratio ?? 0) >= 1 && f.ratio! < 2, texts: [
    (f) => `Ratio de ${r(f.ratio!)} : tu redonnes autant que tu prends, et plus.`,
    (f) => `Ton ratio de ${r(f.ratio!)} est en santé. Belle constance.`] },
  { kind: 'bien', when: 'A proposé au moins un titre', if: (f) => f.uploadsApproved > 0, texts: [
    (f) => `Tu as proposé ${n(f.uploadsApproved)} titre${s(f.uploadsApproved)} ${f.period} : c’est ce qui fait grandir Seeduction.`,
    (f) => `${n(f.uploadsApproved)} nouveau${f.uploadsApproved > 1 ? 'x' : ''} titre${s(f.uploadsApproved)} grâce à toi. Merci !`] },
  { kind: 'bien', when: 'A partagé au moins 8 jours sur 10', if: (f) => share(f) >= 0.8, texts: [
    (f) => `Tu as partagé ${n(f.seedDays)} jours sur ${n(f.days)} : une régularité en or.`,
    (f) => `Présent au partage ${n(f.seedDays)} jours sur ${n(f.days)}. On peut compter sur toi.`] },
  { kind: 'bien', when: '10 titres ou plus en partage', if: (f) => f.seedingNow >= 10, texts: [
    (f) => `${n(f.seedingNow)} titres en partage en ce moment : beaucoup de membres en profitent.`,
    (f) => `Ta bibliothèque partagée compte ${n(f.seedingNow)} titres. Superbe.`] },
  { kind: 'bien', when: 'De 1 à 9 titres en partage', if: (f) => f.seedingNow > 0 && f.seedingNow < 10, texts: [
    (f) => `${n(f.seedingNow)} titre${s(f.seedingNow)} en partage en ce moment : merci, quelqu’un en profite.`,
    (f) => `Tu gardes ${n(f.seedingNow)} titre${s(f.seedingNow)} en partage : chaque partage compte.`] },
  { kind: 'bien', when: 'A partagé au moins un jour sur deux', if: (f) => share(f) >= 0.5 && share(f) < 0.8, texts: [
    (f) => `Tu as partagé ${n(f.seedDays)} jours sur ${n(f.days)} : un bel effort.`,
    (f) => `Plus d’un jour sur deux au partage (${n(f.seedDays)} sur ${n(f.days)}). Bien joué.`] },
  { kind: 'bien', when: 'Ratio sous 1, mais a partagé plus que téléchargé', if: (f) => f.ratio !== null && f.ratio < 1 && f.upload > f.download, texts: [
    (f) => `Tu as partagé plus que tu n’as téléchargé ${f.period} : ton ratio remonte.`,
    () => 'La tendance est bonne : tu donnes plus que tu ne prends ces temps-ci.'] },
  { kind: 'bien', when: 'Tous les téléchargements sont complétés', if: (f) => f.completed > 0 && f.toComplete === 0 && f.hnr === 0, texts: [
    () => 'Tous tes téléchargements ont été partagés comme il faut. Rien à régler.',
    () => 'Aucun partage en retard : tu termines ce que tu commences.'] },
  { kind: 'bien', when: 'Au moins 3 messages ou commentaires', if: (f) => f.messages >= 3, texts: [
    (f) => `${n(f.messages)} messages et commentaires : tu fais vivre la place.`,
    () => 'Tes commentaires aident les autres à choisir. Continue !'] },
  { kind: 'bien', when: 'Nouveaux badges', if: (f) => f.badges > 0, texts: [
    (f) => `${n(f.badges)} nouveau${f.badges > 1 ? 'x' : ''} badge${s(f.badges)} ${f.period} : bravo !`,
    (f) => `Ta collection s’agrandit de ${n(f.badges)} badge${s(f.badges)}.`] },
  { kind: 'bien', when: 'Double authentification activée', if: (f) => f.twoFactor, texts: [
    () => 'Ton compte est protégé par la double authentification. Excellent réflexe.',
    () => 'Côté sécurité, tu es exemplaire : double authentification activée.'] },
  { kind: 'bien', when: 'Aucun avertissement', if: (f) => f.warnings === 0 && f.hnr === 0, texts: [
    () => 'Aucun avertissement : un dossier impeccable.',
    () => 'Dossier sans tache. C’est apprécié.'] },

  // ------------------------------------------------------------------ à améliorer
  { kind: 'mieux', when: 'Partages abandonnés à reprendre', if: (f) => f.hnr > 0, texts: [
    (f) => `${n(f.hnr)} partage${s(f.hnr)} à reprendre pour effacer un avertissement : ${SEED_HOURS} heures au total suffisent.`,
    (f) => `Reprends ${f.hnr > 1 ? `tes ${n(f.hnr)} partages interrompus` : 'ton partage interrompu'} : l’avertissement disparaît une fois le temps complété.`] },
  { kind: 'mieux', when: 'Partages pas encore complétés', if: (f) => f.toComplete > 0, texts: [
    (f) => `${n(f.toComplete)} téléchargement${s(f.toComplete)} attend${f.toComplete > 1 ? 'ent' : ''} encore ${f.toComplete > 1 ? 'leurs' : 'ses'} ${SEED_HOURS} heures de partage.`,
    (f) => `Laisse ${f.toComplete > 1 ? `tes ${n(f.toComplete)} titres récents` : 'ton dernier titre'} en partage jusqu’à ${SEED_HOURS} heures.`] },
  { kind: 'mieux', when: 'Ratio sous 0,70', if: (f) => f.ratio !== null && f.ratio < 0.7, texts: [
    (f) => `Ton ratio est de ${r(f.ratio!)}. Choisis des titres « freeleech » : ils ne comptent pas, mais ton partage, oui.`,
    (f) => `Pour remonter ton ratio de ${r(f.ratio!)} : laisse tes titres en partage et prends du « freeleech ».`] },
  { kind: 'mieux', when: 'Ratio entre 0,70 et 1', if: (f) => f.ratio !== null && f.ratio >= 0.7 && f.ratio < 1, texts: [
    (f) => `Ratio de ${r(f.ratio!)} : encore un petit effort pour dépasser 1.`,
    (f) => `Tu es tout près : à ${r(f.ratio!)}, quelques jours de partage de plus feront la différence.`] },
  { kind: 'mieux', when: 'A téléchargé, mais rien n’est en partage', if: (f) => f.completed > 0 && f.seedingNow === 0, texts: [
    () => 'Rien n’est en partage en ce moment. Relance tes titres terminés : même quelques heures aident.',
    () => 'Tes titres terminés peuvent encore rendre service : remets-les en partage.'] },
  { kind: 'mieux', when: 'A partagé moins d’un jour sur deux', if: (f) => f.completed > 0 && f.seedingNow > 0 && share(f) < 0.5, texts: [
    (f) => `Tu as partagé ${n(f.seedDays)} jours sur ${n(f.days)} : laisse ton ordinateur ou ta seedbox allumés plus longtemps.`,
    () => 'Un partage plus régulier rapporte plus de points : laisse-le tourner la nuit.'] },
  { kind: 'mieux', when: 'Pas de double authentification', if: (f) => !f.twoFactor, texts: [
    () => 'Active la double authentification : deux minutes pour protéger ton compte.',
    () => 'Mets ton compte à l’abri avec la double authentification (Profil › Sécurité).'] },
  { kind: 'mieux', when: '5 000 points bonus ou plus', if: (f) => f.points >= 5000, texts: [
    (f) => `Tu as ${n(f.points)} points bonus qui dorment : va voir la boutique.`,
    (f) => `${n(f.points)} points à dépenser : la boutique t’attend.`] },
  { kind: 'mieux', when: 'Bon ratio, mais n’a jamais rien proposé', if: (f) => (f.ratio ?? 0) >= 1 && f.uploadsApproved === 0, texts: [
    () => 'Tu partages bien : propose un premier titre à la communauté.',
    () => 'Un titre qui manque sur Seeduction ? Tu peux être la personne qui l’ajoute.'] },
  { kind: 'mieux', when: 'Aucun message ni commentaire', if: (f) => f.completed > 0 && f.messages === 0, texts: [
    () => 'Un petit mot sous un titre que tu as aimé fait toujours plaisir.',
    () => 'Viens dire bonjour sur le forum : on ne mord pas.'] },
  { kind: 'mieux', when: 'Rien téléchargé ni regardé', if: (f) => f.completed === 0 && f.watched === 0, texts: [
    () => 'Jette un œil aux nouveautés : il y a sûrement quelque chose pour toi.',
    () => 'Commence par un titre « freeleech » : sans effet sur ton ratio.'] },
  { kind: 'mieux', when: 'A accès à Seeduction TV sans l’avoir essayée', if: (f) => f.tvAccess && !f.tvUsed, texts: [
    () => 'Essaie Seeduction TV pour regarder directement sur ta télé.',
    () => 'Ton accès comprend Seeduction TV : installe-la sur ta télé ou ton téléphone.'] },
  { kind: 'mieux', when: 'Pas de photo de profil', if: (f) => !f.avatar, texts: [
    () => 'Ajoute une photo à ton profil : on te reconnaîtra.',
    () => 'Un profil avec une photo, c’est plus chaleureux. Choisis la tienne.'] },

  // ------------------------------------------------------------------ pour compléter quand il reste de la place
  { kind: 'mieux', when: 'S’il reste de la place', if: () => true, texts: [
    () => 'Suis tes séries : on te prévient quand un épisode arrive.',
    () => 'Ajoute des titres à ta liste pour les retrouver facilement.'] },
  { kind: 'mieux', when: 'S’il reste de la place', if: () => true, texts: [
    () => 'Tu cherches quelque chose d’introuvable ? Fais une demande à la communauté.',
    () => 'Ton avis compte : propose une idée dans les suggestions.'] },
];

const MAX = 3;

/** `turn` : le numéro de l'envoi (le mois, par exemple), pour alterner les formulations. */
export function advise(f: MemberFacts, turn = 0): { good: string[]; improve: string[] } {
  const pick = (kind: Idea['kind']) => IDEAS.filter((i) => i.kind === kind && i.if(f)).slice(0, MAX).map((i) => i.texts[Math.abs(turn) % 2](f));
  const good = pick('bien');
  return { good: good.length ? good : ['Tu es là, et c’est déjà un bon départ.'], improve: pick('mieux') };
}

/** La phrase d'ouverture du bilan, selon le mois. */
export function monthComment(f: MemberFacts): string {
  if (f.hnr > 0 || (f.ratio !== null && f.ratio < 0.7)) return 'Quelques points à surveiller, rien d’irréparable. Voici où tu en es.';
  if (f.upload > f.download) return 'Beau mois ! Tu as partagé plus que ce que tu as téléchargé.';
  return 'Voici ton mois en bref.';
}

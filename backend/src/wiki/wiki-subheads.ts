/**
 * Intertitres des passages les plus denses de l'aide : « le début d'une phrase » (sans balises) → le titre placé juste avant.
 * Le texte lui-même reste dans les fichiers de guides. wiki-help.spec.ts signale tout début de phrase qui ne s'y trouve plus.
 */
export const SUBHEADS: Record<string, [string, string][]> = {
  'guide-telecharger': [
    ["Pour une série ou un film d'une saga", 'Séries et sagas'],
    ["Sous l'en-tête, une galerie", 'Images et bande-annonce'],
    ["L'onglet Fichiers présente", 'Les fichiers'],
    ['Un torrent avec 0 seeder', 'Aucun seeder ?'],
  ],
  'guide-trouver': [['Le bouton Pages revient', 'Des pages numérotées'], ['La page Catalogue complet', 'Le catalogue complet']],
  'affichages-et-recommandations': [['Sur une fiche torrent, « Dans la même veine »', 'Sur une fiche torrent']],
  'notes-merci-commentaires': [['Une correction qui ne te convient pas', 'Annuler ou désactiver']],
  'guide-envoyer-premier-torrent': [
    ['Ils sont trouvés automatiquement', 'Ce que le site remplit seul'],
    ['Si tu choisis une fiche de jeu', 'Avec une fiche de jeu'],
    ["L'option Upload anonyme", 'Envoi anonyme'],
    ['La case 🎁', 'Freeleech sur ton torrent'],
    ['Un maximum de 10 torrents', 'Limite et envoi'],
  ],
  'guide-nommer-releases': [
    ["Quand le nom n'est pas conforme", 'Des noms proposés'],
    ['Le nom doit toujours finir par une team', 'La team'],
    ['Les propositions existent aussi', 'Après coup et import'],
  ],
  'guide-fiches': [
    ['Il regarde aussi la liste des fichiers', 'Fichiers de sous-titres'],
    ['Elles apparaissent sur la page du torrent', "Où ça s'affiche"],
    ['Coche chaque film', 'Choisir les films'],
    ['Puis « ✨ Générer', 'La description produite'],
    ['Seuls le statut, le freeleech', 'Les limites'],
  ],
  'guide-sdtv-lecture': [
    ['Au premier démarrage (version 1.14.0', 'Test de connexion'],
    ['La version ★ Recommandé', 'Quelle version choisir'],
    ['Tu peux choisir une langue préférée', 'Tes préférences'],
  ],
  'reprise-et-statut-en-train-de-regarder': [["Elle s'appuie aussi sur les palmarès", "D'où ça vient"]],
  'guide-sdtv-catalogue': [['Il faut ton propre abonnement', 'À savoir'], ['Les sites ouverts depuis Seeduction', 'Ta vie privée']],
  'guide-direct': [['Pour un match du Canadien du calendrier', "Avis d'avant-match"]],
  'guide-hit-and-run-reparer': [['Si tu en as un alors que tu seedes bien', 'Le réparer']],
  'guide-points-bonus': [
    ['Écris @ton-pseudo dans le message', 'Relier le don à ton compte'],
    ["Tes avantages s'activent", 'Tes avantages'],
    ["La page montre l'objectif du mois", 'Sur la page Soutenir'],
  ],
  'fair-play-anti-triche': [["Les membres d'une même famille", 'Famille, téléphone et VPN'], ['Et le système apprend', 'Le système apprend']],
  'guide-messenger': [
    ['Sur ordinateur, des bulles', 'Les bulles'],
    ['Les fenêtres de discussion se déplacent', 'Les fenêtres'],
    ['Quelques exceptions', 'Les exceptions'],
  ],
  messenger: [
    ['Passe la souris sur une bulle', 'Bulles et fenêtres'],
    ['Le bouton 📊 crée', 'Sondages, transfert et recherche'],
    ['Les @mentions fonctionnent', 'Mentions'],
    ['Une barre en haut de la conversation', 'Les retrouver'],
    ["Pendant l'appel tu peux", "Pendant l'appel"],
    ['Les appels sont directs', 'Si ça ne se connecte pas'],
    ['Dans un fil', 'Dans un fil'],
    ['Pour écrire : choisis', 'Écrire un message'],
    ['Après quelques secondes sur le site', 'Notifications du navigateur'],
  ],
  'guide-amis-fil': [
    ['À chaque publication tu choisis', 'Publier'],
    ['Le menu Communauté > Fil des membres', 'Le fil des membres'],
    ['Écris @pseudo pour mentionner', 'Mentions et liens'],
    ['Avec ✏️', 'Modifier et signaler'],
  ],
  'guide-forum-nouvelles': [['La limite est de 12 images', 'Limite et activation'], ['Le texte est nettoyé', 'Ce qui est gardé ou retiré']],
  'guide-teams': [['Les membres ont un tableau de bord', 'Tableau de bord']],
  'guide-fetes': [['Tu verras une guirlande', 'Ce que tu vois'], ['Tout se règle dans la fenêtre', 'Régler ou couper']],
  'guide-personnaliser': [
    ['Chaque ambiance propose', 'Couleur et angles'],
    ['Elle propose des actions', "Ce qu'elle fait"],
    ['Le bouton ↕ Organiser', 'Glisser les sections'],
  ],
  'support-chat-et-billets': [['Passe la souris sur une notification', 'Les gérer'], ['Pour limiter le bruit', 'Moins de bruit']],
  'roles-du-staff': [
    ['Équipe : les membres du staff', 'Onglet Équipe'],
    ['Rangs des membres : les cinq rangs', 'Onglet Rangs des membres'],
    ['Rôles et permissions : le tableau', 'Onglet Rôles et permissions'],
    ['Le contenu des messages privés', "Ce qui n'est pas enregistré"],
    ["L'accueil affiche aussi un bandeau", "Depuis l'accueil et les fiches"],
  ],
};

const OPENING = '\\[(?:b|i|u|s|url|color|size)(?:=[^\\]]*)?\\]';
const TAG = /\[\/?(?:b|i|u|s|url|color|size)(?:=[^\]]*)?\]/gi;

/** Place un intertitre avant la phrase qui commence par `start` ; null si elle n'est pas dans le texte. */
export function insertSubhead(content: string, start: string, heading: string): string | null {
  // Le texte sans ses balises, avec la position d'origine de chaque caractère.
  let plain = '';
  const at: number[] = [];
  let from = 0;
  const copy = (to: number) => { for (let i = from; i < to; i++) { plain += content[i]; at.push(i); } };
  for (const m of content.matchAll(TAG)) { copy(m.index!); from = m.index! + m[0].length; }
  copy(content.length);
  const found = plain.indexOf(start);
  if (found < 0) return null;
  let pos = at[found];
  const opened = new RegExp(`(?:${OPENING})+$`, 'i').exec(content.slice(0, pos));
  if (opened) pos -= opened[0].length;
  const head = content.slice(0, pos).replace(/[ \t]+$/, '');
  return `${head}${head.endsWith('\n') ? '' : '\n'}[b]${heading}[/b]\n${content.slice(pos)}`;
}

export const addSubheads = (slug: string, content: string): string =>
  (SUBHEADS[slug] ?? []).reduce((text, [start, heading]) => insertSubhead(text, start, heading) ?? text, content);

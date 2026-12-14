/**
 * Le plan du centre d'aide : dans quel thème et quel groupe se trouve chaque article, sa réponse courte, et comment les articles écrits
 * ailleurs sont réunis (doublons) ou découpés (guides trop longs). Aucune de ces opérations ne réécrit le texte.
 *
 * Ajouter un article : l'écrire dans un des fichiers de contenu, puis le placer dans un groupe de HELP_THEMES avec sa ligne dans
 * HELP_SUMMARIES (wiki-help.spec.ts le vérifie).
 */
import { addSubheads } from './wiki-subheads';
import type { WikiSeedArticle, WikiSeedCategory } from './wiki-seed';

export interface HelpTheme {
  slug: string;
  name: string;
  icon: string;
  /** Une ligne sous la tuile d'accueil. */
  hint: string;
  groups: { name: string; slugs: string[] }[];
}

export const HELP_THEMES: HelpTheme[] = [
  { slug: 'aide-telecharger', name: 'Télécharger', icon: '⬇️', hint: 'Trouver, télécharger, être prévenu', groups: [
    { name: 'Trouver et télécharger', slugs: ['guide-telecharger', 'guide-trouver', 'guide-decouvrir'] },
    { name: 'Ne rien manquer', slugs: ['guide-alertes', 'guide-series-suivies', 'guide-demandes', 'guide-reanimation', 'torrents-morts-et-reseed'] },
    { name: 'Listes et affichage', slugs: ['affichages-et-recommandations', 'guide-favoris-collections', 'notes-merci-commentaires'] },
  ] },
  { slug: 'aide-partager', name: 'Partager', icon: '📤', hint: 'Envoyer des torrents', groups: [
    { name: 'Envoyer', slugs: ['guide-envoyer-premier-torrent', 'guide-envoyer-plusieurs', 'guide-envoi-multiple-depannage'] },
    { name: 'Bien présenter', slugs: ['guide-nommer-releases', 'guide-fiches', 'guide-uploadeur'] },
  ] },
  { slug: 'aide-regarder', name: 'Regarder', icon: '📺', hint: 'Seeduction TV, télé et matchs en direct', groups: [
    { name: 'Commencer', slugs: ['guide-installer-sdtv', 'guide-cinema', 'guide-sdtv-tele'] },
    { name: 'Pendant la lecture', slugs: ['guide-sdtv-lecture', 'reprise-et-statut-en-train-de-regarder', 'guide-appareils'] },
    { name: 'Le catalogue', slugs: ['guide-sdtv-catalogue', 'guide-radio', 'guide-balados', 'guide-musique', 'guide-sdtv-famille', 'guide-sdtv-xxx', 'guide-direct'] },
  ] },
  { slug: 'aide-ratio', name: 'Ratio et points', icon: '📊', hint: 'Seed, hit & run, freeleech, boutique', groups: [
    { name: 'Ratio et seed', slugs: ['guide-ratio-seed', 'hit-and-run', 'guide-hit-and-run-reparer', 'guide-port-connectable', 'guide-vpn'] },
    { name: 'Points et avantages', slugs: ['freeleech', 'guide-points-bonus', 'guide-pot-commun', 'cadeau-de-bienvenue', 'rangs-et-classes'] },
    { name: 'Fair-play', slugs: ['fair-play-anti-triche'] },
  ] },
  { slug: 'aide-jeux', name: 'Jouer', icon: '🎲', hint: 'Paris, jeux, défis et classements', groups: [
    { name: 'Hockey', slugs: ['guide-mise-o-jeu', 'guide-pronostics-lnh'] },
    { name: 'Jeux', slugs: ['guide-machines-a-sous', 'guide-plus-haut-plus-bas', 'guide-roue-de-la-fortune', 'guide-quiz-quotidien', 'guide-blackjack', 'guide-des', 'guide-cartes'] },
    { name: 'Se mesurer', slugs: ['guide-duels', 'guide-tournoi', 'guide-classements', 'guide-defis', 'guide-badges'] },
  ] },
  { slug: 'aide-communaute', name: 'Communauté', icon: '💬', hint: 'Messagerie, forum, teams, invitations', groups: [
    { name: 'Discuter', slugs: ['guide-messenger', 'messenger', 'guide-amis-fil', 'statut-de-presence', 'guide-forum-nouvelles', 'guide-telegram'] },
    { name: 'Participer', slugs: ['guide-teams', 'guide-parrainage', 'guide-soutenir', 'guide-signaler', 'guide-suggestions', 'guide-fondateurs', 'guide-fetes', 'guide-stats'] },
  ] },
  { slug: 'aide-compte', name: 'Mon compte', icon: '👤', hint: 'Inscription, sécurité, réglages, aide', groups: [
    { name: 'Nouveau ici', slugs: ['guide-premiers-pas', 'creer-un-compte'] },
    { name: 'Sécurité', slugs: ['guide-compte-securite', 'guide-passkey', 'guide-compte-actif', 'vie-privee'] },
    { name: 'Réglages et activité', slugs: ['guide-profil', 'guide-mon-activite', 'guide-recap', 'guide-personnaliser', 'guide-notifications-push', 'guide-compte-famille'] },
    { name: 'Aide et règles', slugs: ['guide-support', 'support-chat-et-billets', 'guide-etat-du-site', 'reglement-general', 'roles-du-staff'] },
  ] },
  { slug: 'aide-api', name: 'API et outils', icon: '🔌', hint: 'Prowlarr, Sonarr, RSS, API', groups: [
    { name: 'Comprendre', slugs: ['guide-api-et-cles', 'guide-api-reference', 'guide-api-envoi', 'guide-depannage-api'] },
    { name: 'Brancher un outil', slugs: ['guide-prowlarr', 'guide-sonarr', 'guide-radarr', 'guide-lidarr', 'guide-readarr', 'guide-jackett', 'guide-rss-clients'] },
  ] },
];

/** Catégories d'avant la réorganisation : les articles qui s'y trouvent encore sont déplacés une seule fois vers leur thème. */
export const LEGACY_WIKI_CATEGORIES = ['demarrer', 'ratio-et-economie', 'torrents', 'lecteur-seeduction', 'communaute', 'compte-et-personnalisation', 'reglement', 'guides-outils', 'guides-site', 'guides-partager'];

/** Doublons réunis : l'article de gauche accueille ceux de droite, placés en tête sous « L'essentiel ». Les anciennes adresses mènent à lui. */
const MERGES: Record<string, string[]> = {
  'guide-ratio-seed': ['comprendre-le-ratio'],
  'guide-pot-commun': ['pot-commun'],
  'guide-points-bonus': ['points-bonus-et-boutique'],
  'guide-stats': ['statistiques-et-classements'],
  'guide-favoris-collections': ['favoris-et-collections'],
  'guide-demandes': ['demandes'],
  'guide-support': ['signaler-un-probleme'],
  'guide-api-et-cles': ['cles-api'],
  'guide-teams': ['teams'],
  'guide-forum-nouvelles': ['les-nouvelles', 'forum'],
  'guide-compte-famille': ['compte-famille'],
  'guide-compte-securite': ['connexion-et-securite'],
  'guide-trouver': ['parcourir-et-filtrer'],
  'guide-envoyer-premier-torrent': ['envoyer-un-torrent'],
  'guide-envoyer-plusieurs': ['envoyer-plusieurs-torrents'],
  'guide-personnaliser': ['themes-et-accents'],
};
/** Ancien sommaire : la page d'accueil du wiki le remplace. */
const RETIRED: Record<string, string> = { guides: 'guide-premiers-pas' };

/** Guides découpés : chaque section (reconnue au début de son titre) part dans la page indiquée ; le reste demeure dans la page d'origine. */
export const SPLITS: Record<string, Record<string, string[]>> = {
  'guide-cinema': {
    'guide-sdtv-lecture': ['Quand la lecture bloque', 'Passer les débuts', 'Le lecteur intégré', 'Choisir la qualité', 'Langue d\'une série', 'Un seul téléchargement', 'ISO et Blu-ray', 'Partage et espace', 'Paramètres'],
    'guide-sdtv-tele': ['Sur une télé ou une box', 'Sur l\'accueil de la télé', 'Autorisations demandées', 'Toujours joignable', 'L\'allure de l\'application', 'Hockey'],
    'guide-sdtv-catalogue': ['Où regarder', '⚜️ Québec Only', 'Images des épisodes'],
    'guide-sdtv-famille': ['Profils de la famille', 'Enfants'],
    'guide-sdtv-xxx': ['La section XXX', 'Studios (section XXX)'],
    'guide-appareils': ['Ma télécommande sur le site'],
  },
  'guide-personnaliser': {
    'guide-fetes': ['Décors de saison', 'Compte à rebours'],
    'guide-amis-fil': ['Mon mur et le fil', 'Dernière connexion', 'Statut de présence'],
    'guide-decouvrir': ['Découvrir', '⚜️ Québec Only'],
  },
};

/** Titres plus parlants (l'adresse de l'article ne change pas). */
const TITLES: Record<string, string> = {
  'guide-ratio-seed': 'Le ratio : le comprendre et le garder bon',
  'guide-pot-commun': 'Le pot commun',
  'guide-points-bonus': 'Points bonus et boutique',
  'hit-and-run': 'Hit & run : la règle',
  'guide-hit-and-run-reparer': 'Hit & run : comment le réparer',
  'guide-messenger': 'Messenger : les gestes essentiels',
  'messenger': 'Messenger : toutes les fonctions',
  'guide-support': 'Obtenir de l\'aide ou signaler un problème',
  'support-chat-et-billets': 'Support : le chat et les billets en détail',
  'guide-cinema': 'Seeduction TV : accès et première lecture',
  'guide-personnaliser': 'Personnaliser le site : thèmes, menu et accueil',
  'guide-stats': 'Statistiques et classements',
};

/** La réponse courte de chaque article : affichée dans les listes et les résultats de recherche. */
export const HELP_SUMMARIES: Record<string, string> = {
  'guide-telecharger': 'De la fiche au fichier : lire la fiche, télécharger le .torrent et l\'ouvrir dans ton client.',
  'guide-trouver': 'La barre de recherche, les filtres et la recherche écrite comme tu parles (« Dune 2024 4K »).',
  'guide-decouvrir': 'Les nouveautés, les plus populaires, des recommandations, le freeleech et les torrents à seeder.',
  'guide-alertes': 'Enregistre une recherche : tu es prévenu quand ce que tu attends arrive.',
  'guide-series-suivies': 'Suis une série : tu es prévenu dès que le prochain épisode est là.',
  'guide-demandes': 'Demande un contenu absent ; les membres peuvent ajouter des points bonus en récompense.',
  'guide-reanimation': 'Relance un torrent sans seeder et gagne des points.',
  'torrents-morts-et-reseed': 'Quand un torrent est dit « mort », et la récompense pour le ressusciter.',
  'affichages-et-recommandations': 'Les façons d\'afficher les listes et les offres personnalisées.',
  'guide-favoris-collections': 'Ma liste, les favoris et les collections pour retrouver un torrent plus tard.',
  'notes-merci-commentaires': 'Noter un torrent, dire merci et commenter.',
  'guide-envoyer-premier-torrent': 'Page Envoyer : ton .torrent et le NFO ou MediaInfo (obligatoire), puis la validation.',
  'guide-envoyer-plusieurs': 'Envoie d\'un coup les releases de ton qBittorrent, Transmission ou ruTorrent.',
  'guide-envoi-multiple-depannage': 'Les erreurs les plus fréquentes de l\'envoi multiple et leur remède.',
  'guide-nommer-releases': 'Comment nommer une release et indiquer ses langues et sa qualité.',
  'guide-fiches': 'Affiche, synopsis et distribution : d\'où vient la fiche et comment la choisir.',
  'guide-uploadeur': 'Le rang qui fait approuver tes envois d\'office, et comment il se gagne.',
  'guide-installer-sdtv': 'Comment installer l\'application sur ta télé, ta box ou ton téléphone.',
  'guide-cinema': 'Qui a accès à Seeduction TV, se connecter et lancer son premier titre.',
  'guide-radio': 'Les stations FM, AM et Internet dans Seeduction TV : trouver, écouter, garder en favori.',
  'guide-balados': 'Les balados audio et vidéo dans Seeduction TV : trouver, écouter, reprendre, garder en favori.',
  'guide-musique': 'Écouter les albums des torrents de musique dans Seeduction TV.',
  'guide-sdtv-tele': 'La télécommande, l\'accueil de la télé, les autorisations et le hockey.',
  'guide-sdtv-lecture': 'Choisir la qualité et la langue, passer les génériques, régler une lecture qui bloque.',
  'reprise-et-statut-en-train-de-regarder': 'Reprendre où tu en étais, sur n\'importe lequel de tes appareils.',
  'guide-appareils': 'Depuis le site : vois ce qui joue sur tes appareils et pilote-les à distance.',
  'guide-sdtv-catalogue': 'Où regarder un titre, les productions d\'ici et les images d\'épisodes.',
  'guide-sdtv-famille': 'Un profil par personne, et une section réservée aux enfants.',
  'guide-sdtv-xxx': 'La section pour adultes : accès, NIP et studios.',
  'guide-direct': 'Les diffusions en direct des matchs, sur le site et dans Seeduction TV.',
  'guide-ratio-seed': 'Ratio = ce que tu envoies ÷ ce que tu télécharges. Comment le garder au-dessus du minimum.',
  'hit-and-run': 'Après un téléchargement : seede 72 heures, ou envoie autant que la taille du torrent.',
  'guide-hit-and-run-reparer': 'Reprendre le seed (gratuit) ou effacer avec des points bonus.',
  'guide-port-connectable': 'Ouvrir le port de ton client pour que plus de membres te rejoignent.',
  'guide-vpn': 'Permis. Garde une adresse stable quand tu peux et protège ta passkey.',
  'freeleech': 'Le téléchargement ne compte pas dans ton ratio ; l\'envoi compte toujours.',
  'guide-points-bonus': 'Comment gagner des points en seedant et quoi acheter avec.',
  'guide-pot-commun': 'Une cagnotte commune : une fois pleine, tout le monde en profite.',
  'cadeau-de-bienvenue': 'Ce que chaque nouveau compte reçoit à l\'inscription.',
  'rangs-et-classes': 'Ton rang monte tout seul avec l\'ancienneté, l\'upload et le ratio.',
  'fair-play-anti-triche': 'Ce qui est considéré comme de la triche, et ce qui ne l\'est pas.',
  'guide-mise-o-jeu': 'Parier des points, ou jouer gratuitement, sur les matchs du Canadien.',
  'guide-pronostics-lnh': 'Choisir les vainqueurs des matchs de la LNH, gratuitement.',
  'guide-machines-a-sous': 'Les six machines à sous et leur fonctionnement.',
  'guide-plus-haut-plus-bas': 'Devine si la prochaine carte sera plus haute ou plus basse.',
  'guide-roue-de-la-fortune': 'Un tour gratuit par jour, sans rien miser.',
  'guide-quiz-quotidien': 'Les mêmes questions pour tous, chaque jour, sans mise.',
  'guide-blackjack': 'Bats le croupier en t\'approchant de 21.',
  'guide-des': 'Parie sur le résultat de deux dés.',
  'guide-cartes': 'Ouvre des paquets et complète ton album.',
  'guide-duels': 'Un défi amical entre deux membres, sans mise.',
  'guide-tournoi': 'Le classement gratuit de la semaine, avec des prix offerts par le site.',
  'guide-classements': 'Les meilleurs des jeux gratuits.',
  'guide-defis': 'Des petits objectifs qui rapportent des points.',
  'guide-badges': 'Tout ce qui se gagne en participant.',
  'guide-messenger': 'Ouvrir une discussion, un groupe ou un canal en quelques gestes.',
  'messenger': 'Toutes les fonctions : groupes, canaux, messages vocaux, GIF, appels.',
  'guide-amis-fil': 'Ajouter des amis, publier sur le fil et décider qui peut t\'écrire.',
  'statut-de-presence': 'Choisir ton statut (en ligne, absent...) et un message personnalisé.',
  'guide-forum-nouvelles': 'Le forum pour échanger, les Nouvelles pour les changements du site.',
  'guide-telegram': 'Rejoindre le groupe Telegram et relier ton compte.',
  'guide-teams': 'Rejoindre, suivre ou gérer une team de partage.',
  'guide-soutenir': 'Faire un don, ce qu\'il apporte et le statut de donateur.',
  'guide-signaler': 'Signaler un torrent, un message ou un membre ; bloquer quelqu\'un.',
  'guide-parrainage': 'Inviter un ami et ce que tu gagnes quand il s\'installe.',
  'guide-suggestions': 'Proposer une idée et voter pour celles des autres.',
  'guide-fondateurs': 'Le statut des membres de la bêta et ses avantages.',
  'guide-fetes': 'Décors, compte à rebours et catalogue spécial pendant Noël et les autres fêtes.',
  'guide-stats': 'Lire ta situation et les classements du site.',
  'guide-premiers-pas': 'De l\'inscription à ton premier torrent seedé, en 6 étapes.',
  'creer-un-compte': 'L\'inscription sur invitation et la confirmation du courriel.',
  'guide-compte-securite': 'Mot de passe, double authentification, mot de passe oublié.',
  'guide-passkey': 'Ta passkey est secrète. Si elle a fuité : ouvre un billet, l\'équipe t\'en génère une nouvelle.',
  'guide-compte-actif': 'Connecte-toi au moins une fois aux trois mois ; les courriels que le site envoie.',
  'vie-privee': 'Contenu adulte, statut invisible et ce que les autres voient.',
  'guide-profil': 'Où se trouve chaque réglage de ton compte.',
  'guide-mon-activite': 'Tes seeds, téléchargements, envois et visionnements : la bonne page pour chaque question.',
  'guide-recap': 'Ton bilan du mois.',
  'guide-personnaliser': 'Thèmes, couleurs, menu, affichage des listes et accueil.',
  'guide-notifications-push': 'Installer le site comme une application et être prévenu.',
  'guide-compte-famille': 'Plusieurs profils sur un seul compte, chacun avec son NIP.',
  'guide-support': 'Chercher ici, discuter avec le Support, ouvrir un billet ou signaler un contenu.',
  'support-chat-et-billets': 'Le fonctionnement complet du chat en direct et des billets.',
  'guide-etat-du-site': 'Vérifier si le site fonctionne avant d\'écrire à l\'équipe.',
  'reglement-general': 'Les règles à respecter : un seul compte, pas de triche, respect.',
  'roles-du-staff': 'Qui fait quoi dans l\'équipe.',
  'guide-api-et-cles': 'La clé API, les adresses et les flux RSS expliqués simplement.',
  'guide-api-reference': 'Toutes les adresses de l\'API, leurs paramètres, leurs limites et leurs erreurs.',
  'guide-api-envoi': 'Envoyer un torrent depuis un script.',
  'guide-depannage-api': 'Un test qui échoue ou un flux vide : les causes les plus fréquentes.',
  'guide-prowlarr': 'Ajouter Seeduction une fois et le partager avec Sonarr, Radarr et les autres.',
  'guide-sonarr': 'Télécharger automatiquement les nouveaux épisodes.',
  'guide-radarr': 'Télécharger automatiquement tes films.',
  'guide-lidarr': 'Brancher ta collection de musique.',
  'guide-readarr': 'Brancher ta bibliothèque de livres.',
  'guide-jackett': 'La solution de rechange à Prowlarr.',
  'guide-rss-clients': 'Faire télécharger les nouveautés par ton client, sans outil de plus.',
};

/**
 * Comment les membres le demandent. Quand une recherche contient tous les mots d'une formulation, son article passe devant :
 * c'est ici qu'on corrige une recherche qui tombe à côté.
 */
export const HELP_ASKS: Record<string, string[]> = {
  'guide-telecharger': ['comment télécharger', 'télécharger un film', 'télécharger une série', 'ouvrir le fichier torrent'],
  'guide-premiers-pas': ['quel client torrent', 'quel logiciel', 'je débute'],
  'guide-reanimation': ['torrent ne démarre pas', 'aucun seeder', 'torrent mort', 'bloqué à 0'],
  'guide-demandes': ['demander un film', 'demander une série', 'faire une demande'],
  'guide-sdtv-lecture': ['sous-titres', 'changer la langue', 'langue audio', 'vidéo qui coupe'],
  'guide-profil': ['avatar', 'photo de profil', 'changer mon pseudo'],
  'guide-personnaliser': ['mode clair', 'mode sombre', 'changer les couleurs', 'thème'],
  'guide-uploadeur': ['devenir uploader', 'devenir uploadeur'],
  'guide-signaler': ['signaler', 'bloquer quelqu\'un', 'bloquer un membre'],
  'guide-compte-securite': ['mot de passe', 'supprimer mon compte', 'double authentification', '2fa', 'changer mon courriel'],
  'guide-port-connectable': ['connectable', 'ouvrir un port'],
  'guide-compte-actif': ['compte désactivé', 'inactivité'],
  'guide-installer-sdtv': ['installer sur la télé', 'application android', 'télécharger l application'],
  'guide-soutenir': ['faire un don', 'devenir donateur'],
  'guide-parrainage': ['inviter un ami', 'invitation'],
  'guide-mise-o-jeu': ['parier sur le match', 'pari hockey'],
  'guide-direct': ['regarder le hockey', 'match en direct'],
  'guide-radio': ['écouter la radio', 'radio fm', 'station de radio'],
  'guide-balados': ['écouter un balado', 'podcasts québécois', 'reprendre un épisode de balado'],
  'guide-musique': ['écouter un album', 'écouter de la musique sur la télé', 'lire un torrent de musique'],
  'guide-points-bonus': ['avoir des points', 'gagner des points', 'gagner de l upload', 'à quoi servent les points'],
};

/** Les questions de l'accueil, avec leur réponse visible tout de suite. */
export const HELP_POPULAR: { slug: string; question: string; answer: string }[] = [
  { slug: 'guide-telecharger', question: 'Comment télécharger ?', answer: 'Ouvre la fiche d\'un torrent, télécharge le fichier .torrent et ouvre-le dans ton client (qBittorrent, par exemple). Laisse-le ensuite partager.' },
  { slug: 'guide-ratio-seed', question: 'C\'est quoi le ratio ?', answer: 'Ce que tu envoies divisé par ce que tu télécharges. Un minimum est exigé après les premiers Go : en dessous, seuls les nouveaux téléchargements sont bloqués, le seed continue.' },
  { slug: 'hit-and-run', question: 'Qu\'est-ce qu\'un hit & run ?', answer: 'Un torrent téléchargé puis abandonné trop tôt. Pour être en règle : seede-le 72 heures en tout, ou envoie au moins sa taille en upload.' },
  { slug: 'freeleech', question: 'C\'est quoi le freeleech ?', answer: 'Le téléchargement ne compte pas dans ton ratio, mais ce que tu envoies compte toujours.' },
  { slug: 'guide-installer-sdtv', question: 'Comment installer Seeduction TV sur ma télé ?', answer: 'Installe l\'application Downloader sur la télé et suis le guide : il donne le code à saisir. Le catalogue est réservé aux donateurs, fondateurs et uploaders.' },
  { slug: 'guide-envoyer-premier-torrent', question: 'Comment envoyer un torrent ?', answer: 'Page Envoyer : ton fichier .torrent et le NFO ou MediaInfo, qui est obligatoire. L\'équipe valide ensuite (les Uploadeurs sont approuvés d\'office).' },
  { slug: 'guide-passkey', question: 'Ma passkey a fuité, je fais quoi ?', answer: 'Ouvre un billet au Support tout de suite : un administrateur en génère une nouvelle. Il faudra ensuite retélécharger tes .torrent.' },
  { slug: 'guide-vpn', question: 'Puis-je utiliser un VPN ?', answer: 'Oui, aucune règle ne l\'interdit. Garde-le stable quand c\'est possible et ne donne jamais ta passkey.' },
];

/** Le même découpage que le sommaire du site (lib/wikiSections.ts) : un bloc qui commence par un titre en gras ouvre une section. */
const HEAD = /^\[b\]([^\[\]\n]{2,90}?)\[\/b\]([ \t]*\([^)\n]{0,70}\))?[ \t]*(:[ \t]*|\n|$)/;

export function cutSections(content: string): { intro: string[]; sections: { title: string; blocks: string[] }[] } {
  const intro: string[] = [];
  const sections: { title: string; blocks: string[] }[] = [];
  for (const block of content.split(/\n{2,}/)) {
    const head = HEAD.exec(block.trim());
    if (head) sections.push({ title: head[1], blocks: [block.trim()] });
    else (sections.length ? sections[sections.length - 1].blocks : intro).push(block);
  }
  return { intro, sections };
}

/** Anciennes adresses d'articles → article qui les remplace. */
export const HELP_ALIASES: Record<string, string> = {
  ...RETIRED,
  ...Object.fromEntries(Object.entries(MERGES).flatMap(([keep, gone]) => gone.map((g) => [g, keep]))),
};

const relink = (content: string) => content.replace(/\[url=\/wiki\/([a-z0-9-]+)\]/g, (m, slug: string) => (HELP_ALIASES[slug] ? `[url=/wiki/${HELP_ALIASES[slug]}]` : m));

/**
 * Range les articles des fichiers de contenu (`sources`) selon le plan : doublons réunis, longs guides découpés, puis un article par place
 * dans les thèmes. `fresh` : les articles propres au plan (pages nouvelles, qui peuvent aussi recevoir des sections découpées).
 */
export function organise(sources: WikiSeedCategory[], fresh: WikiSeedArticle[], staff: WikiSeedCategory): WikiSeedCategory[] {
  const bySlug = new Map<string, WikiSeedArticle>();
  for (const a of [...sources.flatMap((c) => c.articles), ...fresh]) bySlug.set(a.slug, { ...a });
  const supersedes = new Map<string, string[]>();
  const replaces = (slug: string, old: string[]) => supersedes.set(slug, [...(supersedes.get(slug) ?? []), ...old]);
  for (const a of bySlug.values()) if (a.supersedes?.length) replaces(a.slug, a.supersedes);

  // 1. Découpage des longs guides (avant les réunions, pour ne pas découper ce qu'on ajoute).
  for (const [from, targets] of Object.entries(SPLITS)) {
    const source = bySlug.get(from);
    if (!source) continue;
    const { intro, sections } = cutSections(source.content);
    const taken = new Set<number>();
    for (const [to, heads] of Object.entries(targets)) {
      const target = bySlug.get(to);
      if (!target) continue;
      const moved = sections.map((s, i) => ({ s, i })).filter(({ s }) => heads.some((h) => s.title.startsWith(h)));
      moved.forEach(({ i }) => taken.add(i));
      // La présentation de la page, puis les sections reprises, puis ses propres sections (« Voir aussi »).
      const own = cutSections(target.content);
      target.content = [...own.intro, ...moved.flatMap(({ s }) => s.blocks), ...own.sections.flatMap((s) => s.blocks)].join('\n\n');
    }
    source.content = [...intro, ...sections.filter((_, i) => !taken.has(i)).flatMap((s) => s.blocks)].join('\n\n');
  }

  // 2. Doublons réunis : le court d'abord, sous « L'essentiel ».
  for (const [keep, gone] of Object.entries(MERGES)) {
    const target = bySlug.get(keep);
    if (!target) continue;
    const added = gone.map((g) => bySlug.get(g)).filter((a): a is WikiSeedArticle => !!a);
    const { intro, sections } = cutSections(target.content);
    const essential = added.map((a, i) => (i === 0 ? `[b]L'essentiel[/b]\n${a.content}` : `[b]${a.title}[/b]\n${a.content}`));
    target.content = [...intro, ...essential, ...sections.flatMap((s) => s.blocks)].join('\n\n');
    target.keywords = [target.keywords, ...added.flatMap((a) => [a.keywords, a.title])].filter(Boolean).join(', ');
    replaces(keep, [...gone, ...added.flatMap((a) => a.supersedes ?? [])]);
    gone.forEach((g) => bySlug.delete(g));
  }
  for (const [old, keep] of Object.entries(RETIRED)) { replaces(keep, [old]); bySlug.delete(old); }

  const popular = new Set(HELP_POPULAR.map((p) => p.slug));
  const themes: WikiSeedCategory[] = HELP_THEMES.map((t) => ({
    name: t.name, slug: t.slug, icon: t.icon,
    articles: t.groups.flatMap((g) => g.slugs).map((slug) => {
      const a = bySlug.get(slug);
      if (!a) throw new Error(`Centre d'aide : article « ${slug} » introuvable (thème ${t.slug})`);
      return { ...a, title: TITLES[slug] ?? a.title, content: relink(addSubheads(slug, a.content)), isFaq: popular.has(slug) || !!a.isFaq, supersedes: supersedes.get(slug) };
    }),
  }));
  return [...themes, { ...staff, articles: staff.articles.map((a) => ({ ...a, content: relink(addSubheads(a.slug, a.content)) })) }];
}

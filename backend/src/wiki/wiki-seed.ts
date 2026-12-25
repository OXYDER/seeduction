/**
 * Contenu de départ du Wiki (voir WikiService.onModuleInit) : peuplé une seule fois si la table est vide, comme les
 * catégories par défaut. Modifiable ensuite par le staff depuis Admin > Wiki, ou en éditant ce fichier (dans ce cas
 * les changements n'apparaissent qu'au prochain démarrage sur une base vide — sur une base existante, passe par
 * l'admin ou par une requête directe).
 *
 * IMPORTANT pour Claude (ou tout futur développeur) : ce fichier doit rester à jour avec le fonctionnement réel du
 * site. Chaque fois qu'une fonctionnalité ou une règle change (nouveau système, seuil ECONOMY modifié, etc.), mets
 * à jour l'article concerné ici (ou via l'admin) dans le même commit — c'est ça, « le wiki qui se tient à jour
 * automatiquement » : pas une magie du site, un réflexe de la personne (ou de l'IA) qui code le changement.
 */

import { GUIDES_TOOLS } from './wiki-guides-tools';
import { GUIDES_SITE } from './wiki-guides-site';
import { GUIDES_SHARE, GUIDES_STAFF } from './wiki-guides-share';
import { GUIDES_HELP } from './wiki-guides-help';
import { organise } from './wiki-help';

export interface WikiSeedArticle {
  title: string;
  slug: string;
  content: string;
  keywords?: string;
  isFaq?: boolean;
  /** Anciens articles du seed remplacés par celui-ci : supprimés au démarrage s'ils n'ont jamais été modifiés par le staff. */
  supersedes?: string[];
}

export interface WikiSeedCategory {
  name: string;
  slug: string;
  icon: string;
  articles: WikiSeedArticle[];
}

/** Les articles tels qu'ils sont écrits ; leur rangement (thèmes, doublons, découpage) est dans wiki-help.ts. */
const SOURCES: WikiSeedCategory[] = [
  {
    name: 'Démarrer',
    slug: 'demarrer',
    icon: '🚀',
    articles: [
      {
        title: 'Créer un compte',
        slug: 'creer-un-compte',
        keywords: 'inscription, invitation, code, register',
        isFaq: true,
        content:
          `Seeduction fonctionne par invitation : il faut un code fourni par un membre qui a déjà un compte (sauf le tout premier compte du tracker, qui devient automatiquement administrateur).\n\n` +
          `• Chaque code d'invitation n'est utilisable qu'une seule fois et peut avoir une date d'expiration.\n` +
          `• [b]Inscriptions ouvertes[/b] : l'administration peut ouvrir les inscriptions à tous (Admin > Invitations). Le code d'invitation devient alors facultatif sur la page d'inscription ; le courriel doit quand même être confirmé quand l'envoi de courriels est configuré, et des limites par adresse IP et par jour protègent le site. Un code saisi garde son effet.\n` +
          `• Le nombre d'invitations que tu peux créer toi-même dépend de ton rang (voir [url=/wiki/rangs-et-classes]Rangs et classes[/url]) : 0 pour un Nouveau ou un Membre, 2 pour un Power User, 5 pour un Élite, 10 pour un Vétéran. Le staff n'a pas de limite.\n` +
          `• [b]Tu es responsable des membres que tu invites[/b] : des abus répétés de leur part peuvent retomber sur ton propre compte.\n\n` +
          `Pour inviter quelqu'un, va dans ton profil et génère un code depuis l'onglet Invitations (si ton rang le permet).

` +
          `[b]Confirmation du courriel[/b] : à l'inscription, un [b]code à 6 chiffres[/b] (et un lien) est envoyé à ton adresse. Entre le code sur la page d'inscription, ou clique sur le lien : ton compte n'est actif qu'après cette confirmation. Le code est valable 24 heures et n'accepte que 5 essais (ensuite il faut en redemander un). Rien reçu ? Regarde dans les courriels indésirables, puis demande un nouveau code depuis l'écran de confirmation (ou en te reconnectant). Un compte jamais confirmé est supprimé automatiquement après 48 heures et ton invitation redevient utilisable.`,
      },
      {
        title: 'Le cadeau de bienvenue',
        slug: 'cadeau-de-bienvenue',
        keywords: 'welcome, gratuit, freeleech de départ, upload gratuit',
        isFaq: true,
        content:
          `Pour démarrer sans stress, chaque nouveau compte reçoit automatiquement à l'inscription :\n\n` +
          `• [b]50 Go d'upload[/b] déjà crédités (ton ratio ne part donc pas de zéro).\n` +
          `• [b]7 jours de freeleech personnel[/b] : pendant cette semaine, tout ce que tu télécharges ne compte pas dans ton ratio (l'upload, lui, compte toujours et t'aide encore plus).\n\n` +
          `Une notification de bienvenue te le rappelle dès la création du compte, et ton profil affiche un bandeau tant que le freeleech personnel est actif. Une fois la semaine passée, tu repasses aux règles normales de ratio — profites-en pour télécharger large et surtout pour bien seeder derrière, ça t'aidera après.`,
      },
      {
        title: 'Connexion, mot de passe oublié et double authentification (2FA)',
        slug: 'connexion-et-securite',
        keywords: '2fa, totp, google authenticator, mot de passe oublié, sécurité du compte',
        content:
          `[b]Mot de passe oublié[/b]\n` +
          `Depuis la page de connexion, clique sur « Mot de passe oublié » et suis le lien reçu par e-mail (valable une durée limitée, usage unique).\n\n` +
          `[b]Double authentification (2FA)[/b]\n` +
          `Active la 2FA depuis Profil > Sécurité pour ajouter une couche de protection avec une application comme Google Authenticator ou Authy (standard TOTP). Une fois activée :\n` +
          `• Chaque connexion demande le code à 6 chiffres en plus du mot de passe.\n` +
          `• Des codes de secours à usage unique sont générés à l'activation : garde-les en lieu sûr, ils permettent de te reconnecter si tu perds ton téléphone.\n\n` +
          `Le staff ne peut pas désactiver ta 2FA à ta place sans passer par la procédure de vérification d'identité habituelle — ne perds pas tes codes de secours.

` +
          `[b]Changer ton mot de passe ou ton courriel[/b]
` +
          `Depuis Profil > Sécurité. Pour ta protection, ces changements demandent plusieurs preuves :
` +
          `• ton mot de passe actuel (et ton code 2FA si elle est activée) ;
` +
          `• puis un [b]code à 6 chiffres[/b] reçu par courriel (ou le lien du même courriel) : le changement n'est appliqué qu'après cette confirmation. Pour un nouveau courriel, le code part vers la [i]nouvelle[/i] adresse, et l'[i]ancienne[/i] reçoit une alerte une fois le changement fait.
` +
          `Si tu reçois une alerte pour un changement que tu n'as pas fait, contacte le staff tout de suite.

` +
          `[b]Supprimer mon compte[/b] : demande-le au staff. Ton compte reste alors, anonymisé : ton pseudo, tes statistiques, tes torrents et tes messages publics restent affichés avec une petite icône 🗑️ (personne ne pourra reprendre ton pseudo), mais ton courriel, ton mot de passe, ta passkey, tes adresses IP, tes amis, tes favoris et tes messages privés sont effacés.`,
      },
    ],
  },
  {
    name: 'Ratio et économie',
    slug: 'ratio-et-economie',
    icon: '📊',
    articles: [
      {
        title: 'Comprendre le ratio',
        slug: 'comprendre-le-ratio',
        keywords: 'upload download ratio minimum, bloqué, ratio insuffisant',
        isFaq: true,
        content:
          `Ton ratio, c'est [b]upload ÷ download[/b]. Plus il est haut, plus tu contribues au partage par rapport à ce que tu prends.\n\n` +
          `• Un ratio minimum est exigé pour continuer à télécharger (visible sur ton profil, il dépend de ton compte).\n` +
          `• [b]Période de grâce[/b] : ce minimum ne s'applique qu'après avoir téléchargé un premier volume de grâce (5 Go par défaut) — le temps de découvrir le site sans être bloqué immédiatement.\n` +
          `• Le blocage empêche seulement de [i]démarrer de nouveaux téléchargements[/i] : le seed continue de fonctionner normalement, et c'est justement en seedant que tu remontes ton ratio.\n\n` +
          `Des freeleech (globaux, personnels ou par jeton) permettent de télécharger sans faire baisser ton ratio — voir [url=/wiki/freeleech]Freeleech, tous les types[/url].`,
      },
      {
        title: 'Fair-play : la triche aux statistiques',
        slug: 'fair-play-anti-triche',
        keywords: 'triche, tricheur, anti-triche, ratio truqué, faux upload, ratiomaster, passkey partagée, compte multiple, seedbox, vpn, fair-play',
        isFaq: true,
        content:
          `Un ratio, c'est de la confiance : chacun partage ce qu'il prend. Tricher (gonfler son upload, cacher ses téléchargements, partager sa passkey, faire des comptes multiples pour s'envoyer des données ou des points) est [b]interdit[/b] et abîme le site pour tout le monde.\n\n` +
          `[b]Le site vérifie-t-il ?[/b]\n` +
          `Oui. Le tracker recoupe en continu ce que les clients déclarent : une vitesse que la connexion ne peut pas tenir, des compteurs qui reculent, un client qui se fait passer pour un autre, de l'upload que personne n'a reçu, une même passkey utilisée depuis trop de réseaux différents, des comptes liés qui s'envoient des données ou des points... Chaque indice compte peu seul, et s'estompe avec le temps ; c'est la [b]concordance de plusieurs indices[/b] qui prévient l'équipe.\n\n` +
          `[b]Il tient compte de tes privilèges[/b]\n` +
          `Un ratio élevé ou peu de téléchargements ne sont [b]pas[/b] un indice quand ils s'expliquent : cadeau de bienvenue (upload offert et freeleech des premiers jours), torrents freeleech, double upload, bonus d'envoi, ou un torrent très demandé que tu seedes en premier (surtout le tien). Un upload que d'autres membres ont réellement reçu n'est jamais suspect, quel que soit son volume. Les membres d'une même famille (parrain / filleul, profils d'un compte famille) qui partagent une connexion ne sont pas traités comme des comptes truqués, et un téléphone ou un VPN qui change de réseau n'a rien d'une passkey partagée. Et le système [b]apprend[/b] : quand l'équipe innocente un dossier, le type d'indice en cause pèse moins la fois suivante.\n\n` +
          `[b]Qui décide ?[/b]\n` +
          `Jamais une machine seule : aucune sanction n'est automatique. Un dossier est ouvert pour l'équipe, qui examine les preuves et peut très bien conclure à un faux positif.\n\n` +
          `[b]Je n'ai rien à me reprocher, qu'est-ce qui peut me faire remarquer ?[/b]\n` +
          `• [b]Une seedbox rapide[/b] ou une très grosse ligne : normal, la vitesse n'est signalée que si elle dépasse ce qu'une connexion peut réellement débiter ; si tu as déclaré ta seedbox au site, elle est encore plus tolérée.\n` +
          `• [b]Ajouter un torrent déjà téléchargé[/b] (copie d'un autre client, « revérifier ») : le client annonce d'un coup tout ce qu'il a déjà, ce n'est pas une triche et ça ne pèse presque rien.\n` +
          `• [b]Une famille ou une colocation[/b] qui partage la même adresse : ça arrive, ça ne pèse presque rien sans autre indice. Dis-le à l'équipe si on t'écrit.\n` +
          `• [b]Un VPN[/b] qui change d'adresse souvent : garde-le stable quand c'est possible, et ne donne jamais ta passkey (visible dans ton profil) à quelqu'un.\n` +
          `• Utilise un client reconnu (qBittorrent, Transmission, Deluge...) sans outil de « ratio ».\n\n` +
          `Si l'équipe te contacte, réponds simplement : un dossier se clôt aussi vite qu'il s'est ouvert quand l'explication est bonne.`,
      },
      {
        title: 'Hit & Run : l\'obligation de seed',
        slug: 'hit-and-run',
        keywords: 'hnr, hit and run, obligation de seed, abandon, icône, pastille, seeds à terminer',
        isFaq: true,
        content:
          `Télécharger un torrent crée une petite obligation : le seeder un minimum de temps après, pour ne pas juste « prendre et partir ».\n\n` +
          `[b]La règle[/b]\n` +
          `Un téléchargement complété (« snatch ») est régularisé dès que [b]l'une[/b] des deux conditions suivantes est remplie :\n` +
          `• Tu l'as seedé au moins [b]72 heures[/b] au total après la fin du téléchargement, OU\n` +
          `• Tu as envoyé au moins l'équivalent de [b]100 % de sa taille[/b] en upload sur ce torrent précis.\n\n` +
          `Un délai de grâce de [b]48 heures[/b] après la fin du téléchargement est toujours accordé avant qu'un manquement soit compté comme un hit & run.\n\n` +
          `[b]Suivre tes seeds en un coup d'œil[/b]\n` +
          `Dès que tu as au moins un téléchargement à terminer, une icône [b]🌱[/b] apparaît en haut de l'écran, à côté de la cloche. Sa pastille indique combien de torrents sont concernés et sa couleur résume la situation : [b]verte[/b] (tout est en seed), [b]orange[/b] (un torrent ne seede pas en ce moment — relance-le), [b]rouge[/b] (un hit & run est déjà compté). Un clic ouvre la liste, du plus urgent au moins urgent : pour chacun, le temps de seed accompli sur les 72 h requises, ton ratio sur ce torrent, et la date limite du délai de grâce. L'icône disparaît toute seule quand tout est régularisé.\n\n` +
          `[b]Deux pages dédiées[/b] (ouvre le menu ☰ dans la case de ton nom, puis « En seed » ou « Hit & run ») :\n` +
          `• [b]📈 Mes torrents[/b] (menu du compte, clic sur ton nom ; filtres, tri, cartes ou liste, export CSV) : tout ce que tu télécharges et partages au même endroit — tes torrents en seed, tes téléchargements en cours avec leur progression, l'historique de tes téléchargements terminés et tes propres envois, avec les volumes envoyés et reçus.\n` +
          `• [b]🌱 Mes seeds[/b] : ce que tu seedes en ce moment, depuis combien de temps (seed cumulé), ton ratio sur chaque torrent, et si l'obligation de partage est [b]terminée ✅[/b], en cours ⏳, à relancer 🟠 ou un hit & run 🔴. Quatre onglets : en seed maintenant, obligation à terminer, obligation terminée, tout.\n` +
          `• [b]⚠️ Hit & run[/b] : seulement les hit & run [b]confirmés[/b] (avertissement déjà reçu). Pour chacun : reprendre le seed (gratuit, la bonne façon) ou [b]l'effacer avec des points bonus[/b].\n\n` +
          `[b]Effacer un hit & run avec des points[/b]\n` +
          `Le temps de partage reste la règle, donc effacer coûte volontairement bien plus cher que de seeder (un torrent seedé rapporte environ 1 point par heure) : [b]250 points de base + 5 points par heure de seed manquante[/b], + 100 points pour chaque hit & run déjà effacé ces 30 derniers jours, maximum 900 points. Le torrent est alors considéré comme régularisé et l'avertissement automatique correspondant est retiré. Le staff peut ajuster ces prix dans Admin > Paramètres.\n\n` +
          `[b]Ce qui se passe si tu accumules des hit & run non régularisés[/b]\n` +
          `Au-delà de [b]5 hit & run non régularisés[/b], tes nouveaux téléchargements sont bloqués (le seed, lui, continue normalement) jusqu'à ce que tu en régularises assez — reprends le seed des torrents concernés (visibles sur ton profil) pour débloquer ton compte.\n\n` +
          `[b]Seeduction TV et ton ratio[/b]\n` +
          `Ce que tu regardes dans l'application [url=/wiki/guide-cinema]Seeduction TV[/url] n'est [b]pas compté[/b] dans ton ratio et ne crée aucun hit & run ; seul ce que l'application partage compte, et il compte en ta faveur.`,
      },
      {
        title: 'Freeleech, tous les types',
        slug: 'freeleech',
        keywords: 'fl, freeleech token, jeton, double upload, 2x',
        isFaq: true,
        content:
          `Un torrent (ou une situation) en freeleech veut dire que le [b]télécharger ne compte pas dans ton ratio[/b] — l'upload, lui, compte toujours normalement.\n\n` +
          `Il y a plusieurs façons d'en profiter, cumulables :\n\n` +
          `• [b]Freeleech sur un torrent précis[/b] : marqué « FREELEECH » par le staff (souvent pour relancer l'intérêt sur un contenu rare) ou par son [b]envoyeur[/b], qui le paie en points bonus (100 points par défaut, affichés sur la case « 🎁 Torrent en freeleech » ; le personnel ne paie pas ; décocher plus tard ne rend pas les points ; il y a un maximum de 10 torrents en freeleech par envoyeur sur 7 jours, affiché à côté de la case).\n` +
          `• [b]Freeleech global[/b] : un événement pour tout le site, pendant une durée donnée, montré par une fine barre en haut du site tant qu'il dure (annoncé dans les Nouvelles et visible dans le [url=/freeleech]calendrier du freeleech[/url] : sur l'accueil, le lien « Voir tout le calendrier » ouvre un vrai calendrier, mois par mois, avec les périodes passées, en cours et à venir).\n` +
          `• [b]Freeleech personnel[/b] : offert à toi seul jusqu'à une date donnée — le cadeau de bienvenue en est un exemple (voir [url=/wiki/cadeau-de-bienvenue]Le cadeau de bienvenue[/url]), le staff peut aussi t'en offrir un en récompense.\n` +
          `• [b]Jeton freeleech[/b] : acheté dans la boutique à points bonus, à dépenser sur UN torrent précis de ton choix — son téléchargement ne comptera pas dans ton ratio pendant 7 jours.\n\n` +
          `[b]Comment le voir[/b] : la pastille verte [b]FREELEECH[/b] des listes et la ligne verte de la fiche d'un torrent signalent tout ce qui ne comptera pas dans ton ratio en ce moment (torrent en freeleech, freeleech global ou personnel ; un jeton est indiqué sur la fiche).\n\n` +
          `[b]Seeduction TV[/b] est aussi ouvert à tous pendant un freeleech global, sauf aux membres dont les téléchargements sont bloqués ([url=/wiki/guide-cinema]détails[/url]). Un [b]bandeau en haut du site[/b] l'annonce le temps de l'ouverture ; il invite aussi, toute l'année, ceux qui ont droit à l'application (donateurs, fondateurs, uploaders) mais ne l'ont jamais connectée (rappel au plus tous les 14 jours, fermable).\n\n` +
          `[b]Double upload (2x)[/b] : un torrent marqué ainsi fait compter ton upload en double — se cumule avec le freeleech (tu peux avoir un torrent gratuit en download ET qui rapporte deux fois plus en upload).\n\n` +
          `[b]Le pot commun[/b] : quand les membres remplissent ensemble le pot avec leurs points bonus, un freeleech global (parfois avec un double upload) démarre pour tout le monde — voir [url=/wiki/pot-commun]Le pot commun[/url].`,
      },
      {
        title: 'Le pot commun',
        slug: 'pot-commun',
        keywords: 'pot du plaisir, cagnotte, don, points bonus, freeleech global, mécène',
        isFaq: true,
        content:
          `Le [b]pot commun[/b] (par défaut « Le Pot du Plaisir ») est une cagnotte à laquelle tous les membres peuvent verser des [url=/wiki/points-bonus-et-boutique]points bonus[/url]. Quand il est plein, [b]tout le monde[/b] profite d'une récompense : un [b]freeleech global[/b] pendant plusieurs heures (les téléchargements ne comptent pas dans le ratio), et selon les réglages un [b]double upload global[/b].\n\n` +
          `[b]Comment participer[/b]\n` +
          `• Va sur la page [url=/pot]Pot commun[/url] (ou clique sur la jauge de l'accueil), choisis un montant et clique sur « Donner ». Les points donnés sont débités tout de suite et ne sont pas remboursables.\n` +
          `• Il y a un don minimum, parfois un maximum par don et une limite par jour : ils sont affichés sur la page.\n` +
          `• Les meilleurs donateurs du pot et les mécènes de tous les temps sont affichés sur la page — et peuvent recevoir un bonus quand le pot se remplit.\n\n` +
          `[b]Les paliers[/b]\n` +
          `• Selon les réglages, la jauge a des repères (🎁) : à 33 %, 66 %... des récompenses intermédiaires se débloquent en cours de route (freeleech, double upload, jetons, pluie de points). Chaque palier ne se déclenche qu'une fois par pot ; la liste est sur la page du pot.\n\n` +
          `[b]Paliers de participation[/b] (si activés)\n` +
          `• Certaines récompenses dépendent du [b]nombre de membres différents[/b] qui ont donné (par exemple 20 donateurs), pas du montant : même un petit don compte. Elles apparaissent dans l'encart « Participation » de la page du pot.\n\n` +
          `[b]Quand le pot est plein[/b]\n` +
          `• Une notification prévient tout le monde. Tant que la récompense dure, une [b]fine barre en haut du site[/b] la montre avec le temps restant ; un clic détaille ce qu'elle comprend (freeleech, double upload, cadeaux, Seeduction TV). Elle remplace l'ancienne annonce « Événement ». Le freeleech démarre tout de suite, ou après un court délai pour laisser le temps de prévenir ; s'il y a déjà un freeleech en cours, celui du pot commence juste après (jamais de superposition).\n` +
          `• Selon les réglages, la récompense peut aussi comprendre un [b]double upload global[/b] (avec sa propre durée), une [b]pluie de points[/b] pour tous les membres actifs, des [b]jetons freeleech[/b] pour les donateurs, et une durée prolongée si le pot se remplit [b]très vite[/b].\n` +
          `• Une partie des points donnés peut être rendue aux donateurs, et les trois meilleurs peuvent recevoir un bonus.\n` +
          `• Un nouveau pot s'ouvre aussitôt, parfois avec un objectif un peu plus grand.\n\n` +
          `Le montant à atteindre et les récompenses sont décidés par l'administration et visibles sur la page du pot.`,
      },
      {
        title: 'Points bonus et la boutique',
        slug: 'points-bonus-et-boutique',
        keywords: 'bonus points, shop, boutique, gagner des points',
        isFaq: true,
        content:
          `Les points bonus sont une monnaie du site, séparée du ratio, qui se dépense dans une petite boutique.\n\n` +
          `[b]Comment en gagner[/b]\n` +
          `• [b]Des points chaque heure[/b] pour chaque torrent activement seedé : environ 1 point pour un torrent de 4 Go, [b]plus[/b] pour un gros torrent et [b]plus[/b] pour un torrent rare (×2 s'il a 3 seeders ou moins, ×1,5 jusqu'à 10, ×1,2 jusqu'à 50), presque rien pour un fichier minuscule. Plafonné à 200 torrents comptés par heure, pour éviter l'abus par des centaines de tout petits torrents.\n` +
          `• [b]1 point[/b] à chaque fois qu'un autre membre te remercie (👍) sur un de tes torrents.\n` +
          `• Une récompense en cas de reseed d'un torrent mort — voir [url=/wiki/torrents-morts-et-reseed]Torrents morts et récompense de reseed[/url].\n` +
          `• Combler une [b]demande[/b] (page Demandes) : la récompense va à l'envoyeur du torrent. Tu peux aussi combler une demande avec un torrent [b]déjà sur le site[/b], même si tu n'en es pas l'envoyeur : bouton « ✅ Combler » > « Un torrent déjà sur le site », cherche et sélectionne le torrent. Ta sélection est alors une [b]proposition[/b] que le demandeur confirme (« C'est bien ça ») ou refuse (« Ce n'est pas ça » : la demande reste ouverte et ce torrent ne peut plus être proposé pour elle) ; sans réponse, elle est confirmée d'office après 3 jours. Une fois confirmée, l'[b]envoyeur reçoit la récompense moins 10 %[/b], et [b]toi, qui l'as trouvé, 10 %[/b] (au moins 1 point ; pas de part quand la récompense est inférieure à 10 points). Le demandeur et l'envoyeur lui-même comblent la demande tout de suite, sans proposition ; l'envoyeur garde alors tous les points. Un membre de l'[b]équipe SDT[/b] qui trouve un torrent dans les listes comble la demande [b]directement, sans confirmation du demandeur[/b] ; il reçoit lui aussi les 10 % du trouveur.\n\n` +
          `[b]Soutenir Seeduction (dons)[/b]\n` +
          `La page [url=/soutenir]Soutenir[/url] explique comment donner : les dons se font sur une plateforme externe (Ko-fi, Liberapay...), sans carte ni paiement sur le site, et sont [b]entièrement facultatifs[/b] : rien n'est bloqué pour ceux qui ne donnent pas. Écris [b]@ton-pseudo[/b] dans le message du don : si ton pseudo est reconnu, le don est inscrit [b]automatiquement[/b] ; sinon l'équipe l'attribue à la main. Tes [b]avantages s'activent aussitôt[/b] (tu reçois une notification) selon le palier atteint : [b]statut donateur ❤️[/b] à côté de ton pseudo partout sur le site (🤍 une fois la période terminée : tu restes ancien donateur), [b]freeleech personnel[/b] (tes téléchargements ne comptent pas dans ton ratio), [b]hit & run désactivé[/b] (aucun de tes torrents n'est compté comme abandonné), des [b]points bonus[/b] et des [b]invitations en plus[/b] de celles de ton rang. Les avantages d'un nouveau don s'ajoutent à ceux déjà en cours. La page montre l'objectif du mois (la somme des dons reçus), les paliers et un mur des donateurs, où tu n'apparais que si tu coches la case. Les administrateurs règlent les liens, l'objectif et les avantages de chaque palier dans Admin > Dons, et y inscrivent les dons reçus.\n\n` +
          `Le cadre [b]« Inclus avec ton don »[/b] de la page Soutenir liste [b]tous les avantages du statut Donateur VIP[/b] : le cœur ❤️ (🤍 ensuite) à côté de ton pseudo, le mur des donateurs, [b]Seeduction TV[/b] (zéro ratio), le freeleech personnel, le hit & run désactivé, les points bonus, les invitations en plus et le salon des donateurs du forum ; la durée et les quantités dépendent du palier, et chaque nouveau don prolonge ce qui est en cours.\n\n` +
          `[b]Ce qu'on peut acheter[/b] (voir la page Boutique)\n` +
          `• De l'upload supplémentaire (5 Go ou 20 Go, le paquet de 20 Go coûtant proportionnellement un peu moins cher).\n` +
          `• Un jeton freeleech, à dépenser sur le torrent de ton choix.\n` +
          `• Un code d'invitation supplémentaire.\n\n` +
          `[b]Transférer des points à un autre membre[/b]\n` +
          `Dans la page Points bonus (section « Transférer des points ») ou directement sur le profil du membre (bouton 🎁 [b]Transférer des points[/b]) : choisis un montant (minimum 10 points, maximum 2 000 points envoyés par 24 h) et un petit mot facultatif. Le membre est prévenu par une notification. Un transfert est définitif, et les derniers envois et réceptions sont listés sous le formulaire.\n\n` +
          `[b]Amis depuis un profil[/b] : le profil d'un membre propose aussi ➕ Ajouter en ami, ✅ Accepter / Refuser sa demande, ou ✓ Retirer de mes amis, sans passer par la page Amis.`,
      },
      {
        title: 'Rangs et classes de membre',
        slug: 'rangs-et-classes',
        keywords: 'memberclass, grade, promotion, veteran, elite, power user',
        content:
          `Ton rang évolue automatiquement selon ton ancienneté, ton upload et ton ratio — pas besoin de le demander, il se recalcule tout seul (nuit, après chaque badge). Du plus haut au plus bas, le premier rang dont [b]toutes[/b] les conditions sont remplies s'applique :\n\n` +
          `• [b]Vétéran[/b] — 26 semaines d'ancienneté, 2 000 Go d'upload, ratio ≥ 2.\n` +
          `• [b]Élite[/b] — 12 semaines, 500 Go d'upload, ratio ≥ 1,5.\n` +
          `• [b]Power User[/b] — 4 semaines, 50 Go d'upload, ratio ≥ 1,05.\n` +
          `• [b]Membre[/b] — 1 semaine, ratio ≥ 0,5.\n` +
          `• [b]Nouveau[/b] — tout le monde au départ.\n\n` +
          `[b]Couleur du pseudo[/b] : partout sur le site, ton pseudo prend la couleur de ton rang — [b]Propriétaire[/b] doré, [b]Administrateur[/b] rouge, [b]Super modérateur[/b] violet, [b]Modérateur[/b] vert, [b]Uploadeur[/b] turquoise, [b]Vétéran[/b] orange, [b]Élite[/b] bleu, [b]Power User[/b] bleu pâle. Les Nouveaux et les Membres gardent la couleur ordinaire. Un rôle de l'équipe ou Uploadeur passe avant la classe automatique.

` +
          `Ton rang détermine notamment ton quota d'invitations (voir [url=/wiki/creer-un-compte]Créer un compte[/url]).`,
      },
    ],
  },
  {
    name: 'Torrents',
    slug: 'torrents',
    icon: '📥',
    articles: [
      {
        title: 'Envoyer un torrent',
        slug: 'envoyer-un-torrent',
        keywords: 'upload, uploader, assistant, wizard, nfo',
        isFaq: true,
        content:
          `La page Envoyer te guide en plusieurs étapes : dépose ton fichier .torrent et ajoute son [b]NFO ou son MediaInfo (obligatoire)[/b], en fichier .nfo ou en texte collé, et le site tente de détecter automatiquement le maximum d'informations à partir du nom de fichier et du NFO (saison/épisode, langue, genre, type de contenu...). Tu n'as à remplir à la main que ce qui n'a pas pu être deviné.\n\n` +
          `[b]Catégorie[/b] : choisis une [i]sous-catégorie[/i] précise — les catégories principales (Films & Vidéos, Jeux Vidéo...) ne sont que des regroupements, pas des destinations valides.\n\n` +
          `[b]Recherche de la fiche[/b] : dès que le fichier et la catégorie sont choisis, le site cherche la fiche (TMDB, Deezer, RAWG...) avec le titre du torrent. Si le nom interne du .torrent n'est qu'un code (par exemple le dossier « GGSPA4 » d'un jeu GameCube), il prend le nom du fichier .torrent, ou à défaut la première ligne du NFO. La recherche repart toute seule quand tu changes le NFO, la catégorie, le nom ou l'année ; si tu as tapé ton propre titre dans la zone de recherche, il n'est jamais remplacé.\n\n` +
          `[b]Événements sportifs[/b] : les torrents d'une catégorie Sport reçoivent leur fiche [b]automatiquement[/b] après leur arrivée sur le site (généralement en quelques minutes, plus longtemps quand il y en a beaucoup à traiter), quand le nom permet de reconnaître l'événement à coup sûr. Pour un match, indique la ligue, les deux équipes et la date (ex. NHL.2025.10.08.MTL.vs.TOR.720p) ; pour un gala ou une course, la ligue, le nom ou le numéro et l'année (ex. UFC.300, WWE.Royal.Rumble.2025, F1.2025.Canadian.GP.Race). Le site n'ajoute jamais le score à la fiche. Sans fiche ou mauvaise fiche : le staff ou la personne qui a envoyé le torrent peut en choisir une (type « Événement sportif »).\n\n` +
          `[b]Détails de la catégorie[/b] : selon la sous-catégorie choisie, la page affiche ses propres filtres : format audio et qualité d'un album, type et genre de musique, format de fichier et langue d'un ebook, console et genre d'un jeu, système d'un logiciel mobile, dynamic range (HDR10, Dolby Vision...), canaux (5.1, 7.1) et qualité audio d'un film. Ils sont [b]trouvés automatiquement[/b] d'après le nom de la release, les fichiers du .torrent (extensions, nombre de pistes), le NFO / MediaInfo (HDR, canaux, bit depth...) et les genres de la fiche choisie. Tu vois ✓ ce qui a été trouvé, avec un bouton « Modifier », et tu complètes d'un clic ce qui manque. Ces valeurs servent ensuite de filtres sur Parcourir.\n\n` +
          `[b]Jeux : choisir la plateforme d'un clic[/b]\n` +
          `Quand tu choisis « Jeux Vidéo », une rangée de boutons propose les plateformes (Windows, macOS, Linux, Switch, Switch 2, PS3, PS4, PS5, Xbox 360, Xbox One, Series X/S, Android, iOS...). Un clic range le jeu dans la bonne sous-catégorie et remplit le filtre de console. La plateforme est reconnue d'après le nom, les fichiers (.nsp, .apk...) et le NFO ; quand une seule est trouvée, elle est choisie toute seule. Si tu choisis une fiche de jeu (RAWG), les plateformes où le jeu existe sont marquées d'un ✓ et proposées en premier ; les autres restent accessibles sous « Autres plateformes ». La liste des résultats de recherche montre aussi toutes les plateformes de chaque jeu pour t'aider à choisir la bonne fiche.\n\n` +
          `[b]Langue des pistes[/b] : elle doit être indiquée sans ambiguïté, avec ces étiquettes (le site les détecte dans le nom de la release et dans le MediaInfo, et tu peux les corriger) :\n` +
          `• [b]Une seule piste audio en français[/b] : VOF (version officielle française), TRUEFRENCH ou VFF (version française francophone), VFI (version française internationale), VFB (belge), VFQ (québécoise). Ex. : Twisters.2024.VFQ.2160p.WEB.HDR.EAC3.5.1.H265-FW\n` +
          `• [b]Plusieurs langues avec une seule piste française[/b] : MULTI + la précision, obligatoire. Ex. : MULTI.VOF, MULTI.TRUEFRENCH, MULTI.VFF, MULTI.VFI, MULTI.VFB, MULTI.VFQ. MULTI n'est valable que s'il y a une piste française.\n` +
          `• [b]Plusieurs pistes françaises (VFF et VFQ)[/b] : MULTI.VF2 est obligatoire. Ex. : Severance.S01.MULTI.VF2.1080p.WEB.EAC3.5.1.H264-FW\n` +
          `• [b]Aucune piste française[/b] : [b]VOSTFR[/b], seulement si le fichier inclut des sous-titres français complets ; sinon [b]VO[/b] (version originale : ni piste française ni sous-titres français, par exemple un film anglais ou japonais). Une piste audio muette : MUET (MUET.VOSTFR avec sous-titres).\n` +
          `Sur Parcourir, le filtre « VFQ » retrouve aussi les MULTI.VFQ et MULTI.VF2 ; « VFF » les MULTI.VFF et MULTI.VF2 ; « MULTI » tous les MULTI.\n\n` +
          `[b]Doublons[/b] : un torrent avec la même empreinte (info_hash) qu'un torrent déjà présent est refusé. Si une version différente (qualité, langue...) existe déjà, le panneau « Versions » te la signale avant l'envoi.\n\n` +
          `[b]Modération[/b] : ton torrent passe en attente jusqu'à validation par le staff (sauf configuration particulière) — tu peux le corriger à tout moment depuis sa fiche (bouton « Modifier mon torrent »).`,
      },
      {
        title: 'Envoyer plusieurs torrents depuis mon client',
        slug: 'envoyer-plusieurs-torrents',
        keywords: 'multi, plusieurs torrents, qbittorrent, seedbox, ftp, import, lot, vert, orange, catégorie Seeduction, remise en seed',
        isFaq: true,
        content:
          `Sur la page [b]Envoyer[/b], le bouton [b]📦 Plusieurs torrents (depuis mon client)[/b] te permet d'envoyer toutes tes releases d'un coup, sans chercher les fichiers .torrent ni choisir un dossier à la main.\n\n` +
          `[b]1. Connecte ton client[/b] : ton client : [b]qBittorrent[/b] (version 4.5 ou plus récente, le plus fiable), ou [b]Transmission[/b] / [b]ruTorrent[/b] (en [b]bêta[/b], pas encore éprouvés sur de vrais clients). Donne l'adresse de son interface web, ton identifiant et ton mot de passe, plus ton [b]accès FTP (obligatoire)[/b] : le site y lit le fichier .nfo de chaque release, ou calcule le MediaInfo sur le début de la vidéo, sans télécharger autre chose. Si possible, crée un compte FTP limité à la lecture. Si le NFO d'une release reste introuvable, tu peux le coller à la main pour cette release.\n\n` +
          `[b]2. Analyse[/b] : le site liste tes releases terminées et propose pour chacune la catégorie, la fiche (TMDB, etc.), la langue et le NFO. Il ne modifie [b]rien[/b] dans ton client à cette étape.\n` +
          `• [b]✓ Reconnus (vert)[/b] : tout est sûr, la ligne est cochée d'office. Décoche ce que tu ne veux pas envoyer. Le site retrouve seul la fiche quand le résultat est clair : TMDB pour les films et séries, ThePornDB pour les scènes et films adultes (même site, même jour, mêmes interprètes ; ou même titre et même année, le studio écrit entre crochets ou devant le titre étant reconnu, même sans l'étiquette XXX), la fiche d'une série déjà présente sur le site, et les choix déjà faits à la main par le staff pour une release qui ressemble. Le site apprend aussi de toi et des autres membres : chaque torrent accepté par la modération donne du poids au choix fait (catégorie et fiche) pour ce genre de release. Dès le premier, le choix t'est [b]suggéré[/b] en un clic (💡 Utiliser) ; après plusieurs acceptations par des membres différents, les releases qui ressemblent sont rangées [b]toutes seules[/b]. Un torrent refusé ne compte pas.\n` +
          `• [b]Pack d'un même studio (adulte)[/b] : dans les résultats ThePornDB, le [b]🏢 Studio[/b] est proposé en premier. Choisis-le plutôt qu'un film précis quand ta release contient plusieurs films ou scènes du même studio.\n` +
          `• [b]⚠ À corriger (orange)[/b] : il manque la catégorie, une fiche sûre ou le NFO. Choisis la bonne fiche dans les suggestions (ou colle l'adresse TMDB, ou « Sans fiche »), la catégorie, la langue, ou colle le NFO : dès que tout est complet, la ligne passe en vert.\n` +
          `• [b]Déjà sur Seeduction[/b] : la même release existe déjà, elle n'est pas envoyée.\n\n` +
          `[b]3. Envoi[/b] : « Envoyer N torrents sur Seeduction » publie les lignes cochées (30 au maximum à la fois, 100 par jour). Le bouton « 🚀 Tous les reconnus » envoie en une fois toutes les lignes vertes, par lots enchaînés automatiquement, dans la limite des 100 du jour : le reste attend, dans ta liste, jusqu'au lendemain. Ils passent par la modération habituelle.\n\n` +
          `[b]4. Remise en seed automatique[/b] : dès l'envoi (sans attendre l'approbation, pour que la modération voie ton seed avant de décider), le site ajoute la version Seeduction dans [b]ton client[/b], dans une catégorie [b]« Seeduction »[/b] (créée à ce moment-là dans ton client, pas sur le tracker), avec exactement le même dossier et sans re-vérification des fichiers. Tu n'as donc aucun dossier à choisir. Tes torrents d'origine ne sont jamais touchés. L'onglet « Envoyés » montre où en est chaque torrent.\n\n` +
          `[b]Transmission et ruTorrent (bêta)[/b] : ces deux clients ne donnent pas le fichier .torrent d'un torrent existant. Le site le lit donc sur ton [b]FTP[/b] (dossier « torrents » de la configuration de Transmission, dossier de session de rTorrent) : ce dossier doit être accessible avec ton compte FTP, sinon la ligne revient dans la liste avec un message qui l'explique. Leurs fichiers sont aussi re-vérifiés à l'ajout dans ton client (plus long sur une grosse bibliothèque), et la « catégorie Seeduction » est une étiquette « Seeduction ».\n\n` +
          `[b]Sécurité et confidentialité[/b]\n` +
          `• Tes mots de passe sont [b]chiffrés[/b] sur le serveur, ne sont jamais réaffichés (ni vus du staff), et le bouton « Supprimer mes accès » efface tout (les torrents déjà publiés restent).\n` +
          `• Ton client doit être joignable depuis Internet (seedbox, adresse publique). Les adresses internes (réseau local, 192.168.x.x, localhost...) sont refusées : le site ne peut pas atteindre un client qui n'est accessible que chez toi.\n` +
          `• Les torrents d'origine peuvent venir d'autres trackers : le site retire leurs adresses et leur clé personnelle avant de publier. Vérifie toutefois les règles de ces trackers avant de repartager leurs contenus.`,
      },
      {
        title: 'Parcourir, filtrer et trier',
        slug: 'parcourir-et-filtrer',
        keywords: 'browse, recherche, filtres, période, page size, acteur, producteur, réalisateur, genre, barre de recherche',
        content:
          `La page Parcourir combine une recherche en langage naturel (tape par exemple « Dune 2024 4K HDR VOSTFR », les critères sont détectés tout seuls) avec des filtres explicites : catégorie et sous-catégorie, qualité, source, langue, codec, audio, taille, nombre de seeders minimum, et [b]période d'ajout[/b] (24 heures / cette semaine / ce mois).\n\n` +
          `[b]Le fil d'Ariane[/b] : en haut de chaque page (sauf l'accueil), une ligne comme « Accueil › Parcourir › Films › Inception » montre où tu es. Chaque niveau est cliquable pour remonter d'un cran, par exemple d'un torrent vers sa catégorie ou d'un sujet du forum vers son forum.\n\n` +
          `[b]Historique de recherche[/b] : un clic dans la barre du haut, avant de taper, affiche tes [b]10 dernières recherches[/b] (propres à cet appareil) : un clic relance la recherche, la ✕ retire une ligne et « Effacer » vide la liste. Le texte écrit dans la barre ne te suit pas d'une section à l'autre : il reste seulement tant que tu regardes les résultats de cette recherche.\n` +
          `[b]La barre de recherche du haut[/b] (disponible partout) propose des résultats au fil de la frappe : des torrents, mais aussi des [b]acteurs[/b], des [b]réalisateurs[/b], des [b]producteurs et studios[/b], des [b]genres[/b], des artistes, des membres et des catégories. Un clic sur une fiche (acteur, genre...) liste tous les torrents liés ; Entrée (« Voir tous les résultats ») cherche le mot dans les noms de torrents ET dans leurs acteurs, producteurs, studios et genres.\n\n` +
          `[b]Étiquettes des résultats[/b] : chaque torrent affiche ses informations en pastilles de couleur (date de sortie, langue, résolution, source, codec, [b]format du fichier[/b] MKV / MP4 / AVI, audio, sous-titres). La [b]team[/b] de la release (ce qui suit le dernier tiret du nom, « …-CHiLL ») est la première pastille, [b]dorée avec un bouclier 🛡️[/b] pour la repérer d'un coup d'œil ; un clic ouvre la page de la team. Le format du fichier est lu dans le MediaInfo / NFO, et à défaut dans l'extension du plus gros fichier vidéo du torrent (les torrents déjà en ligne sont complétés automatiquement).\n` +
          `[b]Une seule carte de filtres[/b] : sous les catégories, la carte « Filtres » regroupe tout, rangé en sections (Période, Qualité vidéo, Audio, Langue et origine, Contenu, puis les filtres propres à la catégorie). Chaque section est une ligne de pastilles avec le nombre de résultats ; la ligne « Critères précis » en bas ajoute l'année, la taille, le nombre de seeders et l'état. Les filtres actifs s'affichent en haut de la carte : un clic sur l'un d'eux le retire, « Tout effacer » les retire tous. Le bouton « Filtres » de la barre du haut replie ou rouvre la carte (le site s'en souvient).\n\n` +
          `[b]Filtres propres à chaque catégorie[/b] : en choisissant par exemple Audio, Ebook ou Jeux Vidéo, de nouvelles lignes de filtres apparaissent (format musique, genre, console, langue ebook...). Seules les valeurs que portent les torrents affichés sont proposées, avec leur nombre ; tu peux en cocher plusieurs dans une même ligne (« FLAC ou MP3 ») et combiner plusieurs lignes. Un clic sur une pastille de la fiche d'un torrent ouvre Parcourir déjà filtré.\n\n` +
          `Chaque bouton de filtre affiche le nombre de résultats qu'il donnerait, pour ne jamais cliquer à l'aveugle. Le nombre de torrents affichés par page se règle en bas de la liste (25/50/100).\n\n` +
          `La page d'accueil propose aussi des rangées « Derniers torrents » et « Les plus populaires », chacune avec ses propres onglets de période — leur lien « Voir tout » ouvre Parcourir déjà filtré pareil.`,
      },
      {
        title: 'Affichages des listes et offres personnalisées',
        slug: 'affichages-et-recommandations',
        keywords: 'vue, liste, détails, grille, affiches, compact, affichage par défaut, recommandations, suggestions, tu pourrais aimer',
        isFaq: true,
        content:
          `[b]Cinq façons d'afficher les torrents[/b]\n` +
          `Partout où le site montre une liste de torrents (Parcourir, À télécharger plus tard, collections, fiches d'acteurs et de studios...), les boutons en haut de la liste changent l'affichage :\n` +
          `• [b]Liste[/b] : tableau complet avec colonnes triables (date, taille, seeders...).\n` +
          `• [b]Détails[/b] : une grande ligne par torrent avec l'affiche, les infos techniques et un extrait du synopsis.\n` +
          `• [b]Grille[/b] : cartes avec l'affiche, le titre, la qualité et les statistiques toujours visibles.\n` +
          `• [b]Affiches[/b] : grandes affiches seules, les détails apparaissent au survol.\n` +
          `• [b]Compact[/b] : une ligne fine par torrent, pour en voir un maximum à l'écran.\n` +
          `• [b]Groupé[/b] : les releases d'un même film, d'une même série, d'un album ou d'un logiciel sont réunies sous un seul titre (affiche, qualités disponibles, totaux) ; un clic le déplie sur chaque version (langue, qualité, source, audio, codec, équipe, taille, complétés, seeders). La fiche d'un torrent montre la même liste dans « Versions ».\n\n` +
          `[b]En haut de l'écran[/b] : en plus de l'upload, du téléchargé et des points, tu vois ton [b]différentiel[/b] (upload moins téléchargé), le nombre de torrents que tu [b]seedes[/b] et tes [b]hit & run[/b] ; l'icône 👫 montre une pastille rouge pour les demandes d'ami et une verte pour les amis en ligne (la même chose à côté de « Amis » dans le menu). Le [b]calendrier freeleech[/b] (accueil et page Points bonus) affiche le freeleech en cours et les prochains, avec un décompte.\n\n` +
          `[b]Ton affichage par défaut[/b]\n` +
          `Dans Profil > Compte > « Affichage des listes de torrents », choisis celui qui s'applique partout par défaut. Tu peux ensuite changer l'affichage d'une page précise avec les boutons en haut de la liste : ce choix est retenu pour cette page, dans ce navigateur. Changer ton réglage par défaut dans ton compte remet toutes les pages sur celui-ci.\n\n` +
          `[b]Info-bulles des torrents : 4 styles au choix[/b]\n` +
          `Quand tu passes la souris sur un titre ou une affiche, une info-bulle montre le détail du torrent. Dans Profil > Compte > « Info-bulles des torrents », choisis son style (un aperçu de chacun est affiché) :\n` +
          `• [b]Affiche[/b] (par défaut) : grande affiche avec le titre dessus, année, note, durée, genres, synopsis et casting.\n` +
          `• [b]Cinéma[/b] : bandeau panoramique avec la petite affiche, synopsis et casting.\n` +
          `• [b]Classique[/b] : petite affiche à gauche et le détail à droite.\n` +
          `• [b]Minimal[/b] : sans image, juste le titre, les infos essentielles et un court résumé.\n` +
          `Une case permet aussi de ne plus afficher d'info-bulles. Ton choix te suit sur tous tes appareils. Sur écran tactile, il n'y a pas d'info-bulle (pas de survol).\n\n` +
          `[b]« Tu pourrais aimer » : les offres de torrents[/b]\n` +
          `Sur l'accueil, sur chaque fiche torrent (« Dans la même veine »), dans tes favoris, tes collections et quand une recherche ne donne rien, le site te propose des torrents que tu n'as pas encore, d'après ton activité :\n` +
          `• ce que tu as téléchargé, regardé dans Seeduction TV, mis de côté, remercié, noté ou rangé dans une collection, et ce que tu seedes en ce moment ;\n` +
          `• les acteurs, studios, artistes et genres que tu suis ;\n` +
          `• regarder un film pèse plus que le télécharger, et une mauvaise note joue contre.\n` +
          `Chaque affiche dit pourquoi elle t'est proposée (« Avec... », « Réalisé par... », « Comme... »). Les contenus que tu as déjà (même dans une autre version) et le contenu adulte masqué ne sont jamais proposés. Sur une fiche torrent, « Dans la même veine » reste dans [b]l'univers de la fiche[/b] : une série te propose des séries, un film des films, et jamais de contenu adulte à partir d'une fiche qui n'en est pas, même si tu en regardes ailleurs. Dans « Dans la même veine » et « Parce que tu as aimé… », chaque proposition doit [b]ressembler au titre de départ[/b] : un film pour un film, de l'animation pour de l'animation, au moins un genre en commun, et les autres films de la même saga en tête ; quand rien ne ressemble, rien n'est affiché. Sans historique, tu vois ce qui est populaire en ce moment.`,
      },
      {
        title: 'Torrents morts et récompense de reseed',
        slug: 'torrents-morts-et-reseed',
        keywords: 'dead, mort, 0 seeder, reseed, récompense, resurrection',
        isFaq: true,
        content:
          `Un torrent approuvé qui reste à [b]0 seeder pendant 48 heures[/b] passe automatiquement au statut « Mort » (un court délai de grâce évite qu'une simple coupure de connexion déclenche ça pour rien).\n\n` +
          `[b]Le remettre en vie rapporte des points bonus[/b] — mais pas n'importe comment :\n` +
          `• La récompense est calculée selon la taille du torrent et le temps qu'il est resté mort (avec un plafond), et n'est [b]jamais versée à quelqu'un qui le seedait déjà juste avant sa mort[/b] — impossible donc de couper son propre seed puis de le relancer pour gagner des points.\n` +
          `• Elle n'est [b]confirmée[/b] que lorsqu'un autre membre finit vraiment de le télécharger (preuve que ça a servi), ou, à défaut, si tu as tenu le seed tout seul pendant 72 heures.\n` +
          `• Si tu abandonnes le seed avant l'une de ces deux conditions, rien n'est payé.\n\n` +
          `[b]La page Réanimation[/b] (menu « Réanimation », pastille rouge = nombre de torrents sans seeder que [b]tu[/b] as déjà téléchargés et que tu peux donc relancer) liste tous les torrents sans seeder : ceux qui sont officiellement morts ☠️ et ceux qui sont encore dans le délai de grâce.\n` +
          `• Chaque ligne montre la taille, le nombre de téléchargements, depuis quand il est sans seeder, combien de membres attendent (leechers) et les [b]points bonus que tu gagnerais[/b] en le relançant.\n` +
          `• Un cadre vert signale ceux que [b]tu[/b] as déjà téléchargés ; le bouton « ⬇ Je le relance » télécharge le .torrent à rouvrir dans ton client, en pointant vers tes fichiers.\n` +
          `• « 🔁 Demander un reseed » prévient (au plus une fois par semaine par torrent) tous les membres qui l'ont déjà téléchargé.\n` +
          `• Tu peux trier (plus téléchargés, morts depuis le plus longtemps, plus gros, meilleure récompense), chercher, filtrer par catégorie ou n'afficher que ceux que tu as téléchargés.\n` +
          `• La page affiche aussi les [b]réanimateurs du mois[/b] et les torrents ressuscités récemment : une façon de remercier ceux qui redonnent vie au catalogue.\n` +
          `\n` +
          `Depuis la fiche d'un torrent à 0 seeder, le même bouton « Demander un reseed » est disponible.\n`,
      },
      {
        title: 'Statistiques et classements',
        slug: 'statistiques-et-classements',
        keywords: 'stats, classement, top, ratio, hit and run, records, tendance, meilleurs, plus bas, assidus, torrents populaires',
        content:
          `La page [b]Statistiques[/b] (menu « Stats ») est découpée en onglets :\n` +
          `• [b]📈 Aperçu[/b] : ta place dans les classements, les chiffres clés de la période (7, 30 ou 90 jours) comparés à la période précédente (▲ en hausse, ▼ en baisse), la croissance du site, les téléchargements par catégorie et les records.\n` +
          `• [b]👥 Membres[/b] : meilleurs et plus bas ratios, plus de points bonus, plus gros uploadeurs et téléchargeurs, plus longs seeders, plus de hit & run, les plus assidus (jours d'activité sur 30 jours), plus de commentaires, de messages au forum et au chat, plus remerciés, plus d'amis, les plus anciens, ainsi que la fréquentation, la répartition des ratios, de l'ancienneté et l'activité par heure et par jour.\n` +
          `• [b]🎞️ Torrents[/b] : santé du réseau, plus populaires (téléchargés, demandés, mieux notés, remerciés, favoris, commentés), moins populaires (moins téléchargés, un seul seeder, les plus difficiles à obtenir), plus petits et plus gros, plus anciens, morts depuis le plus longtemps, et un tableau par catégorie. Le site ne mesure pas les vitesses de transfert : « les plus difficiles à obtenir » compare le nombre de leechers au nombre de seeders.\n` +
          `• [b]💬 Communauté[/b] et [b]⚙️ Économie[/b] : participation, demandes, points en circulation, hit & run, répartitions par résolution, langue, rang et rôle.\n` +
          `Le ratio n'est classé que pour les membres qui ont téléchargé au moins 1 Go. Les classements se mettent à jour toutes les 5 minutes, et les contenus pour adultes n'y apparaissent que si tu as activé leur affichage.\n`,
      },
      {
        title: 'Favoris et collections',
        slug: 'favoris-et-collections',
        keywords: 'watchlist, liste, playlist',
        content:
          `• [b]Favoris[/b] (★) : une liste personnelle rapide, accessible depuis le menu — pour retrouver un torrent repéré sans avoir à le rechercher à nouveau.\n` +
          `• [b]Collections[/b] : des listes thématiques que tu crées et organises toi-même (une saga de films, une sélection...), consultables et partageables via leur propre page.`,
      },
      {
        title: 'Notes, « Merci » et commentaires',
        slug: 'notes-merci-commentaires',
        keywords: 'étoiles, rating, like, thanks, correction automatique, orthographe, éditeur',
        content:
          `Sur chaque fiche torrent :\n` +
          `• [b]Note en étoiles[/b] (1 à 5) : ton avis personnel sur le contenu, moyenné avec celui des autres membres.\n` +
          `• [b]👍 Merci[/b] : remercie l'uploader, qui gagne 1 point bonus (tu ne peux pas te remercier toi-même).\n` +
          `• [b]Commentaires[/b] : pour poser une question ou signaler un souci technique avec le fichier.\n\n` +
          `[b]Correction automatique (toutes les zones d'écriture)[/b]\n` +
          `Dans l'éditeur (commentaires, forum, messages, nouvelles, descriptions...), le français est corrigé pendant que tu écris : majuscule en début de phrase, accents des fautes courantes (tres → très, deja → déjà, ca → ça, l'ete → l'été...), « ... » devient « … », l'apostrophe et les guillemets deviennent typographiques (’ et « »), et l'espace insécable est ajoutée avant ? et !. Les adresses, @pseudo, #mots-clés et le code ne sont jamais touchés. Une correction qui ne te convient pas s'annule avec Ctrl+Z. Le bouton « ✓ Correction auto » de la barre d'outils l'active ou la désactive (ton choix est mémorisé), et le correcteur de ton navigateur souligne en rouge les autres fautes.`,
      },
    ],
  },
  {
    name: 'Seeduction TV',
    slug: 'lecteur-seeduction',
    icon: '📺',
    articles: [
      {
        title: 'Reprendre une lecture et voir "en train de regarder"',
        slug: 'reprise-et-statut-en-train-de-regarder',
        supersedes: ['installer-le-lecteur', 'fonctionnement-du-lecteur'],
        keywords: 'resume, reprendre, watching, statut de visionnage',
        content:
          `Dans [b]Seeduction TV[/b], la lecture reprend automatiquement quelques secondes avant l'endroit où tu t'étais arrêté, sur n'importe lequel de tes appareils.\n\n` +
          `Pendant que tu regardes quelque chose, ton statut de présence affiche automatiquement « 🎬 Regarde [i]titre[/i] » à la place de ton message habituel (visible dans le menu et dans l'infobulle de ton profil), et redevient ton message normal dès que tu fermes la vidéo. [b]Jamais affiché pour du contenu adulte[/b], quel que soit ton réglage — et tu peux désactiver complètement cette fonction depuis Profil > Compte si tu préfères la discrétion.

` +
          `[b]Continuer sur un autre appareil[/b]
` +
          `Pendant un visionnement (film, série ou match en direct), le bouton [b]📲 Transférer[/b] de la barre de commandes liste tes autres appareils où Seeduction TV est ouverte ou en veille (télé du salon, téléphone…). Choisis-en un : il ouvre le même titre [b]exactement à l'endroit où tu en étais[/b], et l'écran que tu quittes se ferme. Pour un match en direct, l'autre appareil ouvre le match du moment. Aucun autre appareil joignable ? Ouvre Seeduction TV dessus une fois, puis réessaie.

` +
          `[b]Mon historique[/b]
` +
          `Le menu du compte > [b]Mon historique[/b] liste ce que tu as regardé dans Seeduction TV (titre, épisode, avancement, date). Avec un compte famille, le titulaire voit aussi ce que regardent ses profils.

` +
          `[b]Tendances du moment[/b]
` +
          `Sur l'accueil de Seeduction TV, la rangée [b]Tendances du moment[/b] montre ce que les membres regardent [b]ces derniers jours[/b] : un titre compte une fois par membre et les visionnements récents pèsent plus que les anciens. Elle s'appuie aussi sur les palmarès du moment des sites de référence (TMDB, et Trakt si configuré), limités à ce que le site a vraiment ; ils suivent l'actualité et les fêtes (films de Noël en décembre, d'Halloween en octobre, etc.) et se met à jour toutes les cinq minutes. La même rangée est sur l'accueil du site (tu peux la déplacer ou la cacher avec « Personnaliser l'accueil »). Rien n'est nominatif et le contenu adulte n'y paraît jamais.`,
      },
    ],
  },
  {
    name: 'Communauté',
    slug: 'communaute',
    icon: '👥',
    articles: [
      {
        title: 'Statut de présence et message personnalisé',
        slug: 'statut-de-presence',
        keywords: 'en ligne, absent, occupé, invisible, status text',
        isFaq: true,
        content:
          `[b]Le menu du compte[/b] : clique sur ta carte (avatar + nom) en haut du menu de gauche. Il affiche ton ratio, ton upload, ton téléchargé et tes points bonus, puis les liens vers tout ce qui est à toi : profil, mes uploads, mes seeds, hit & run, favoris, collections, messages, mes demandes, boutique bonus, amis et wiki. Son dernier bouton, « Changer mon statut », ouvre le choix ci-dessous.\n\n` +
          `[b]Choisir ton statut[/b]\n` +
          `Depuis ce menu, tu peux choisir ton statut :\n\n` +
          `• [b]En ligne[/b], [b]Absent[/b], [b]Occupé[/b], ou [b]Apparaître hors ligne[/b] (les autres te voient alors comme déconnecté, même si tu es bien là).\n` +
          `• Un [b]message personnalisé[/b] libre (100 caractères) s'affiche à côté, visible dans l'infobulle qui apparaît quand on survole ton pseudo n'importe où sur le site.\n\n` +
          `[b]Absent automatique[/b] : si tu es « En ligne » mais que tu n'as rien fait sur le site depuis [b]5 minutes[/b] (ni souris, ni clavier, ni défilement, ni navigation), tu apparais « Absent » aux autres ; dès que tu navigues ou interagis de nouveau, tu redeviens « En ligne ». Avec plusieurs onglets ouverts, tu restes « En ligne » tant que l'un d'eux est actif. « Occupé » et « Apparaître hors ligne » ne changent jamais tout seuls.\n` +
          `Ce statut (sauf « Apparaître hors ligne ») et ton message sont visibles de tous les membres.`,
      },
      {
        title: 'Messenger : discussions, groupes et canaux',
        slug: 'messenger',
        keywords: 'chat, messagerie, appel, appeler, vidéo, caméra, partage d\'écran, vocal, message vocal, micro, gif, autocollant, sticker, dm, message privé, groupe, canal, salon, mention, répondre, réaction, amis, notifications, son, épingler, sourdine, archiver, partager un torrent',
        isFaq: true,
        supersedes: ['amis-et-messagerie', 'chat-public'],
        content:
          `Le Messenger regroupe toutes tes discussions au même endroit : la page [b]Chat[/b] du menu (conversations privées et canaux publics dans deux onglets séparés), et, sur ordinateur, des bulles sur le côté gauche du site, à droite du menu, visibles sur n'importe quelle page (canaux publics puis conversations privées, avec les messages non lus ; désactivables dans Profil > Compte). Passe la souris sur une bulle et clique sur la petite [b]croix[/b] en haut à droite pour la retirer (elle revient dès qu'un nouveau message arrive ; le bouton « ↺ » les réaffiche). Les fenêtres de discussion se [b]déplacent[/b] en glissant leur en-tête, s'[b]agrandissent[/b] (🗖) et un bouton (⤢) ouvre la conversation dans le grand chat. La pastille de couleur sur la photo montre le statut (vert en ligne, jaune absent, rouge occupé, gris hors ligne).\n\n` +
          `[b]Trois types de conversations[/b]\n` +
          `• [b]Privées (1 à 1)[/b] : avec n'importe quel membre. Par défaut tout le monde peut t'écrire ; tu peux restreindre ça à tes amis seulement dans Profil > Compte.\n` +
          `• [b]Groupes[/b] : jusqu'à 50 personnes, avec un nom et une image. Seuls tes amis peuvent être ajoutés. Le créateur est propriétaire ; il peut nommer des administrateurs, qui ajoutent et retirent des membres et épinglent des messages. Tu peux quitter un groupe quand tu veux.\n` +
          `• [b]Canaux publics[/b] : des salons ouverts à toute la communauté (le canal « Général » est l'ancien chat public). Le staff en crée d'autres, avec leurs règles (lecture seule, mode lent...).\n\n` +
          `[b]Ce que tu peux faire dans un message[/b]\n` +
          `• Envoyer du texte, des [b]émojis[/b], des [b]photos[/b] (jpeg, png, webp), des [b]GIF animés[/b] (10 Mo maximum) et des [b]fichiers[/b] (20 Mo maximum) — par le trombone, en collant une image, ou en glissant un fichier sur la conversation.\n` +
          `• Envoyer un [b]message vocal[/b] : quand le champ est vide, le bouton 🎤 démarre l'enregistrement (le navigateur te demande l'accès au micro la première fois). Le bouton ➤ l'envoie, 🗑️ l'annule ; 5 minutes maximum. Celui qui l'écoute peut avancer dans l'enregistrement et l'accélérer (x1,5 / x2).\n` +
          `• Les [b]autocollants[/b] : le bouton 😀 ouvre trois onglets — Émojis (à insérer dans ton texte), Autocollants (de grands émojis qui partent d'un clic) et GIF. L'onglet GIF cherche dans une grande bibliothèque (tape un mot, ou parcours les tendances ; bascule sur « Stickers » pour des autocollants animés), et permet aussi d'envoyer un GIF enregistré sur ton ordinateur.\n` +
          `• [b]Partager un torrent[/b] (bouton 🎬) : sa fiche s'affiche dans la bulle avec l'affiche et les seeders. Coller un lien vers une fiche du site fait pareil.\n` +
          `• [b]Répondre[/b] à un message précis (il est cité), [b]réagir[/b] avec un émoji, [b]modifier[/b] ton message ou [b]annuler son envoi[/b] (il disparaît pour tout le monde).\n` +
          `• [b]Mentionner[/b] quelqu'un avec @pseudo : il est prévenu, et son nom ressort dans le message.\n` +
          `• Voir quand quelqu'un est en train d'écrire (sa [b]photo de profil avec trois points[/b] apparaît dans le fil, comme dans Messenger), et qui a lu ta conversation : le [b]mini avatar[/b] de chaque personne s'affiche sous le dernier message qu'elle a lu (en 1 à 1, sous ton dernier message lu ; en groupe et dans les canaux, sous le dernier message lu, jusqu'à 6 avatars puis « +N »).\n` +
          `• Chercher un mot dans une conversation (🔍) et voir les photos et fichiers partagés (ⓘ).\n\n` +
          `[b]Mise en forme, sondages, recherche et mentions[/b]\n` +
          `La mise en forme se voit [b]en direct[/b] pendant que tu écris : gras, italique, barré, code, spoiler et citation s'affichent tels quels dans la zone de saisie (bouton Aa, ou Ctrl+B, Ctrl+I, Ctrl+Maj+X, Ctrl+E ; tu peux aussi taper **gras**, *italique*, ~~barré~~ ou un mot entre accents graves, ça se transforme tout seul). Le bouton 📊 crée un [b]sondage[/b] (2 à 8 choix, choix multiples et durée possibles ; en canal public, réservé à la modération). Le menu ⋯ d'un message permet de le [b]transférer[/b] dans une autre conversation. La recherche de la liste (3 lettres ou plus) cherche aussi dans [b]tous tes messages[/b] et mène au message trouvé. Les liens collés montrent un [b]aperçu[/b] (titre et description). Réglages de présentation dans le 🔔 de la liste : bulles ou [b]lignes compactes[/b] (par défaut dans les canaux), taille du texte, avatars, aperçu des liens. Les [b]@mentions[/b] fonctionnent dans le chat, le forum, les commentaires, les nouvelles et les suggestions : une liste de membres apparaît en tapant @, le membre est notifié et le @pseudo mène à son profil.\n\n` +
          `[b]Sourdine, signalement et bannissement[/b]\n` +
          `Le menu ⋯ d'un message d'un autre membre propose :\n` +
          `• [b]🔇 Mettre en sourdine[/b] (tout le monde) : pour une durée (1 heure à 30 jours, ou sans limite), tu ne vois plus les messages de ce membre, ni notifications ni messages non lus, dans toutes tes conversations. Il n'en est pas prévenu. Tu les gères et les réactives dans Profil > Compte > « Membres en sourdine ».\n` +
          `• [b]🚩 Signaler[/b] (tout le monde) : le message est envoyé au staff avec ton motif, et gardé tel quel même si son auteur le supprime ensuite (Modération > Signalements, type « Chat »).\n` +
          `• [b]🚫 Bannir du chat[/b] (modération, messages d'un canal public) : on indique la [b]raison[/b], la [b]durée[/b] (10 minutes à 30 jours, ou définitif) et si c'est pour ce canal ou tous les canaux publics. Le membre est notifié, voit la raison et la date de fin à la place de la zone de saisie, et ne peut plus écrire dans les canaux concernés. Un membre du staff ne peut pas être banni. La liste des bannis, avec un bouton pour lever le bannissement, est dans Modération > « Bannis du chat » ; chaque bannissement est écrit au journal d'administration.\n` +
          `Dans le panneau ⓘ d'un canal, les membres en ligne sont regroupés par [b]rang[/b] : propriétaire, administrateurs, super modérateurs, modérateurs, uploaders, puis membres.\n\n` +
          `[b]Messages épinglés[/b]\n` +
          `On peut épingler [b]plusieurs messages[/b] (25 au maximum) dans une conversation, comme sur Discord ou Telegram : menu ⋯ d'un message > « Épingler ». Dans un canal public, seul le staff épingle ; dans un groupe, les administrateurs ; dans une discussion privée, les deux personnes. Une barre en haut de la conversation montre le dernier message épinglé (un clic y amène et passe au suivant), et le bouton ☰ ouvre la liste de tous les messages épinglés avec leur contenu, même anciens. Une ligne « X a épinglé un message » apparaît dans le fil, et une 📌 marque le message. Désépingler se fait par le menu ⋯ ou depuis la liste.\n\n` +
          `[b]Message du jour d'un canal[/b]\n` +
          `Un canal peut avoir un [b]message du jour[/b] (règles, annonce, lien utile) affiché dans un bandeau en haut du canal. Tu peux le replier avec ✕ : il revient automatiquement quand le staff le modifie. Le staff l'écrit, le modifie ou l'efface avec le bouton 📢 de l'en-tête du canal (ou dans Staff > Canaux, champ « Message du jour »).\n\n` +
          `[b]Vider un canal[/b] (administrateurs)\n` +
          `Dans Staff > Canaux, le bouton « 🧹 Vider » (aussi dans le panneau ⓘ du canal) supprime [b]définitivement[/b] les messages d'un canal : [b]tous[/b], ou seulement ceux envoyés [b]depuis une date et une heure[/b] au choix. Une fenêtre indique combien de messages seront supprimés et ne s'active qu'après avoir écrit le nom du canal pour confirmer. Les réactions et les messages épinglés des messages supprimés disparaissent avec eux, et l'action est notée dans le journal du staff.\n\n` +
          `[b]Telegram[/b]\n` +
          `Le canal « Telegram » (s'il existe) est relié au groupe Telegram du site : ce qui s'y écrit part dans le groupe, et les messages des membres qui ont lié leur compte (menu du compte > Telegram) y arrivent. Voir le guide [url=/wiki/guide-telegram]Telegram[/url].\n\n` +
          `[b]Appels audio et vidéo[/b]\n` +
          `Dans une conversation privée, 📞 lance un appel audio et 🎥 un appel vidéo (les boutons sont grisés si l'autre n'est pas en ligne). Chez lui, ça sonne en haut de l'écran : il peut répondre, répondre sans caméra (🎤) ou refuser. Pendant l'appel tu peux couper ton micro, activer ou couper ta caméra (même si l'appel a commencé en audio), partager ton écran (ordinateur seulement) et réduire la fenêtre pour continuer à naviguer — le son continue. L'appel et sa durée (ou « manqué » / « refusé ») restent écrits dans la conversation. Le navigateur te demande l'accès au micro et à la caméra la première fois ; si tu as refusé, réautorise-les depuis le cadenas de la barre d'adresse. Les appels sont directs d'un navigateur à l'autre : si l'appel reste sur « Connexion… », l'un de vous est sans doute sur un réseau très restrictif (4G, entreprise) — essaie un autre réseau ou préviens le staff. Un seul appel à la fois ; les statuts « Occupé » ne reçoivent pas d'appels.\n\n` +
          `[b]S'organiser[/b]\n` +
          `Le menu ⋯ d'une conversation permet de l'[b]épingler[/b] en haut de la liste, de la mettre en [b]sourdine[/b] (1 h, 8 h, 24 h ou jusqu'à réactivation — plus de son ni de notification, mais les messages arrivent quand même) ou de l'[b]archiver[/b]. Les filtres Non lus, Groupes et Canaux retrouvent vite ce qui t'intéresse.\n\n` +
          `[b]Pastilles sur le lien « Chat »[/b]\n` +
          `Le lien « Chat » du menu porte deux pastilles : une pastille rouge pleine pour les [b]messages privés[/b] non lus (conversations à deux et groupes) et une pastille rouge à contour, précédée de #, pour les [b]messages publics[/b] non lus (canaux). Elles disparaissent quand tu lis les conversations, et ne comptent pas celles que tu as mises en sourdine. Les conversations privées qui arrivent s'ouvrent en petite bulle en bas à droite.\n\n` +
          `[b]La page Messages (messagerie avec sujet)[/b]\n` +
          `Pour un message plus posé qu'une discussion instantanée (avec un [b]sujet[/b], une mise en forme et un historique), la page [b]Messages[/b] du menu fonctionne comme une boîte de réception : la liste des conversations à gauche (recherche dans les sujets, les textes et les pseudos ; filtres Toutes / Non lues / Envoyées ; présence en ligne des membres) et le fil à droite. Dans un fil : [b]↩ Citer[/b] un message, [b]📋 Copier[/b], [b]● Non lu[/b] pour remettre la conversation en non lue, [b]💬 Chat[/b] pour continuer en direct, [b]🗑️ Supprimer[/b] (seulement de ta boîte). « Tout marquer comme lu » vide les pastilles d'un clic. Pour écrire : choisis un destinataire (tes amis sont proposés en un clic), un sujet et ton texte ; [b]Ctrl + Entrée[/b] envoie, et un brouillon est conservé si tu changes de page. Les règles du chat s'appliquent aussi ici : on ne peut pas écrire à un membre qui t'a bloqué, ni à un membre qui n'accepte que les messages de ses amis (réglage dans Profil > Compte).\n\n` +
          `[b]Notifications[/b]\n` +
          `Un son et une pastille (dans le menu et dans le titre de l'onglet) signalent chaque nouveau message ; le 🔔 de la liste des discussions règle le son et les notifications du navigateur (quand l'onglet est en arrière-plan). Après quelques secondes sur le site, Seeduction te propose d'[b]activer les notifications du navigateur[/b] (« Activer », « Plus tard » ou « Non merci ») : en acceptant, tu es prévenu des nouveaux messages du chat [b]et[/b] des notifications de la cloche, sans autre réglage. Tu peux les couper séparément dans Profil > Compte > « Notifications du navigateur » (réglage propre à chaque appareil). Si tu es hors ligne, tu reçois une notification sur le site.\n\n` +
          `[b]Amis[/b] : envoie une demande depuis un profil ou la page Amis ; une fois acceptée, tu peux créer des groupes avec cette personne. Tu n'as pas besoin d'être ami pour discuter à deux.`,
      },
      {
        title: 'Teams',
        slug: 'teams',
        keywords: 'team, équipe, postuler, candidature, chef, officier, recrute',
        content:
          `La page [b]Teams[/b] (menu) liste les équipes du site avec leur chef, leurs membres, leur upload cumulé et si elles recrutent.

` +
          `• [b]Postuler[/b] : ouvre la team, lis ce qu'elle attend des candidats, écris un message de présentation et envoie ta candidature. Tu peux avoir [b]3 candidatures en attente[/b] et tu peux la retirer quand tu veux ; tu es prévenu de la réponse.
` +
          `• [b]Une seule team[/b] par compte : pour en rejoindre une autre, quitte d'abord la tienne.
` +
          `• Le [b]chef[/b] (nommé par l'administration) et ses [b]officiers[/b] examinent les candidatures, acceptent ou refusent, et retirent des membres ; le chef peut nommer des officiers, modifier la présentation, le logo et ouvrir ou fermer le recrutement.
` +
          `• Ta team s'affiche sur ton profil.

` +
          `[b]Teams détectées automatiquement[/b] : quand une release est partagée, le système lit la team à la fin de son nom (« …x264-TOXIC ») et l'ajoute à la liste, [b]sans propriétaire[/b] (les mentions génériques comme NOTAG sont ignorées). Si tu fais vraiment partie d'une de ces teams, ouvre sa page et [b]prends-en possession[/b] : envoie une demande avec une [b]preuve[/b] (lien vers une annonce, NFO, capture…). L'administration la vérifie ; le premier membre validé devient le propriétaire de la team et gère ensuite ses candidatures. Le nom de la team sur chaque release est cliquable.

` +
          `[b]Roadmap[/b] : la page Statistiques (et le numéro de version en bas du menu) mène au journal des modifications du site, rempli automatiquement avec la date et l'heure de chaque mise à jour, et à la liste de ce qui est prévu.`,
      },
      {
        title: 'Les nouvelles',
        slug: 'les-nouvelles',
        keywords: 'nouvelles, annonces, actualités, réactions, commentaires, mise à jour, maintenance, événement',
        content:
          `La page Nouvelles est l'endroit où le staff annonce ce qui change sur le site. La [b]dernière nouvelle[/b] est aussi mise en avant en haut de l'accueil.\n\n` +
          `[b]Lire et filtrer[/b]\n` +
          `Chaque nouvelle a un [b]type[/b] : 📯 Nouveauté, 🆕 Mise à jour, 🎉 Événement, 🛠️ Maintenance ou ⚠️ Important. Les boutons en haut de la page filtrent par type, et la recherche trouve un mot dans le titre, le chapeau et le texte. Une pastille rouge sur « Nouvelles » dans le menu compte celles publiées depuis ta dernière visite.\n\n` +
          `[b]Réagir[/b]\n` +
          `Sous chaque nouvelle, choisis une réaction (👍 ❤️ 😂 😮 😢 🎉 🔥). Tu n'as qu'une réaction par nouvelle : en choisir une autre remplace la première, et cliquer de nouveau sur la tienne la retire.\n\n` +
          `[b]Commenter[/b]\n` +
          `Les commentaires s'écrivent sous la nouvelle (3 000 caractères maximum). Tu peux modifier ou supprimer les tiens ; le staff peut supprimer n'importe quel commentaire et fermer les commentaires d'une nouvelle. L'auteur de la nouvelle est prévenu quand quelqu'un la commente.\n\n` +
          `[b]Aussi sur la page[/b]\n` +
          `Le nombre de membres qui l'ont lue, le temps de lecture, un bouton pour copier le lien, la nouvelle précédente et la suivante, et d'autres nouvelles à lire.\n\n` +
          `[b]Pour le staff[/b]\n` +
          `Le bouton « Nouvelle nouvelle » (et ✏️ Modifier) ouvre l'éditeur : titre, chapeau, image principale, type, épinglage et fermeture des commentaires. À la publication, tous les membres reçoivent une notification.\n\n` +
          `[b]Bannière instantanée (staff)[/b] : sous le titre, le bloc « 🎨 Bannière instantanée » crée tout de suite 3 bannières 16:9, gratuitement et sans service externe : le [b]vrai logo de Seeduction[/b], le titre et le chapeau en texte net, les couleurs et les motifs du type de la nouvelle (rouages pour une maintenance, confettis pour un événement, circuits pour une mise à jour...). Clique sur celle que tu veux, puis publie ; « Autres bannières » les recrée si tu changes le titre ou le type.

` +
          `[b]Image par IA, facultative (staff)[/b] : sous le titre, le bloc « ✨ Image automatique (Gemini) » crée 2 propositions de bannière en 16:9. Le [b]logo de Seeduction est envoyé à chaque génération[/b] comme image de référence, avec le titre, le résumé, le type de la nouvelle (chaque type a ses couleurs et ses motifs : rouages pour une maintenance, confettis pour un événement, circuits pour une mise à jour...) et les mots-clés que tu ajoutes. Clique sur l'image choisie, puis publie ; « Régénérer » en propose d'autres. La limite est de 12 images par heure et par membre du staff. L'administrateur du serveur active la fonction en ajoutant GEMINI_API_KEY dans backend/.env.`,
      },
      {
        title: 'Forum',
        slug: 'forum',
        keywords: 'sujets, discussions, sous-forum, résolu, entraide, suivre un sujet, non lus, archives, réservé, rang',
        content:
          `Le forum est organisé en [b]catégories[/b] (Communauté, Médias, Entraide, Partage...), chacune avec ses [b]forums[/b], et certains forums ont des [b]sous-forums[/b]. Ce que le site fait déjà ailleurs n'y est pas : les annonces sont dans [b]Nouvelles[/b], les idées dans [b]Suggestions[/b], les problèmes de compte dans [b]Support[/b], les demandes de torrents dans [b]Demandes[/b].\n\n` +
          `[b]Qui voit quoi[/b]\n` +
          `Certains forums sont réservés : à un [b]rang[/b] (ex. Élite et plus), aux [b]uploaders[/b], aux [b]donateurs[/b], aux membres qui ont activé le [b]contenu 18+[/b], ou à l'équipe. Un forum peut aussi être en [b]lecture seule[/b] (seule l'équipe y publie) ou [b]archivé[/b] (lisible, mais plus rien n'y est publié ; les archives sont rangées en bas de la page du forum). Quand tu ne peux pas écrire quelque part, la raison est écrite en haut du forum.\n\n` +
          `[b]Forums d'entraide ✅[/b]\n` +
          `Dans un forum d'entraide, l'auteur d'un sujet peut marquer la réponse qui règle son problème avec [b]« ✅ C'est la solution »[/b] : le sujet passe en [b]Résolu[/b] et la personne qui a aidé est prévenue. Le filtre « Sans solution » montre les questions qui attendent encore une réponse. Avant de poser une question, cherche dans le [url=/wiki]Wiki[/url].\n\n` +
          `[b]Ne rien rater[/b]\n` +
          `• Une [b]pastille rouge[/b] sur « Forums » dans le menu compte les sujets non lus ; chaque forum affiche aussi son nombre de sujets non lus. Le bouton « ✓ Marquer comme lu » vide un forum d'un coup, et « 🟡 Non lus » liste tout ce qui est nouveau.\n` +
          `• Le bouton [b]🔔 Suivre[/b] d'un sujet te prévient de chaque nouvelle réponse (tu l'es déjà pour tes propres sujets).\n` +
          `• Chaque forum peut afficher ses [b]règles[/b] en haut de sa page : lis-les avant de publier.\n\n` +
          `Les sujets [b]épinglés[/b] et [b]verrouillés[/b] sont signalés clairement ; le staff peut déplacer un sujet mal rangé. Côté équipe : Admin > Forum affiche tout en [b]arbre[/b] (on glisse les forums à la souris), permet de régler qui lit et qui écrit, de déplacer les sujets, de fusionner ou d'archiver un forum, et de créer d'un clic la structure recommandée après en avoir vu l'aperçu.`,
      },
      {
        title: 'Demandes (bounties)',
        slug: 'demandes',
        keywords: 'bounty, requête, demande de torrent',
        content:
          `Tu cherches un contenu qui n'est pas encore sur le site ? Publie une demande — les autres membres peuvent y mettre des points bonus en récompense, et celui qui la remplit (en uploadant le torrent demandé et en liant la demande) les reçoit.`,
      },
      {
        title: 'Signaler un problème',
        slug: 'signaler-un-probleme',
        keywords: 'report, signalement, modération',
        content:
          `Le bouton de signalement (sur un torrent, un profil, un message...) prévient directement le staff avec un lien vers l'élément concerné et le motif choisi — plus rapide et mieux suivi qu'un message privé à un modérateur au hasard.`,
      },
      {
        title: 'Support : chat en direct et billets',
        slug: 'support-chat-et-billets',
        keywords: 'aide, assistance, ticket, billet, support, contacter le staff, parler à un humain, problème, question, assistant, bot, ia, seeduction',
        isFaq: true,
        content:
          `Besoin d'aide ? La section [b]Support[/b] du menu rassemble tout au même endroit : une recherche dans le wiki, le chat en direct et tes billets.\n` +
          `[b]Notifications[/b] : la cloche 🔔 montre tes dernières notifications ; son lien [b]⚙️ Paramètres[/b] ouvre [b]Profil > Compte > Notifications[/b] : un [b]interrupteur général[/b] (tout couper, sauf les sanctions et la sécurité du compte) et une case par type de notification, avec en plus les types de l'équipe pour les modérateurs et les administrateurs ; « Voir toutes les notifications » ouvre la page [url=/notifications]Notifications[/url] : des [b]onglets par catégorie[/b] (messages, forum et suggestions, mes torrents, demandes, amis et équipes, nouvelles, pot commun, support, compte), chacun avec son compteur de non lues, un [b]tri[/b] (récentes, anciennes, non lues d'abord), le filtre « non lues seulement » et « Voir plus ». Passe la souris sur une notification pour la marquer [b]lue ou non lue[/b] (●/○) ou la [b]supprimer[/b] (✕) ; « Tout marquer comme lu » et « Supprimer les lues » agissent sur l'onglet affiché. En ouvrant une page (un sujet du forum, une fiche de torrent, tes demandes...), les notifications qui y mènent sont [b]lues automatiquement[/b]. Pour limiter le bruit, les événements répétés sont [b]regroupés[/b] tant que tu ne les as pas lus (« 5 nouvelles réponses à ton sujet », « 3 membres t'ont remercié », « 2 contributions à ta demande ») ; les notifications lues disparaissent après 30 jours (120 jours au plus, 500 par membre). Le bouton ⚙️ Préférences te laisse [b]couper une catégorie[/b] entière (sauf les sanctions et la sécurité du compte). Nouvelles notifications : remerciements reçus, points ajoutés à ta demande, torrent sans seeder, et la proposition de torrent pour une demande.\n` +
          `[b]Mises à jour du site[/b] : pendant une mise à jour, un bandeau en bas de l'écran le dit (« petite mise à jour en cours, le site peut être instable pendant 5 à 10 minutes »). Si le serveur redémarre, un bandeau rouge l'indique et la page se reconnecte toute seule. Quand une nouvelle version est en ligne, un bandeau bleu te propose de [b]recharger la page[/b]. Les administrateurs peuvent aussi afficher un message de maintenance à la main (Admin > Paramètres).\n` +
          `\n` +
          `[b]1. Cherche dans le wiki[/b]\n` +
          `Décris ton problème en quelques mots : les articles du wiki les plus proches s'affichent aussitôt. Beaucoup de réponses y sont déjà (ratio, hit & run, upload, lecteur, compte...).\n` +
          `\n` +
          `[b]2. Discute en direct dans le canal « Support »[/b]\n` +
          `Dans le chat, le canal #Support est tenu par [b]Seeduction[/b], l'assistant du site, et par l'équipe SDT. Écris ta question : Seeduction répond tout de suite, automatiquement, en s'appuyant sur le wiki, et te montre les articles utilisés. Il continue de répondre à tes questions tant que tu n'as pas demandé l'aide d'une personne.\n` +
          `Sous chaque réponse, deux boutons : « ✅ Ça règle mon problème » ou « 🙋 Demander l'aide de l'équipe ». Tu peux aussi l'écrire (« je veux parler à quelqu'un de l'équipe »). L'équipe SDT est alors prévenue, Seeduction se retire et un membre de l'équipe te répond dans le canal dès qu'il est disponible. Si l'assistant ne trouve pas la réponse, il te propose lui-même ce bouton. Attention : ce canal est [b]public[/b], n'y écris jamais de mot de passe, de passkey ni d'information privée.\n` +
          `\n` +
          `[b]3. Ouvre un billet pour un suivi privé[/b]\n` +
          `Si tu ne veux pas attendre devant le chat, ou pour un sujet privé, ouvre un [b]billet de support[/b] (le bouton « 🎫 Ouvrir un billet » apparaît dans le chat, ou depuis la page Support). Un billet est une conversation [b]privée[/b] avec l'équipe :\n` +
          `• choisis une catégorie, donne un titre et décris le problème (captures d'écran et fichiers acceptés, 4 au maximum) ;\n` +
          `• ton échange avec l'assistant est joint automatiquement, tu n'as rien à répéter ;\n` +
          `• pendant que tu écris, le wiki te suggère des articles qui répondent peut-être déjà ;\n` +
          `• tu es prévenu (cloche, pastille du menu et, si le courriel du site est configuré, par courriel) dès que l'équipe répond, et tu réponds directement dans le billet.\n` +
          `\n` +
          `[b]Les états d'un billet[/b]\n` +
          `• [b]Ouvert[/b] : en attente de l'équipe. • [b]Répondu[/b] : à toi de répondre. • [b]Résolu[/b] : réglé — réponds-y si le problème revient, il se rouvre. • [b]Fermé[/b] : terminé, ouvre un nouveau billet si besoin. Un billet « répondu » sans nouvelle de ta part est marqué résolu au bout de quelques jours, puis fermé.\n` +
          `Une fois le billet résolu, tu peux noter le support (1 à 5 étoiles).\n` +
          `\n` +
          `[b]Bon à savoir[/b]\n` +
          `Le nombre de billets ouverts en même temps est limité. Pour signaler un torrent ou un message précis, utilise plutôt le bouton de signalement (voir « Signaler un problème »).\n` +
          `\n` +
          `[b]Pour le staff[/b]\n` +
          `[b]Modération > 🎫 Billets de support[/b] : la file des billets (filtres par statut, responsable, catégorie, priorité), le traitement d'un billet (statut, priorité, catégorie, assignation, notes internes invisibles du membre), l'insertion d'une [b]réponse type[/b] ou d'un article du wiki dans une réponse et le bouton « ✨ Brouillon IA » qui prépare une réponse d'après le billet et le wiki. [b]Modération > 📊 Statistiques du support[/b] : délais de réponse, satisfaction, billets par catégorie et activité de l'assistant. Le chiffre sur « Modération » dans le menu compte aussi les billets en attente.\n` +
          `Quand un membre demande l'aide de l'équipe dans le canal Support, tout le staff reçoit une notification qui mène au canal : réponds-lui directement (en répondant à son message), l'assistant reste en retrait. Le menu ⋯ d'un message de membre permet aussi d'« Ouvrir un billet pour ce membre ». L'assistant ignore normalement les messages du staff : pour l'essayer avec ton compte, écris « /ia ta question ».\n` +
          `Les administrateurs règlent dans Staff > Support les réponses types, les catégories, les délais de clôture automatique et l'assistant (activation, nom, fournisseur d'IA Claude ou Gemini, nombre de réponses avant de proposer l'aide de l'équipe, durée de silence après une demande, consignes supplémentaires) et peuvent le tester avant de le laisser répondre aux membres. Les clés d'IA se placent dans backend/.env (ANTHROPIC_API_KEY ou GEMINI_API_KEY).\n`,
      },
    ],
  },
  {
    name: 'Compte et personnalisation',
    slug: 'compte-et-personnalisation',
    icon: '⚙️',
    articles: [
      {
        title: 'Thèmes et couleurs d\'accent',
        slug: 'themes-et-accents',
        keywords: 'prestige, couleur, violet, néon, glacier, apparence, ambiance, cinéma, terminal, papier, couleur libre, contraste, lisibilité',
        content:
          `Le sélecteur 🎨 (en haut à droite) règle trois choses.\n\n` +
          `[b]Ambiance[/b] : [b]Prestige[/b] (verre et lueurs, la mise en page d'origine), [b]Cinéma[/b] (noir chaud, titres à empattements, grain de pellicule léger), [b]Terminal[/b] (police à chasse fixe, vert sur noir, angles droits) ou [b]Papier[/b] (clair et chaud, titres façon journal). Chaque ambiance propose sa couleur d'accent ; tu peux ensuite en choisir une autre. Sous « [b]Angles[/b] », trois réglages indépendants arrondissent (ou non) les [b]cadres et sections[/b], les [b]boutons, champs et onglets[/b] et les [b]pastilles[/b] : droits par défaut, puis légers, moyens, arrondis, très arrondis ou en pilule. Cinéma et Terminal sont toujours sombres, Papier toujours clair : les boutons Sombre / Clair / Auto ne s'appliquent qu'à Prestige. En revenant à Prestige, ta couleur d'avant est remise.\n\n` +
          `[b]Couleur d'accent[/b] : violet, bleu, rouge, vert, doré, néon arcade, émeraude royale, sang et ombre, glacier ou aurore, ou [b]Couleur libre[/b] : n'importe quelle couleur. Le site règle alors tout seul le texte des boutons (blanc ou foncé) et la teinte des liens pour qu'ils restent lisibles (contraste d'au moins 4,5 pour 1, norme WCAG AA, adapté au fond sombre ou clair). Si ta couleur est trop pâle ou trop sombre pour ça, elle est éclaircie ou assombrie un tout petit peu et le menu l'indique, avec les chiffres de contraste.\n\n` +
          `Une option « L'accent suit la catégorie parcourue » (dans le même menu) fait changer automatiquement la couleur du site selon ce que tu regardes (Films en bleu, XXX en rose, Jeux en vert...) au lieu d'une couleur fixe — désactivée par défaut.`,
      },
      {
        title: 'Vie privée : contenu adulte, statut invisible, chat',
        slug: 'vie-privee',
        keywords: 'confidentialité, adulte, xxx, invisible',
        content:
          `Plusieurs réglages, tous dans Profil > Compte, te laissent contrôler ce que les autres voient :\n\n` +
          `• [b]Contenu adulte[/b] : masqué par défaut, à activer explicitement pour voir les catégories XXX. Dans [url=/wiki/guide-cinema]Seeduction TV[/url], il a sa propre section, protégée par un NIP à quatre chiffres (0000 au départ, à changer dans Profil > Compte ou dans l'application).\n` +
          `• [b]Radio de Seeduction TV[/b] : le son vient directement de la station, qui voit donc l'adresse IP de ton appareil, comme avec toute radio en ligne. Tes favoris sont propres à chaque profil.\n` +
          `• [b]Balados de Seeduction TV[/b] : le son ou la vidéo vient directement de l'éditeur, qui voit donc l'adresse IP de ton appareil. Le site garde tes favoris et l'endroit où tu es rendu dans chaque épisode, propres à chaque profil.\n` +
          `• [b]Chat privé[/b] : ouvert à tout le monde par défaut, restreignable à tes amis.\n` +
          `• [b]Statut « Apparaître hors ligne »[/b] : te fait passer pour déconnecté aux yeux des autres.\n` +
          `• [b]« En train de regarder »[/b] : désactivable complètement (et de toute façon jamais montré pour du contenu adulte).

` +
          `[b]Statistiques d'utilisation[/b]\n` +
          `Pour améliorer le site, il compte des [b]totaux[/b] : ce qui est cherché, les pages et les articles ouverts, le genre d'appareil, les réglages d'affichage, les actions lentes et les questions que l'assistant n'a pas réglées. Ces totaux ne portent [b]ni pseudo ni adresse IP[/b] ; les adresses courriel, les mentions, les clés et les liens sont retirés des textes avant d'être comptés. Les messages privés et le chat ne sont jamais comptés. Ils sont gardés un an.\n\n` +
          `Ils sont distincts du journal d'activité de ton compte, que seule l'équipe consulte.\n\n` +
          `[b]Ce que l'équipe peut voir[/b]
` +
          `• Les [b]administrateurs[/b] peuvent consulter le compte d'un membre : ses téléchargements, ses envois, ses seeds, ses hit & run, ses amis, ses messages du forum, et — seulement en cas de besoin de modération (signalement, soupçon de fraude ou de piratage) — le contenu de ses messages privés et du chat.
` +
          `• Pour lire des conversations, l'administrateur doit saisir à nouveau son mot de passe, et [b]chaque consultation est inscrite dans un journal d'audit[/b]. Les conversations d'un membre de rang égal ou supérieur ne sont pas consultables.
` +
          `• Si un compte semble piraté, l'équipe peut exiger que le mot de passe soit réinitialisé : un courriel contient un lien, et le compte reste inutilisable tant qu'un nouveau mot de passe n'a pas été choisi.`,
      },
      {
        title: 'Compte famille : profils et NIP',
        slug: 'compte-famille',
        keywords: 'famille, profil, profils, nip, pin, code pin, enfant, adulte, parent, contrôle parental, qui est-ce, changer de profil, bloquer',
        isFaq: true,
        content:
          `Plusieurs personnes d'une même famille peuvent utiliser Seeduction avec [b]un seul compte[/b], chacune avec son propre profil.\n\n` +
          `[b]Comment ça marche[/b]\n` +
          `• [b]👨‍👩‍👧 Famille[/b] (visible du profil principal ; sous ton nom dans le menu de gauche, ou dans le menu du compte avec la barre du haut) permet d'activer le compte famille : tu confirmes avec ton mot de passe, puis tu crées jusqu'à [b]4 profils[/b] au total (le tien compris).\n` +
          `• Chaque profil a son [b]nom[/b], son [b]avatar[/b] et, si tu le veux, un [b]NIP à 4 chiffres[/b] (facultatif, pour chaque profil, le tien compris). À chaque connexion, après le mot de passe, l'écran [b]« Qui est-ce ? »[/b] demande le profil ; son NIP est demandé s'il en a un. Pour changer de profil en cours de route : [b]↔ Changer de profil[/b].\n` +
          `• Après 5 NIP erronés, le profil est verrouillé 10 minutes. Le profil principal peut ajouter, changer ou retirer le NIP d'un profil à tout moment. Sans NIP sur le profil principal, n'importe qui peut le choisir et contourner les restrictions des autres.\n\n` +
          `[b]Ce qui est propre à chaque profil[/b] : messagerie et amis, favoris, collections, commentaires, notes, abonnements, notifications, affichage par défaut et recommandations. Dans le chat, les commentaires et le forum, un profil s'affiche sous la forme [b]« Nom·pseudo »[/b] : le compte auquel il appartient reste toujours visible.\n\n` +
          `[b]Ce qui reste commun au compte[/b] : le ratio, l'upload, le seed et les hit & run, la passkey, les points bonus, les invitations, le mot de passe, la 2FA et le courriel. Seul le profil principal peut y toucher (boutique, jetons freeleech, clés API, sécurité). Les téléchargements de toute la famille comptent sur le même ratio : un profil qui télécharge sans seeder pénalise tout le monde.\n\n` +
          `[b]Droits de chaque profil[/b]\n` +
          `Le profil principal a le [b]contrôle complet[/b] et choisit, profil par profil (bouton 🔑 Droits, modifiable à tout moment) : le [b]contenu adulte (XXX)[/b], l'[b]envoi de torrents[/b], la [b]dépense des points[/b] (boutique, jetons freeleech, primes de demandes), le [b]téléchargement et la lecture[/b], la [b]messagerie, le chat et les appels[/b], et les [b]commentaires et le forum[/b]. Un nouveau profil n'a au départ ni contenu adulte, ni envoi, ni dépenses ; le reste est permis.\n\n` +
          `[b]Supervision par le profil principal[/b]\n` +
          `• Un [b]journal d'activité[/b] montre qui a fait quoi depuis le site : connexions, NIP erronés, téléchargements, lectures, consultations, recherches, commentaires, messages du forum, favoris, envois, demandes d'ami, signalements. Le seed fait par ton client BitTorrent reste au niveau du compte.\n` +
          `• Les [b]conversations[/b] de chaque profil se lisent (lecture seule) dans l'onglet « Conversations ». Préviens les membres de ta famille.\n` +
          `• L'onglet [b]Visionnement[/b] liste ce que chaque profil a regardé dans Seeduction TV (titre, épisode, avancement, date), sans le contenu adulte. Les administrateurs du site peuvent aussi consulter l'historique de visionnement des membres.\n` +
          `• Un profil peut être [b]bloqué[/b] (il ne peut plus s'ouvrir, même s'il est déjà connecté) puis débloqué.\n\n` +
          `Un profil n'a pas de mot de passe : on entre toujours par le compte. Si le compte est banni, tous ses profils le sont.`,
      },
      {
        title: 'Clés API et accès développeur',
        slug: 'cles-api',
        keywords: 'api key, developer, automatisation, torznab, prowlarr, sonarr, radarr, rss',
        content:
          `Depuis Profil > Développeur, tu peux générer des clés API à portée limitée pour automatiser des actions sans exposer ta passkey ni ton mot de passe. Les portées : [b]torrents:read[/b] (chercher et lire), [b]torrents:download[/b] (télécharger en ton nom), [b]stats:read[/b] et [b]user:read[/b].

` +
          `[b]Brancher tes outils[/b]
` +
          `La page [url=/integrations]API & flux RSS[/url] (menu du compte) génère toutes les adresses pour [b]Prowlarr, Sonarr, Radarr, Lidarr, Readarr et Jackett[/b] (Torznab) et des [b]flux RSS[/b] pour qBittorrent, ruTorrent et les autres clients. Les guides pas à pas sont dans le [url=/wiki]centre d\'aide[/url] : commence par [url=/wiki/guide-api-et-cles]Comprendre l'API[/url].

` +
          `[b]Sécurité[/b]
` +
          `Une clé n'est affichée qu'une seule fois, à sa création. Ne la partage pas : elle permet de télécharger en ton nom. Une clé par outil, et révoque celles que tu n'utilises plus.`,
      },
    ],
  },
  {
    name: 'Règles de conduite',
    slug: 'reglement',
    icon: '🛡️',
    articles: [
      {
        title: 'Règlement général',
        slug: 'reglement-general',
        keywords: 'règles, ban, sanction, comportement',
        isFaq: true,
        content:
          `• [b]Un seul compte par personne[/b]. Le multi-compte entraîne un bannissement des deux comptes.\n` +
          `• [b]Pas de triche de ratio[/b] (faux client, spoofing d'annonce, etc.) ni d'abus du système d'invitations.\n` +
          `• [b]Un seul upload par contenu[/b] (pas de doublon d'empreinte) ; renseigne une catégorie et une description correctes.\n` +
          `• [b]Respect entre membres[/b] sur le forum, le chat et les commentaires — le harcèlement, les propos haineux ou le spam publicitaire ne sont pas tolérés.\n` +
          `• Les infractions donnent lieu à un avertissement, puis en cas de récidive à une suspension ou un bannissement, à la discrétion du staff.\n\n` +
          `Voir aussi [url=/wiki/comprendre-le-ratio]Comprendre le ratio[/url] et [url=/wiki/hit-and-run]Hit & Run[/url] pour les règles techniques précises.`,
      },
      {
        title: 'Rôles du staff',
        slug: 'roles-du-staff',
        keywords: 'modérateur, admin, owner, hiérarchie',
        content:
          `• [b]Modérateur[/b] : modération du contenu et des membres (approbation des torrents, avertissements, gestion des reports et du forum).\n` +
          `• [b]Super modérateur[/b] : comme un modérateur, avec en plus le droit de modifier les membres (upload, download, points bonus, courriel, rang, ratio minimum, effacement des hit & run).
` +
          `• [b]Admin[/b] : tout ce que peut faire un modérateur, plus la configuration du site (catégories, freeleech, templates, statistiques du serveur) et les [b]paramètres du tracker[/b] (Admin > Paramètres : cadeau de bienvenue, ratio minimum, hit & run, points bonus, rangs, prix de la boutique).\n` +
          `• [b]Owner[/b] : accès complet, y compris la promotion d'autres membres au staff.\n\n` +
          `Un badge distinctif identifie chaque rôle partout où le pseudo apparaît.\n\n` +
          `[b]Équipe et rangs[/b] : le menu « Équipe et rangs » (équipe seulement) est l'espace de gestion de l'équipe, en trois onglets. [b]Équipe[/b] : les membres du staff par rôle, avec leur présence, leur date d'inscription et leur [b]activité de modération des 30 derniers jours[/b] (torrents approuvés ou refusés, avertissements, bannissements... d'après le journal d'audit ; survole le chiffre pour le détail). Les super modérateurs, administrateurs et le propriétaire peuvent y [b]changer un rôle[/b], [b]retirer un membre de l'équipe[/b] (il redevient membre) ou [b]ajouter un membre à l'équipe[/b] par son pseudo : on ne peut attribuer qu'un rôle strictement inférieur au sien (le propriétaire peut tout attribuer), jamais toucher à un membre de rang égal ou supérieur, ni changer son propre rôle ; chaque changement est inscrit au journal d'audit. [b]Rangs des membres[/b] : les cinq rangs automatiques (Nouveau, Membre, Power User, Élite, Vétéran) avec leurs conditions, leur quota d'invitations et le nombre de membres de chacun ; un clic sur un rang filtre la liste des membres, qui se filtre aussi par rôle et par pseudo (les conditions se règlent dans Admin > Paramètres). [b]Rôles et permissions[/b] : le tableau de ce que chaque rôle peut faire.\n\n` +
          `[b]Codes d'invitation génériques[/b] (administrateurs) : Admin > Invitations permet de créer des codes avec la durée de validité de ton choix (et un début programmé), un nombre d'inscriptions permises, et si besoin une seule inscription par adresse IP. Chaque inscription est notée (membre, IP, date) ; un code peut être désactivé, prolongé ou supprimé, et un lien d'inscription prêt à envoyer est généré.\n\n` +
          `[b]Journal d'activité des membres[/b] : sur le profil de chaque membre, l'équipe Seeduction (modérateurs et plus, personne d'autre) voit un journal de ses actions sur le site : téléchargements, envois, torrents consultés, recherches, commentaires, forum, amis, achats de points bonus, réglages, teams, avec la date et l'adresse IP, plus l'historique des connexions et de la modération (avertissements, bannissements, modifications du compte). Le contenu des messages privés n'est jamais enregistré. Les lignes sont conservées 180 jours. Pour un compte famille, le journal regroupe tous les profils et indique lequel a agi.\n\n` +
          `[b]La page Modération[/b]\n` +
          `Le menu « Modération » (avec une pastille rouge qui compte ce qui attend) regroupe le travail du staff : les [b]torrents à valider[/b] (pochette, envoyeur, extrait de description, approbation ou rejet en un clic avec un motif envoyé au membre, approbation de plusieurs d'un coup) et les [b]signalements[/b] ouverts (résoudre, ignorer, ou retirer le torrent signalé). L'accueil affiche aussi un bandeau « À modérer » quand il y a quelque chose à traiter, et la fiche de [b]chaque[/b] torrent porte en haut une barre de modération (visible du staff seulement) : statut actuel, Approuver / Rejeter ou Retirer selon le cas, Marquer mort, Freeleech, Double upload, Modifier, et les signalements ouverts s'il y en a.`,
      },
    ],
  },
];

// Guides pas à pas (voir les fichiers wiki-guides-*.ts) : ajoutés après les articles de référence.
SOURCES.push(GUIDES_TOOLS, GUIDES_SITE, GUIDES_SHARE);

export const WIKI_SEED: WikiSeedCategory[] = organise(SOURCES, GUIDES_HELP, GUIDES_STAFF);

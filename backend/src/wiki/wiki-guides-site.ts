import type { WikiSeedCategory } from './wiki-seed';

/**
 * Guides « bien utiliser le site » : des explications pas à pas, en langage simple, pour chaque grande fonction.
 * IMPORTANT : comme tout le wiki (voir wiki-seed.ts), ces guides doivent rester à jour. Quand une fonction ou une règle change
 * (seuils ECONOMY, boutons, menus, pages), mets l'article concerné à jour dans le même commit — et pense aussi à l'article de
 * référence correspondant dans wiki-seed.ts. Les guides renvoient vers ces articles de référence pour les chiffres détaillés.
 */
export const GUIDES_SITE: WikiSeedCategory = {
  name: 'Guides : bien utiliser le site',
  slug: 'guides-site',
  icon: '🧭',
  articles: [
    {
      title: "Premiers pas : de l'inscription à ton premier torrent",
      slug: 'guide-premiers-pas',
      keywords: 'débutant, commencer, inscription, premier téléchargement, installer un client, qbittorrent, passkey, démarrer',
      isFaq: true,
      content:
        `Bienvenue ! Ce guide te mène de l'inscription à ton premier torrent seedé, en 6 étapes. Compte une quinzaine de minutes.\n\n` +
        `[b]Étape 1 : créer ton compte[/b]\n` +
        `Seeduction fonctionne sur invitation : un membre te donne un code, tu le saisis sur la page d'inscription avec ton pseudo, ton courriel et un mot de passe. Tu reçois ensuite un [b]code à 6 chiffres par courriel[/b] (regarde dans les indésirables) : saisis-le pour activer le compte. Détails : [url=/wiki/creer-un-compte]Créer un compte[/url].\n\n` +
        `[b]Étape 2 : profiter du cadeau de bienvenue[/b]\n` +
        `Ton compte reçoit [b]50 Go d'upload[/b] et [b]7 jours de freeleech[/b] : pendant une semaine, ce que tu télécharges ne fait pas baisser ton ratio. Profites-en pour te faire un petit stock. Voir [url=/wiki/cadeau-de-bienvenue]Le cadeau de bienvenue[/url].\n\n` +
        `[b]Étape 3 : sécuriser ton compte[/b]\n` +
        `Active la double authentification (2FA) dans Profil > Sécurité. C'est rapide et ça protège ton ratio. Guide : [url=/wiki/guide-compte-securite]Sécuriser ton compte[/url].\n\n` +
        `[b]Étape 4 : installer un client BitTorrent[/b]\n` +
        `Un client est le logiciel qui télécharge et partage les fichiers. Les plus utilisés : [b]qBittorrent[/b] (gratuit, simple, recommandé), Transmission, Deluge, rTorrent / ruTorrent. Installe-le, ouvre-le, et note le dossier où il enregistre les téléchargements. Dans les options, vérifie que le [b]port d'écoute[/b] est ouvert sur ta box (UPnP activé ou redirection de port) : sans ça, tu partages moins bien.\n\n` +
        `[b]Étape 5 : télécharger ton premier torrent[/b]\n` +
        `Cherche un contenu sur [url=/browse]Parcourir[/url], ouvre sa fiche et clique sur [b]« Télécharger le .torrent »[/b]. Ouvre le fichier avec ton client (double-clic) : le téléchargement démarre. Pas à pas : [url=/wiki/guide-telecharger]Télécharger un torrent[/url].\n\n` +
        `[b]Étape 6 : seeder (partager) après le téléchargement[/b]\n` +
        `Une fois terminé, [b]laisse le torrent dans ton client[/b] : il continue d'envoyer des morceaux aux autres. C'est ce partage (le « seed ») qui fait monter ton ratio. Seeduction demande de seeder chaque torrent téléchargé [b]72 heures[/b] ou jusqu'à un ratio de 1 sur ce torrent. Tout est expliqué simplement dans [url=/wiki/guide-ratio-seed]Garder un bon ratio[/url].\n\n` +
        `[b]Ta passkey : ne la partage jamais[/b]\n` +
        `Chaque fichier .torrent téléchargé depuis le site contient ta passkey (ta clé personnelle). Ne partage pas ces fichiers : télécharge toujours le tien depuis le site.\n\n` +
        `[b]Et ensuite ?[/b]\n` +
        `• Personnalise le site : [url=/wiki/guide-personnaliser]thèmes, affichages, infobulles[/url].\n` +
        `• Découvre ce que tu peux automatiser : [url=/wiki]toute l\'aide[/url].\n` +
        `• Une question ? Le wiki, le chat Support et les billets sont là : [url=/wiki/guide-support]Obtenir de l'aide[/url].`,
    },
    {
      title: 'Garder son compte actif et courriels reçus',
      slug: 'guide-compte-actif',
      keywords: 'inactivité, inactif, désactivé, désactivation, réactiver, réactivation, courriel, courriels, email, bilan mensuel, désabonner, contacter l’équipe, 90 jours, trois mois',
      content:
        `Pour garder ton compte, il suffit de te connecter au site ou à Seeduction TV [b]au moins une fois aux trois mois[/b]. Une application restée en veille ne compte pas.\n\n` +
        `[b]Les avertissements[/b]\n` +
        `Sans visite, tu reçois un courriel après [b]30[/b], [b]60[/b] et [b]83[/b] jours. Au bout de [b]90[/b] jours, le compte est désactivé : rien n’est supprimé, mais il ne fonctionne plus. Si les courriels n’ont pas pu partir, le compte n’est pas désactivé.\n\n` +
        `[b]Tu partages encore ?[/b]\n` +
        `Tant que tu partages, ton compte reste actif, même sans connexion. L’équipe, les membres fondateurs et les donateurs actifs ne sont pas concernés. L’équipe peut aussi [b]protéger un compte[/b] pour une raison valable (compte de service, absence prévue) : écris-lui avant de partir.\n\n` +
        `[b]Revenir après une désactivation[/b]\n` +
        `Connecte-toi avec ton mot de passe habituel : un courriel t’est envoyé.\n` +
        `• [b]1re fois[/b] : un lien à confirmer, le compte revient 48 heures plus tard, avec 25 % de points bonus en moins.\n` +
        `• [b]2e fois[/b] : un lien pour écrire une demande à l’équipe ; si elle est acceptée, 50 % de points bonus en moins.\n` +
        `• [b]Ensuite[/b] : seul un administrateur peut réactiver le compte.\n` +
        `Le ratio, l’envoi, la réception et les points venus d’un don ne changent pas.\n\n` +
        `[b]Les courriels de Seeduction[/b]\n` +
        `Les messages importants (sécurité, nouvelle connexion, avertissement, ratio, partage à reprendre, inactivité, réponse de l’équipe) sont toujours envoyés, sans répétition inutile. Les conseils de démarrage et le [b]bilan mensuel[/b] sont facultatifs, envoyés seulement aux membres actifs dans les 30 derniers jours : [url=/profile?tab=account]Profil > Compte > Courriels[/url], ou « Me désabonner » au bas du courriel.\n\n` +
        `[b]Écrire à l’équipe sans pouvoir se connecter[/b]\n` +
        `Certains courriels ont un bouton « Contacter l’équipe ». Son lien est personnel, sert une seule fois et expire après 30 jours : ne le partage pas.`,
    },
    {
      title: 'Télécharger un torrent pas à pas',
      slug: 'guide-telecharger',
      keywords: 'télécharger, .torrent, client, qbittorrent, jeton freeleech, lecteur, fiche, ouvrir, ajouter, dossier',
      isFaq: true,
      content:
        `Ce guide explique comment passer de la fiche d'un torrent à un fichier qui se télécharge, et ce qu'il faut savoir avant de cliquer.\n\n` +
        `[b]1. Lire la fiche[/b]\n` +
        `Ouvre un torrent depuis [url=/browse]Parcourir[/url] ou la recherche. En haut, tu vois la [b]langue[/b] (VFQ, VFF, MULTI, VOSTFR, VO…), la [b]résolution[/b], le [b]format[/b], l'audio, la [b]date de sortie[/b], le nombre de seeders, la taille. Les onglets [b]Fichiers[/b], [b]NFO[/b] et [b]Commentaires[/b] donnent le détail. Pour une série ou un film d'une saga, l'onglet [b]« Saga & épisodes »[/b] montre, pour chaque saison, combien d'épisodes sont disponibles sur Seeduction ; clique sur une saison pour voir ses épisodes. Un épisode (ou un film de la saga) qui existe en plusieurs versions affiche leur nombre (« 3 releases ») : clique dessus pour les voir avec leurs étiquettes de langue et de qualité puis la taille. Un lien « faire une demande » apparaît pour ce qui manque. Sous l'en-tête, une [b]galerie d'images[/b] rassemble quand la fiche en offre plusieurs : fonds d'écran d'un film ou d'une série, captures d'écran d'un jeu ou d'un logiciel, jaquette arrière et livret d'un album. Le site cherche toujours la meilleure [b]bande-annonce[/b] possible (français d'abord, puis anglais ; à défaut un teaser ou un extrait ; en dernier recours d'autres langues ou celle d'une saison) et, s'il n'y en a pas encore, la cherche de nouveau les jours suivants, puis chaque mois. Quand la fiche en a une, la [b]bande-annonce[/b] (YouTube pour les films, séries et animés ; vidéo de Steam pour les jeux) est la première vignette de la galerie, avec un bouton ▶. Clique sur une vignette pour l'agrandir, puis passe d'une image à l'autre avec les flèches (← →) ou en glissant le doigt ; Échap ferme la visionneuse. L'onglet [b]Fichiers[/b] présente le contenu en [b]arborescence[/b] : chaque dossier se déplie (+) ou se replie (−), avec une icône par type de fichier, le nombre de fichiers et la taille de son contenu, et des boutons « Tout déplier / Tout replier ». Un torrent avec [b]0 seeder[/b] ne peut pas se télécharger tant que quelqu'un ne le relance pas : voir [url=/wiki/guide-reanimation]Faire revivre un torrent[/url].\n\n` +
        `[b]2. Vérifier ton ratio et ton espace[/b]\n` +
        `Ton ratio est en haut de l'écran, sous ton nom. S'il est trop bas, les nouveaux téléchargements peuvent être refusés : [url=/wiki/comprendre-le-ratio]Comprendre le ratio[/url]. Vérifie aussi l'espace disque disponible pour la taille du torrent.\n\n` +
        `[b]3. Économiser du ratio avec un freeleech[/b]\n` +
        `Si le torrent est en [b]freeleech[/b], ou si un freeleech global est en cours, le téléchargement ne compte pas dans ton ratio. Sinon, tu peux dépenser un [b]jeton freeleech[/b] (bouton « Utiliser un jeton » sur la fiche) : voir [url=/wiki/freeleech]Freeleech, tous les types[/url].\n\n` +
        `[b]4. Télécharger le fichier .torrent[/b]\n` +
        `Clique sur [b]« Télécharger le .torrent »[/b]. Le fichier est personnalisé avec ta passkey : ne le donne à personne.\n\n` +
        `[b]5. L'ouvrir dans ton client[/b]\n` +
        `• Double-clique sur le fichier, ou dans qBittorrent : Fichier > Ajouter un fichier torrent.\n` +
        `• Choisis le dossier d'enregistrement, puis valide : le téléchargement démarre.\n` +
        `• Sur une seedbox (ruTorrent, etc.) : envoie le .torrent par l'interface web du client.\n\n` +
        `[b]6. Autre façon : regarder directement[/b]\n` +
        `Pour un film ou une série, le bouton [b]« Jouer dans Seeduction TV »[/b] lance la lecture sur ton appareil où Seeduction TV est installée et connectée (même fermée), sans attendre la fin d'un téléchargement : [url=/wiki/guide-cinema]Seeduction TV[/url]. Ce que tu regardes ne compte pas dans ton ratio.\n\n` +
        `[b]7. Après le téléchargement : seeder[/b]\n` +
        `Garde le torrent dans ton client au moins [b]72 heures[/b] (ou jusqu'à un ratio de 1 sur ce torrent). Suivi de tes obligations : page [b]🌱 Mes seeds[/b]. Voir [url=/wiki/guide-ratio-seed]Garder un bon ratio[/url].\n\n` +
        `[b]8. Remercier et noter[/b]\n` +
        `Un clic sur [b]👍 Merci[/b] donne 1 point bonus à l'uploader. Tu peux aussi noter le contenu et commenter ([url=/wiki/notes-merci-commentaires]Notes, Merci et commentaires[/url]).\n\n` +
        `[b]Problèmes fréquents[/b]\n` +
        `• « Ratio insuffisant » ou téléchargements bloqués : [url=/wiki/comprendre-le-ratio]ratio[/url] ou [url=/wiki/guide-hit-and-run-reparer]hit & run[/url] à régulariser.\n` +
        `• Le client dit « tracker non enregistré » ou refuse le torrent : retélécharge le .torrent depuis la fiche (n'utilise pas un ancien fichier).\n` +
        `• Rien ne se télécharge : vérifie le port de ton client et qu'il y a bien au moins un seeder.\n` +
        `• Pour automatiser tes téléchargements : [url=/wiki/guide-api-et-cles]API et flux RSS[/url].`,
    },
    {
      title: 'Trouver ce que tu cherches : recherche et filtres',
      slug: 'guide-trouver',
      keywords: 'recherche, filtres, parcourir, langue, résolution, vfq, acteur, genre, tri, vue groupée, suggestions, barre de recherche',
      isFaq: true,
      content:
        `Seeduction a une recherche très complète. Ce guide t'apprend à l'utiliser vite, des plus simples aux plus précis.\n\n` +
        `[b]1. La barre de recherche du haut[/b]\n` +
        `Tape quelques lettres : le site propose des torrents, mais aussi des [b]acteurs[/b], [b]réalisateurs[/b], [b]studios[/b], [b]genres[/b], artistes, membres et catégories. Un clic ouvre la fiche correspondante (par exemple tous les films d'un acteur). Entrée affiche tous les résultats.\n\n` +
        `[b]2. Écrire comme tu parles[/b]\n` +
        `Dans Parcourir, tape par exemple « Dune 2024 4K HDR VOSTFR » : l'année, la résolution, le HDR et la langue sont reconnus tout seuls et deviennent des filtres. Tu peux ensuite les retirer d'un clic.\n\n` +
        `[b]3. Les filtres de Parcourir[/b]\n` +
        `• Choisis une catégorie (et une sous-catégorie) : la barre des catégories compte uniquement les torrents approuvés.\n` +
        `• La carte « Filtres » regroupe la période (24 h, semaine, mois), la qualité vidéo, l'audio, la langue et l'origine, le contenu, et des filtres propres à la catégorie (format de musique, console d'un jeu, langue d'un ebook…).\n` +
        `• Chaque bouton affiche le [b]nombre de résultats[/b] qu'il donnerait : tu ne cliques jamais à l'aveugle.\n` +
        `• Plusieurs valeurs d'une même ligne se combinent (« FLAC ou MP3 »).\n\n` +
        `[b]4. Comprendre les étiquettes de langue[/b]\n` +
        `• [b]VFQ[/b] : version française québécoise. [b]VFF[/b] : France. [b]VOF[/b], [b]TRUEFRENCH[/b], [b]VFI[/b] (internationale), [b]VFB[/b] (belge).\n` +
        `• [b]MULTI.VFQ[/b], [b]MULTI.VFF[/b]… : plusieurs langues, dont une piste française précisée. [b]MULTI.VF2[/b] : VFF et VFQ dans le même fichier.\n` +
        `• [b]VOSTFR[/b] : version originale avec sous-titres français. [b]VO[/b] : version originale sans sous-titres français. [b]MUET[/b] : sans parole.\n` +
        `Filtrer sur « VFQ » retrouve aussi les MULTI.VFQ et MULTI.VF2. Détail complet : [url=/wiki/guide-nommer-releases]Bien nommer et décrire une release[/url].\n\n` +
        `[b]5. Trier et afficher[/b]\n` +
        `Clique sur le titre d'une colonne pour trier (date, taille, seeders…). Les boutons en haut de la liste changent l'affichage : liste, détails, grille, affiches, compact, [b]groupé[/b] ([url=/wiki/guide-personnaliser]Personnaliser le site[/url]).\n\n` +
        `[b]6. La vue Groupé : une seule ligne par film ou série[/b]\n` +
        `Elle réunit toutes les versions d'un même contenu. Un clic dépliant montre chaque release (langue, qualité, source, taille, seeders), et pour une série le nombre d'épisodes. Quand un épisode manque, un lien « faire une demande » apparaît.\n\n` +
        `[b]7. Pagination[/b]\n` +
        `Par défaut, la liste est en [b]défilement continu[/b] : la suite se charge toute seule quand tu descends dans la page, par lots de 25 / 50 / 75 / 100 torrents (réglage « Par lot » dans la barre d'outils). Un indicateur flottant [b]« Page 3 / 12 »[/b], comme dans un lecteur de PDF, suit ta descente (une page = un lot chargé) et ses flèches ‹ › ramènent au début de la page précédente ou suivante. Le bouton [b]Pages[/b] revient aux numéros de page cliquables, en haut et en bas de la liste, avec le choix du nombre de résultats par page. Ce réglage est retenu dans ton navigateur. La page [b]Catalogue complet[/b] (ancien « Parcourir ») est la liste de tout le site ; tes [url=/favorites]favoris[/url] et les collections longues s'affichent aussi par lots, avec le même réglage.\n\n` +
        `[b]8. Quand rien n'apparaît[/b]\n` +
        `• Enlève un filtre à la fois (le compteur des boutons te guide).\n` +
        `• Cherche un seul mot, sans année.\n` +
        `• Le contenu adulte est masqué tant que tu ne l'as pas activé ([url=/wiki/vie-privee]Vie privée[/url]).\n` +
        `• Le torrent n'existe peut-être pas encore : [url=/wiki/guide-demandes]fais une demande[/url].\n\n` +
        `[b]Pour aller plus loin[/b]\n` +
        `Tu peux aussi suivre automatiquement ce qui t'intéresse (nouveaux films d'une catégorie, d'une langue…) avec un [url=/wiki/guide-rss-clients]flux RSS[/url] ou Sonarr / Radarr ([url=/wiki/guide-api-et-cles]API[/url]).`,
    },
    {
      title: 'Garder un bon ratio : le seed expliqué simplement',
      slug: 'guide-ratio-seed',
      keywords: 'ratio, seed, seeder, upload, download, freeleech, bonne pratique, conseils, bloqué, hit and run, 72 heures',
      isFaq: true,
      content:
        `Le ratio est la règle d'or des trackers privés. Ce guide l'explique avec des exemples, et te donne des habitudes simples pour ne jamais être embêté.\n\n` +
        `[b]C'est quoi, le ratio ?[/b]\n` +
        `Ratio = ce que tu envoies ÷ ce que tu télécharges. Si tu télécharges 10 Go et que tu en envoies 20 Go aux autres, ton ratio est de 2. Un ratio de 1 veut dire que tu rends autant que tu prends. C'est ce partage qui fait vivre les torrents : sans seeders, personne ne peut télécharger.\n\n` +
        `[b]Ce qui se passe si le ratio est trop bas[/b]\n` +
        `Un ratio minimum est exigé pour continuer à télécharger (visible sur ton profil). Tu as une période de grâce (le premier volume téléchargé, 5 Go par défaut). S'il est trop bas, tu ne peux plus [i]démarrer[/i] de nouveaux téléchargements — mais ton seed continue de fonctionner, et c'est en seedant que tu remontes. Détails : [url=/wiki/comprendre-le-ratio]Comprendre le ratio[/url].\n\n` +
        `[b]Les chiffres du haut du site, expliqués[/b]\nPasse la souris sur une pastille (⚖ ratio, ▲ upload, ▼ téléchargé, ✦ points, ⬇ marge, 🌱 seeds, H&R) : une carte explique le chiffre. La [b]marge de téléchargement[/b] (⬇) est le volume que tu peux encore télécharger avant le blocage. Elle se calcule avec le [b]ratio minimum du site[/b] (0,5 par défaut, celui affiché dans l'infobulle) et non avec un ratio de 1 : marge = ton upload ÷ le ratio minimum, moins ton téléchargement (au moins le volume de grâce des nouveaux). Avec un ratio minimum de 0,5, 100 Go d'upload et 30 Go téléchargés, il te reste 170 Go. Les torrents freeleech ne diminuent pas ta marge.\n\n` +
        `[b]La règle du seed : 72 heures ou ratio 1[/b]\n` +
        `Chaque torrent que tu télécharges en entier doit être seedé [b]72 heures[/b] au total, [b]ou[/b] jusqu'à ce que tu aies envoyé 100 % de sa taille. Dès que l'une des deux conditions est remplie, c'est réglé. Si tu abandonnes avant (après 48 h de grâce), c'est un [b]hit & run[/b]. Voir [url=/wiki/hit-and-run]Hit & Run[/url] et [url=/wiki/guide-hit-and-run-reparer]comment réparer[/url].\n\n` +
        `[b]7 habitudes pour un ratio sain[/b]\n` +
        `1. [b]Laisse ton client ouvert[/b] (ou utilise une seedbox) : seeder demande d'être connecté. Mets ton client en démarrage automatique avec ton ordinateur.\n` +
        `2. [b]Ne supprime jamais un torrent avant la fin de son obligation[/b] (72 h ou ratio 1). Le suivi est dans [b]🌱 Mes seeds[/b].\n` +
        `3. [b]Ouvre le port[/b] de ton client sur ta box : tu seras connectable par plus de monde, donc tu enverras plus.\n` +
        `4. [b]Télécharge malin[/b] : privilégie les torrents bien seedés et les [b]freeleech[/b] (calendrier freeleech sur l'accueil), utilise un jeton freeleech pour les gros fichiers ([url=/wiki/freeleech]Freeleech[/url]).\n` +
        `5. [b]Seede les contenus peu seedés[/b] : un torrent avec 1 ou 2 seeders envoie beaucoup à ceux qui arrivent. Les torrents morts à relancer rapportent des points : [url=/wiki/guide-reanimation]Faire revivre un torrent[/url].\n` +
        `6. [b]Ne télécharge pas trop d'un coup[/b], surtout avec Sonarr / Radarr ou le RSS : fixe un nombre maximum de torrents actifs et des filtres serrés.\n` +
        `7. [b]Envoie du contenu[/b] : un bon torrent partagé qui est téléchargé par beaucoup de membres fait monter ton upload très vite ([url=/wiki/guide-envoyer-premier-torrent]Envoyer ton premier torrent[/url]).\n\n` +
        `[b]Tes points bonus travaillent pour toi[/b]\n` +
        `Chaque torrent que tu seedes rapporte [b]des points chaque heure[/b] (environ 1 point pour un torrent de 4 Go ; plus s'il est gros ou rare). Tu peux les échanger contre de l'upload, des jetons freeleech ou des invitations : [url=/wiki/guide-points-bonus]Gagner et dépenser des points bonus[/url].\n\n` +
        `[b]J'ai envoyé des torrents mais mon upload ne bouge pas : normal ?[/b]\n` +
        `L'upload mesure ce que ton client envoie réellement : tant que personne ne télécharge ta release, rien ne circule. Trois choses jouent pour toi pendant ce temps :\n` +
        `• [b]Le crédit d'envoi[/b] : quand le staff approuve ton torrent, [b]25 % de sa taille[/b] est ajouté à ton upload, même si personne ne l'a encore téléchargé (jusqu'à 25 Go par torrent et 100 Go par jour). Il faut que ton client [b]seede[/b] le torrent à ce moment-là ; sinon le crédit est versé dès que tu le seedes. Il est repris si le torrent est supprimé ou rejeté. Tu le vois dans [url=/bonus]Points bonus[/url].\n` +
        `• [b]Les points bonus[/b] : chaque torrent seedé rapporte des points chaque heure, que quelqu'un le télécharge ou non. Un torrent d'environ 4 Go à 50 seeders ou plus rapporte 1 point par heure : 50 torrents comme ça, c'est environ 1 200 points par jour, à échanger contre de l'upload dans la boutique.\n` +
        `• [b]Le vrai upload[/b] arrive ensuite, dès que des membres téléchargent : c'est ce qui fait monter ton ratio durablement.\n\n` +
        `[b]Où suivre ta situation[/b]\n` +
        `• L'en-tête de l'écran : ratio, upload, téléchargé, points, seeds (🌱) et hit & run.\n` +
        `• [b]📈 Mon activité[/b] : tout ce que tu télécharges et partages.\n` +
        `• [b]🌱 Mes seeds[/b] : ce qui est en seed, ce qui reste à terminer, ce qui est à relancer.\n` +
        `• [url=/wiki/guide-stats]Statistiques[/url] : ta place dans les classements.\n\n` +
        `[b]Je suis bloqué, que faire ?[/b]\n` +
        `1. Va dans [b]🌱 Mes seeds[/b] et relance les torrents « à relancer » (ils sont en orange ou rouge).\n` +
        `2. Utilise des freeleech pour continuer à télécharger sans baisser ton ratio.\n` +
        `3. Seede tout ce que tu peux et attends : le seed fait remonter le ratio.\n` +
        `4. Les points bonus peuvent racheter de l'upload.\n\n` +
        `[b]Et l'équipe ?[/b]\n` +
        `Les membres de l'équipe (modérateurs et administrateurs) ne sont [b]pas comptabilisés[/b] : leur upload et leur téléchargé ne sont pas ajoutés à leur compte, ils n'ont ni ratio minimum ni obligation de seed (hit & run), et ils ne figurent ni dans les classements ni dans les statistiques des membres.`,
    },
    {
      title: 'Réparer un hit & run',
      slug: 'guide-hit-and-run-reparer',
      keywords: 'hit and run, hnr, réparer, effacer, avertissement, abandon, régulariser, reprendre le seed, icône rouge',
      isFaq: true,
      content:
        `Un hit & run, c'est un torrent téléchargé en entier puis abandonné trop tôt. Pas de panique : c'est réparable, et c'est gratuit si tu reprends le seed.\n\n` +
        `[b]Comment savoir si j'en ai ?[/b]\n` +
        `En haut de l'écran, l'icône [b]🌱[/b] devient [b]rouge[/b] et la pastille [b]H&R[/b] compte les cas confirmés. La page [b]⚠️ Hit & run[/b] liste chaque torrent concerné, avec ce qu'il te reste à faire. Tu reçois aussi une notification d'avertissement.\n\n` +
        `[b]Option 1 : reprendre le seed (gratuit, la bonne méthode)[/b]\n` +
        `1. Retrouve le torrent : ouvre la page Hit & run et télécharge de nouveau son .torrent (ou ré-ajoute-le si ton client l'a gardé).\n` +
        `2. Dans ton client, pointe-le vers [b]le même dossier[/b] où se trouvent les fichiers déjà téléchargés (dans qBittorrent : clic droit > Définir l'emplacement, ou à l'ajout choisis ce dossier). Le client vérifie les fichiers puis se met à seeder, sans tout re-télécharger.\n` +
        `3. Laisse seeder jusqu'à atteindre les [b]72 heures[/b] cumulées ou un upload égal à [b]100 % de la taille[/b]. Le temps déjà seedé compte : le décompte reprend là où il en était.\n` +
        `4. Dès que la condition est remplie, l'avertissement est levé tout seul.\n\n` +
        `[b]Option 2 : effacer avec des points bonus[/b]\n` +
        `Si tu n'as plus les fichiers, ou pas le temps, tu peux effacer le hit & run contre des points (bouton sur la page Hit & run). Le prix est volontairement plus élevé que le seed : 250 points de base + 5 points par heure de seed manquante, majorés si tu en effaces souvent, avec un plafond. Le torrent est alors considéré comme régularisé. Voir [url=/wiki/hit-and-run]Hit & Run[/url] pour le détail.\n\n` +
        `[b]Je seede pourtant et j'ai un hit & run ?[/b]\n` +
        `Un hit & run n'est déclaré que si ton dernier signe de partage date de [b]plus de 3 heures[/b] : une annonce en retard, un redémarrage du site ou un client qui réessaie ne compte plus comme un abandon. Si tu en as un alors que tu seedes bien, continue simplement de seeder : tant que tu seedes de nouveau ce torrent, son cas passe [b]« en réparation »[/b] (🟡) : il ne bloque plus tes téléchargements et ne compte plus dans la pastille H&R. Le temps déjà cumulé compte et le cas disparaît à 72 h (ou ratio 1). Si tu t'arrêtes de nouveau, il redevient un hit & run. Tu peux aussi écrire au [url=/wiki/support-chat-et-billets]Support[/url] : l'équipe peut l'effacer.\n\n` +
        `[b]Que se passe-t-il si je n'en fais rien ?[/b]\n` +
        `À partir de 5 hit & run non régularisés, tes nouveaux téléchargements sont bloqués (le seed continue). Régularise-en assez pour être débloqué.\n\n` +
        `[b]Éviter qu'un hit & run se reproduise[/b]\n` +
        `• Ne supprime pas un torrent avant la fin de son obligation (suis-le dans [b]🌱 Mes seeds[/b]).\n` +
        `• Dans Sonarr / Radarr, règle « Seed Ratio » à 1 et « Seed Time » à 4320 minutes ([url=/wiki/guide-sonarr]Sonarr[/url]).\n` +
        `• Dans qBittorrent, règle les limites de partage pour arrêter après 72 h ou ratio 1, et non avant.\n` +
        `• Un client qui plante ou un PC éteint interrompt le seed : mets ton client en démarrage automatique.\n\n` +
        `Guide général : [url=/wiki/guide-ratio-seed]Garder un bon ratio[/url].`,
    },
    {
      title: 'Gagner et dépenser des points bonus',
      slug: 'guide-points-bonus',
      keywords: 'points bonus, boutique, jeton freeleech, upload, invitation, transférer, gagner des points, shop, acheter',
      isFaq: true,
      content:
        `Les points bonus sont la monnaie du site. Ils ne touchent pas ton ratio : ils servent à acheter des avantages. Ce guide montre comment en gagner beaucoup et bien les dépenser.\n\n` +
        `[b]Comment en gagner[/b]\n` +
        `• [b]Seeder[/b] : chaque torrent seedé rapporte des points par heure (jusqu'à 200 torrents comptés par heure). Deux choses le font valoir plus : [b]sa taille[/b] (un gros fichier coûte plus de place à garder : environ 1 point pour 4 Go, presque rien pour un fichier de quelques Mo) et [b]sa rareté[/b] (le torrent que très peu de membres partagent : ×2 jusqu'à 3 seeders, ×1,5 jusqu'à 10, ×1,2 jusqu'à 50). Autrement dit : le plus utile à la communauté, c'est de garder en vie ce que personne d'autre ne seede. Passe la souris sur ✦ en haut du site pour voir ce que tu gagnes en ce moment.\n` +
        `• [b]Être remercié[/b] : 1 point à chaque 👍 Merci reçu sur un de tes torrents.\n` +
        `• [b]Relancer un torrent mort[/b] : récompense proportionnelle à sa taille et au temps passé sans seeder ([url=/wiki/guide-reanimation]Faire revivre un torrent[/url]).\n` +
        `• Des récompenses ponctuelles : pluie de points du [url=/wiki/guide-pot-commun]pot commun[/url], primes de demandes ([url=/wiki/guide-demandes]Demandes[/url]).\n\n` +
        `[b]Où voir ton solde[/b]\n` +
        `En haut de l'écran (✦ points) et sur la page [b]Points bonus / Boutique[/b] du menu du compte.\n\n` +
        `[b]Ce que tu peux acheter[/b]\n` +
        `• [b]De l'upload[/b] (paquets de 5 Go ou 20 Go, le plus gros étant plus avantageux) : le plus utile pour remonter un ratio.\n` +
        `• Un [b]jeton freeleech[/b] : tu l'utilises sur un torrent précis (bouton « Utiliser un jeton » sur la fiche) : son téléchargement ne compte pas dans ton ratio pendant 7 jours. À garder pour les très gros fichiers.\n` +
        `• Une [b]invitation[/b] pour faire entrer un proche (tu es responsable de lui : [url=/wiki/creer-un-compte]Créer un compte[/url]).\n\n` +
        `[b]Transférer des points[/b]\n` +
        `Sur la page Points bonus ou sur le profil d'un membre (🎁 Transférer des points) : minimum 10 points, maximum 2 000 envoyés par 24 h, avec un petit mot facultatif. Un transfert est définitif.\n\n` +
        `[b]Conseils pour optimiser[/b]\n` +
        `• Seeder beaucoup de petits torrents gagne autant de points qu'un gros : garde longtemps ce que tu as téléchargé.\n` +
        `• Garde un petit stock de points pour un jeton freeleech avant un gros téléchargement.\n` +
        `• Donne au [url=/wiki/guide-pot-commun]pot commun[/url] : si le pot se remplit, tout le monde gagne, toi compris.\n` +
        `• Pour effacer un hit & run, seeder coûte beaucoup moins cher que payer : [url=/wiki/guide-hit-and-run-reparer]Réparer un hit & run[/url].\n\n` +
        `[b]Jouer ses points[/b] : la section [url=/jeux]Jeux[/url] (Mise-O-jeu) permet de parier des points sur les matchs du Canadien, ou de jouer gratuitement. Les points reçus par un don ne peuvent pas être misés : [url=/wiki/guide-mise-o-jeu]Jouer à Mise-O-jeu[/url].

` +
        `Référence complète : [url=/wiki/points-bonus-et-boutique]Points bonus et la boutique[/url].`,
    },
    {
      title: 'Participer au pot commun',
      slug: 'guide-pot-commun',
      keywords: 'pot commun, pot du plaisir, cagnotte, donner, don, freeleech global, paliers, mécène',
      content:
        `Le pot commun est une cagnotte que les membres remplissent ensemble avec leurs points bonus. Quand il est plein, [b]tout le monde[/b] profite d'une récompense (freeleech pour tout le site, parfois double upload, pluie de points ou jetons).\n\n` +
        `[b]Donner, en 3 étapes[/b]\n` +
        `1. Ouvre la page [url=/pot]Pot commun[/url] (ou clique sur la jauge de l'accueil).\n` +
        `2. Choisis un montant : respecte le don minimum (et le maximum / la limite du jour s'ils existent, ils sont affichés).\n` +
        `3. Clique sur « Donner ». Les points sont débités tout de suite et ne sont pas remboursables.\n\n` +
        `[b]Lire la page du pot[/b]\n` +
        `• La [b]jauge[/b] montre où en est le pot. Les repères 🎁 sont des [b]paliers[/b] : des récompenses intermédiaires se débloquent en route.\n` +
        `• L'encart [b]Participation[/b] liste les récompenses qui dépendent du nombre de membres différents qui ont donné (même un petit don compte).\n` +
        `• Les [b]meilleurs donateurs[/b] et les mécènes de tous les temps sont affichés.\n\n` +
        `[b]Quand le pot est plein[/b]\n` +
        `Une notification prévient tout le monde. Le freeleech démarre tout de suite ou après un court délai ; tant qu'il dure, une [b]fine barre en haut du site[/b] le montre (clique-la pour le détail). Un nouveau pot s'ouvre ensuite. Les donateurs peuvent recevoir un bonus et une partie de leurs points peut leur être rendue.\n\n` +
        `[b]Quand en profiter[/b]\n` +
        `Un freeleech global est le meilleur moment pour télécharger gros sans toucher à ton ratio : surveille le calendrier freeleech (accueil et page Points bonus).\n\n` +
        `Référence complète : [url=/wiki/pot-commun]Le pot commun[/url].`,
    },
    {
      title: 'Jouer à Mise-O-jeu : parier sur les matchs du Canadien',
      slug: 'guide-mise-o-jeu',
      keywords: 'mise-o-jeu, jeux, pari, gageure, mise, pronostic, canadien, canadiens, hockey, lnh, points bonus, caisse, classement',
      content:
        `[b]Mise-O-jeu[/b] te permet de parier des points bonus sur les matchs du Canadien de Montréal, ou de jouer gratuitement pour gagner quelques points. C'est dans la section [url=/jeux]Jeux[/url] du menu.

` +
        `[b]Les trois paris de chaque match[/b]
` +
        `• [b]Vainqueur[/b] : le Canadien gagne ou perd.
` +
        `• [b]Fin du match[/b] : temps réglementaire, prolongation ou tirs de barrage.
` +
        `• [b]Score exact[/b] : le score final (le plus difficile, donc le plus payant).
` +
        `Chaque pari se joue une seule fois par match. Les paris ouvrent quelques jours avant le match et [b]ferment quand il commence[/b].

` +
        `[b]Gratuit ou avec une mise[/b]
` +
        `• [b]Pronostic gratuit[/b] : aucun risque. S'il est juste, tu gagnes une petite récompense fixe (affichée sur le bouton), jusqu'à un plafond par semaine.
` +
        `• [b]Mise[/b] : tu mises des points (minimum et maximum affichés). Ils vont dans la [b]caisse[/b] de ce pari.

` +
        `[b]Comment la caisse est partagée[/b]
` +
        `Les gagnants se partagent [b]toute la caisse[/b], au prorata de leur mise. Le site ne crée aucun point pour les mises : tu gagnes les points misés par les autres. Plus un choix est risqué (peu de monde dessus), plus il rapporte. Avant de miser, la page t'indique le gain estimé, qui change selon les mises des autres joueurs.

` +
        `[b]Quand tes points te sont rendus[/b]
` +
        `• Moins de 2 joueurs différents ont misé sur ce pari.
` +
        `• Personne n'a trouvé la bonne réponse, ou tout le monde l'a trouvée.
` +
        `• Le match est reporté ou annulé.

` +
        `[b]Règlement[/b]
` +
        `Il est automatique, dès que la LNH publie le résultat officiel. Tu reçois une notification avec tes gains. Le classement de la page Jeux affiche les meilleurs gains nets.

` +
        `[b]Points de don[/b]
` +
        `Les points reçus avec un don ne peuvent pas être misés. Tu peux les dépenser normalement ailleurs (boutique, pot commun, demandes) : ils sont dépensés en premier, pour te laisser le plus de points misables possible. La page Jeux affiche tes points misables et tes points de don.

` +
        `[b]Limites et sécurité[/b]
` +
        `• Ton compte doit avoir quelques jours d'ancienneté, et il y a une limite de points misés par 24 heures.
` +
        `• Un compte famille joue avec les points du compte : les mises demandent l'autorisation de dépenser.
` +
        `• Tu peux te retirer des jeux à tout moment avec le bouton [b]Me retirer des jeux[/b] de la page.
` +
        `• Ce sont des points du site, sans valeur en argent.

` +
        `[b]Points offerts à chaque but[/b]
` +
        `Quand le Canadien marque, tous les membres en ligne reçoivent une notification et quelques points bonus (avec un plafond par jour). Tu peux couper cette notification dans Notifications > catégorie « Jeux et buts du Canadien ».

` +
        `Voir aussi : [url=/wiki/guide-points-bonus]Gagner et dépenser des points bonus[/url], [url=/wiki/guide-personnaliser]Personnaliser le site[/url] (score du Canadiens en direct).`,
    },
    {
      title: 'Jouer aux machines à sous',
      slug: 'guide-machines-a-sous',
      keywords: 'machine à sous, machines à sous, slot, jeux, jeu de hasard, tour gratuit, mise, jackpot, bonus, tours gratuits, joker, thème',
      content:
        `Les [b]machines à sous[/b] sont dans la section [url=/jeux]Jeux[/url] (bouton « Machines à sous »). Six machines au choix : [b]Grand Écran[/b] (cinéma), [b]Seeduction Or[/b], [b]Rondelle d'Or[/b] (hockey), [b]Cabane à Sucre[/b], [b]Fête du Moment[/b] (elle prend l'habillage de l'événement en cours : Halloween, Noël...) et [b]Trésor des Mers[/b] (pirates). Elles se jouent toutes de la même façon : seuls les dessins et les sons changent.\n\n` +
        `[b]Comment jouer[/b]\n` +
        `1. Choisis ta mise : [b]5, 10, 25, 50 ou 100 points[/b].\n` +
        `2. Clique sur [b]Tourner[/b] ou tire le [b]levier[/b] à droite de la machine. Trois rouleaux s'arrêtent l'un après l'autre.\n` +
        `3. Si des symboles identiques sont alignés sur l'une des [b]5 lignes[/b] (3 horizontales et 2 diagonales), tu gagnes. Une [b]paire[/b] de symboles identiques à gauche (le troisième est différent) paie aussi un petit gain. Les gains de toutes les lignes s'additionnent.\n\n` +
        `[b]Les symboles spéciaux[/b]\n` +
        `• [b]Joker (WILD)[/b] : remplace n'importe quel symbole pour former une ligne.\n` +
        `• [b]Bonus[/b] : trois bonus ou plus visibles n'importe où déclenchent [b]5 tours gratuits[/b] à la même mise, dont [b]les gains sont doublés[/b]. Le bonus tombe environ une fois sur vingt.\n` +
        `• Le bouton [b]Gains[/b] de la machine montre ce que paie chaque symbole pour ta mise.\n\n` +
        `[b]Un tour gratuit par jour[/b]\n` +
        `Chaque jour, tu as un tour gratuit (bouton « Tour gratuit du jour ») : rien n'est débité, et ton gain, plafonné, est pour toi.\n\n` +
        `[b]À savoir[/b]\n` +
        `• C'est un jeu de hasard : le serveur tire le résultat, jamais ton navigateur. [b]Gagner n'est jamais garanti.[/b] Certains joueurs gagnent gros, d'autres moins, au hasard.\n` +
        `• Le [b]gros lot progressif[/b] 🏆 grossit à chaque mise de tous les membres et s'affiche en haut de la machine : il est remporté en alignant trois fois le meilleur symbole (sans joker) avec une mise de 25 points ou plus. Quand quelqu'un le gagne, tous les membres connectés sont prévenus, et il repart de sa mise de départ.\n` +
        `• Une [b]remise de fidélité[/b] 💝 te rend chaque matin une part de tes pertes de la veille (tous les jeux contre la maison), avec une notification.\n` +
        `• Les [b]points reçus par un don ne peuvent pas être misés[/b].\n` +
        `• Il y a une [b]limite de pertes par 24 heures[/b] et un [b]gain maximal par partie[/b], affichés sur la page. Un rappel s'affiche après 20 minutes de jeu.\n` +
        `• Le son peut se couper avec le bouton 🔊 de la machine. Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux.\n` +
        `• Ce sont des points du site, sans valeur en argent. Joue pour le plaisir et fais des pauses.\n\n` +
        `Voir aussi : [url=/wiki/guide-mise-o-jeu]Jouer à Mise-O-jeu[/url], [url=/wiki/guide-points-bonus]Gagner et dépenser des points bonus[/url].`,
    },
    {
      title: 'Jouer à Plus haut ou plus bas',
      slug: 'guide-plus-haut-plus-bas',
      keywords: 'plus haut ou plus bas, cartes, jeu, série, encaisser, multiplicateur, higher lower, jeux',
      content:
        `[b]Plus haut ou plus bas[/b] est un jeu de cartes rapide, dans la section [url=/jeux]Jeux[/url]. Une carte est affichée : devine si la prochaine sera plus haute ou plus basse.\n\n` +
        `[b]Comment jouer[/b]\n` +
        `1. Choisis ta mise (5 à 100 points) et clique sur [b]Distribuer[/b]. Tu peux aussi jouer ta [b]partie gratuite du jour[/b].\n` +
        `2. Clique sur [b]Plus haut[/b] ou [b]Plus bas[/b]. Les chances de chaque choix et le multiplicateur correspondant sont affichés sur les boutons : un choix risqué paie plus.\n\n` +
        `[b]Encaisser ou continuer[/b]\n` +
        `• Bonne réponse : ta série continue et ton gain augmente. Tu peux [b]encaisser[/b] à tout moment, dès la première bonne réponse, ou continuer pour viser plus gros.\n` +
        `• Mauvaise réponse : la partie est perdue. Les [b]égalités font perdre[/b], et l'as est la carte la plus haute.\n\n` +
        `[b]À savoir[/b]\n` +
        `• Les cartes sont tirées par le serveur, jamais par ton navigateur. Gagner n'est jamais garanti.\n` +
        `• Une seule partie à la fois. Une partie abandonnée est réglée d'office : remboursée si tu n'avais pas répondu, encaissée sinon.\n` +
        `• Les [b]points reçus par un don ne peuvent pas être misés[/b]. Il y a une limite de pertes par 24 heures et un gain maximal par partie.\n` +
        `• La [b]remise de fidélité[/b] te rend chaque matin une part de tes pertes de la veille.\n` +
        `• Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux. Ce sont des points du site, sans valeur en argent.\n\n` +
        `Voir aussi : [url=/wiki/guide-machines-a-sous]Jouer aux machines à sous[/url], [url=/wiki/guide-mise-o-jeu]Jouer à Mise-O-jeu[/url].`,
    },
    {
      title: 'Tourner la roue de la fortune',
      slug: 'guide-roue-de-la-fortune',
      keywords: 'roue de la fortune, roue, tour gratuit, quotidien, série, bonus, jeton, freeleech, jeux, cadeau',
      content:
        `La [b]roue de la fortune[/b] est un cadeau quotidien de la section [url=/jeux]Jeux[/url] : un tour gratuit par jour, sans rien miser et sans rien perdre.\n\n` +
        `[b]Comment jouer[/b]\n` +
        `1. Ouvre la roue depuis la page Jeux et clique sur [b]Tourner la roue[/b].\n` +
        `2. La roue tourne, ralentit, puis la languette du haut désigne ton lot. Il est ajouté tout de suite à tes points bonus.\n` +
        `3. Les lots sont des points, des [b]jetons freeleech[/b] 🎟️ ou, avec un peu de chance, un très gros lot de 500 ou 1 000 points. Tous les lots possibles sont affichés sous la roue.\n` +
        `4. Tu peux tourner la roue une fois par jour (le compteur repart à minuit, heure de Montréal). Un compte à rebours indique le prochain tour.\n\n` +
        `[b]La série de jours de suite[/b]\n` +
        `• Chaque jour de suite où tu tournes la roue améliore tes gains : [b]+5 % par jour[/b], jusqu'à +50 %.\n` +
        `• Le [b]7e jour de suite[/b], un bonus de 100 points s'ajoute à ton lot, et la semaine recommence.\n` +
        `• Si tu manques un jour, la série repart de zéro : reviens chaque jour pour la garder.\n\n` +
        `[b]À savoir[/b]\n` +
        `• Le tirage est fait par le serveur, jamais par ton navigateur : l'animation ne fait que montrer le résultat.\n` +
        `• Les gros lots sont annoncés par notification, et ceux de la semaine sont affichés sur la page de la roue.\n` +
        `• Ce sont des points du site, sans valeur en argent. Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux.\n\n` +
        `Voir aussi : [url=/wiki/guide-machines-a-sous]Jouer aux machines à sous[/url], [url=/wiki/guide-plus-haut-plus-bas]Jouer à Plus haut ou plus bas[/url], [url=/wiki/guide-quiz-quotidien]Jouer au quiz quotidien[/url].`,
    },
    {
      title: 'Jouer au quiz quotidien',
      slug: 'guide-quiz-quotidien',
      keywords: 'quiz, quiz quotidien, questions, culture, trivia, série, podium, classement, jeux, points',
      content:
        `Le [b]quiz quotidien[/b] est un jeu gratuit de la section [url=/jeux]Jeux[/url] : chaque jour, les mêmes questions pour tous les membres. Tu ne mises rien et tu ne perds rien.\n\n` +
        `[b]Comment jouer[/b]\n` +
        `1. Ouvre le quiz depuis la page Jeux et clique sur [b]Commencer le quiz[/b] : 5 questions t'attendent.\n` +
        `2. Chaque question a quatre réponses et un chrono de 20 secondes. Clique sur ta réponse : la bonne s'affiche tout de suite, avec une courte explication quand il y en a une.\n` +
        `3. Si le temps est écoulé, la question compte comme ratée et on passe à la suivante. Une seule partie par jour : le compteur repart à minuit, heure de Montréal.\n` +
        `4. Si tu quittes en cours de route, tu peux reprendre où tu étais, mais le chrono continue de tourner.\n\n` +
        `[b]Les points[/b]\n` +
        `• Chaque bonne réponse rapporte [b]10 points[/b], plus un [b]bonus de rapidité[/b] jusqu'à 5 points : plus tu réponds vite, plus il est grand.\n` +
        `• Un [b]sans-faute[/b] (5 sur 5) rapporte [b]50 points[/b] de plus.\n` +
        `• Chaque [b]jour de suite[/b] où tu joues ajoute 5 % à tes points, jusqu'à +50 %. Si tu manques un jour, la série repart de zéro.\n` +
        `• Même quand aucune réponse n'est bonne, tu reçois un [b]prix de consolation[/b] de 10 points : on ne repart jamais les mains vides.\n\n` +
        `[b]Classements et podium[/b]\n` +
        `• Le classement du jour range les joueurs par nombre de bonnes réponses, puis par temps total. Un classement de la semaine est aussi affiché.\n` +
        `• Chaque matin, les [b]trois meilleurs de la veille[/b] reçoivent 50, 30 et 20 points, avec une notification.\n\n` +
        `[b]À savoir[/b]\n` +
        `• Les bonnes réponses restent sur le serveur jusqu'à ce que tu aies répondu, et le chrono est surveillé par le serveur : la page ne fait qu'afficher.\n` +
        `• Les questions viennent d'une banque (cinéma, séries, musique, hockey, sciences, géographie, technologie…) que l'équipe enrichit avec tes idées : sur la page du quiz, ouvre « Proposer une question » (une bonne réponse et trois mauvaises, 3 propositions en attente au maximum). Le staff la vérifie, et une question acceptée entre dans la banque et te rapporte 20 points. Une erreur dans une question ? Signale-la à l'équipe.\n` +
        `• Ce sont des points du site, sans valeur en argent. Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux.\n\n` +
        `Voir aussi : [url=/wiki/guide-roue-de-la-fortune]Tourner la roue de la fortune[/url], [url=/wiki/guide-plus-haut-plus-bas]Jouer à Plus haut ou plus bas[/url], [url=/wiki/guide-pronostics-lnh]Faire ses pronostics sur la LNH[/url].`,
    },
    {
      title: 'Faire ses pronostics sur la LNH',
      slug: 'guide-pronostics-lnh',
      keywords: 'pronostics, lnh, hockey, matchs, prédictions, vainqueur, série, journée parfaite, classement, jeux, gratuit',
      content:
        `Les [b]pronostics LNH[/b] sont un jeu gratuit de la section [url=/jeux]Jeux[/url] : choisis le vainqueur des matchs de la ligue avant leur début. Tu ne mises rien et tu ne perds rien.\n\n` +
        `[b]Comment jouer[/b]\n` +
        `1. Ouvre les pronostics depuis la page Jeux : les matchs du jour s'affichent, avec la fiche de chaque équipe (victoires, défaites, derniers matchs). Les onglets du haut donnent accès à hier et aux prochains jours.\n` +
        `2. Touche l'équipe que tu penses gagnante. Tu peux changer d'avis, ou retirer ton choix en touchant l'équipe de nouveau, jusqu'au début du match.\n` +
        `3. Une fois le match commencé, ton choix est verrouillé. Dès que la LNH publie le score final, le match est réglé automatiquement et tu reçois une notification si tu as gagné.\n` +
        `4. Un match reporté ou annulé est annulé : ton pronostic ne compte pas, pour ou contre toi.\n\n` +
        `[b]Les points[/b]\n` +
        `• Chaque bonne prédiction rapporte [b]5 points[/b].\n` +
        `• Chaque bonne prédiction de suite avant celle-ci ajoute [b]1 point[/b], jusqu'à +5 : une série de 6 bonnes prédictions rapporte 10 points la suivante. Une mauvaise prédiction remet la série à zéro (un match annulé ne la casse pas).\n` +
        `• Une [b]journée parfaite[/b] (au moins 3 matchs pronostiqués ce jour-là, tous gagnés) rapporte [b]20 points[/b] de plus.\n` +
        `• Les points des bonnes prédictions sont plafonnés à 60 par jour et 250 par semaine : ton plafond restant est indiqué sur la page.\n\n` +
        `[b]Classement et prix de la semaine[/b]\n` +
        `• Le classement de la semaine (du lundi au dimanche) range les membres par nombre de bonnes prédictions, puis par pourcentage de réussite.\n` +
        `• Chaque lundi matin, les [b]trois meilleurs de la semaine précédente[/b] (au moins 5 prédictions) reçoivent 100, 60 et 40 points, avec une notification.\n\n` +
        `[b]À savoir[/b]\n` +
        `• La barre sous chaque match montre comment les autres membres ont voté.\n` +
        `• Les résultats viennent de l'API publique de la LNH. Si elle ne répond plus, l'équipe peut régler ou annuler un match à la main.\n` +
        `• Pour parier sur les matchs du Canadien avec des points, voir [url=/wiki/guide-mise-o-jeu]Mise-O-jeu[/url]. Ce sont des points du site, sans valeur en argent. Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux.\n\n` +
        `Voir aussi : [url=/wiki/guide-quiz-quotidien]Jouer au quiz quotidien[/url], [url=/wiki/guide-roue-de-la-fortune]Tourner la roue de la fortune[/url].`,
    },
    {
      title: 'Jouer au blackjack',
      slug: 'guide-blackjack',
      keywords: 'blackjack, 21, cartes, croupier, doubler, séparer, jeu, jeux, mise, points',
      content:
        `Le [b]blackjack[/b] est un jeu de cartes de la section [url=/jeux]Jeux[/url] : bats le croupier en te rapprochant de 21 sans le dépasser.\n\n` +
        `[b]Comment jouer[/b]\n` +
        `1. Choisis ta mise (5 à 100 points) et clique sur [b]Distribuer[/b]. Tu peux aussi jouer ta [b]partie gratuite du jour[/b].\n` +
        `2. Tu reçois deux cartes ; le croupier en montre une et garde l'autre cachée. Les cartes de 2 à 10 valent leur chiffre, les figures valent 10 et l'as vaut 11 ou 1.\n` +
        `3. Clique sur [b]Carte[/b] pour en tirer une autre, ou sur [b]Rester[/b] quand tu es satisfait. Si tu dépasses 21, tu perds.\n` +
        `4. Quand tu restes, la carte cachée du croupier se retourne et il tire jusqu'à avoir au moins 17. Si tu es plus proche de 21 que lui (ou s'il dépasse 21), tu gagnes.\n\n` +
        `[b]Les gains[/b]\n` +
        `• Une victoire paie [b]le double de ta mise[/b] (ta mise te revient, plus un gain égal).\n` +
        `• Un [b]blackjack[/b] (un as et une carte de 10 sur les deux premières cartes) paie [b]3 pour 2[/b] : avec une mise de 10, tu reçois 25 points.\n` +
        `• En cas d'égalité, ta mise t'est rendue. Si le croupier a un blackjack et pas toi, la partie s'arrête tout de suite.\n\n` +
        `[b]Doubler et séparer[/b]\n` +
        `• [b]Doubler[/b] : sur tes deux premières cartes, tu mises une deuxième fois la même somme et tu reçois une seule carte de plus.\n` +
        `• [b]Séparer[/b] : avec deux cartes de même valeur, tu les joues comme deux mains, avec une mise chacune. Une seule séparation par partie ; un as séparé ne reçoit qu'une carte, et un 21 obtenu après séparation n'est pas un blackjack.\n` +
        `• Doubler et séparer demandent des points misables de plus.\n\n` +
        `[b]À savoir[/b]\n` +
        `• Les cartes sont tirées par le serveur dans un sabot de plusieurs jeux, jamais par ton navigateur, et la carte cachée du croupier ne t'est envoyée qu'à la fin.\n` +
        `• Une seule partie à la fois. Une partie abandonnée est jouée d'office après un moment : tu restes sur tes mains et le croupier joue.\n` +
        `• Les [b]points reçus par un don ne peuvent pas être misés[/b]. Il y a une limite de pertes par 24 heures et un gain maximal par partie. Gagner n'est jamais garanti.\n` +
        `• Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux. Ce sont des points du site, sans valeur en argent.\n\n` +
        `Voir aussi : [url=/wiki/guide-plus-haut-plus-bas]Jouer à Plus haut ou plus bas[/url], [url=/wiki/guide-machines-a-sous]Jouer aux machines à sous[/url].`,
    },
    {
      title: 'Jouer aux dés',
      slug: 'guide-des',
      keywords: 'dés, des, lancer, doubles, total, cote, jeu, jeux, mise, points, hasard',
      content:
        `Les [b]dés[/b] sont un jeu de hasard de la section [url=/jeux]Jeux[/url] : deux dés sont lancés et tu paries sur le résultat. Plus ton pari est rare, plus la cote est grande.\n\n` +
        `[b]Comment jouer[/b]\n` +
        `1. Choisis un pari : [b]Moins que[/b] un total, [b]Plus que[/b] un total, [b]Total exact[/b], ou [b]Doubles[/b] (les deux dés montrent le même chiffre). Sous le tapis, les totaux gagnants s'allument en vert.\n` +
        `2. Chaque pari affiche sa cote (par exemple ×2,28) et ses chances. Les paris rapides (Prudent, Équilibré, Audacieux, Gros lot) te donnent un point de départ.\n` +
        `3. Choisis ta mise (5 à 100 points) et clique sur [b]Lancer[/b]. Tu peux aussi jouer ton [b]lancer gratuit du jour[/b].\n` +
        `4. Si ton pari est gagnant, tu reçois ta mise multipliée par la cote ; sinon la mise est perdue.\n\n` +
        `[b]Les cotes[/b]\n` +
        `• Il y a 36 combinaisons possibles avec deux dés. Un total de 7 sort le plus souvent (6 combinaisons), un 2 ou un 12 presque jamais (1 combinaison) : la cote d'un total de 2 ou de 12 dépasse ×34.\n` +
        `• Les paris trop faciles, dont la cote serait sous ×1,10, ne sont pas proposés.\n\n` +
        `[b]À savoir[/b]\n` +
        `• Les dés sont lancés par le serveur, jamais par ton navigateur : l'animation ne fait que montrer le résultat. Gagner n'est jamais garanti.\n` +
        `• Les [b]points reçus par un don ne peuvent pas être misés[/b]. Il y a une limite de pertes par 24 heures et un gain maximal par lancer.\n` +
        `• La [b]remise de fidélité[/b] te rend chaque matin une part de tes pertes de la veille (tous les jeux contre la maison), avec une notification.\n` +
        `• Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux. Ce sont des points du site, sans valeur en argent.\n\n` +
        `Voir aussi : [url=/wiki/guide-blackjack]Jouer au blackjack[/url], [url=/wiki/guide-machines-a-sous]Jouer aux machines à sous[/url].`,
    },
    {
      title: 'Collectionner les cartes',
      slug: 'guide-cartes',
      keywords: 'cartes, cartes à collectionner, paquet, album, éclats, rare, légendaire, collection, jeux, gratuit',
      content:
        `Les [b]cartes à collectionner[/b] sont un jeu de la section [url=/jeux]Jeux[/url] : ouvre des paquets, retourne tes cartes et complète ton album. Il n'y a rien à miser : les paquets se gagnent.\n\n` +
        `[b]Comment obtenir des paquets[/b]\n` +
        `• [b]Un paquet gratuit par jour[/b] : clique sur « Réclamer le paquet du jour » (le compteur repart à minuit, heure de Montréal).\n` +
        `• Un [b]quiz du jour sans faute[/b], [b]sept jours de suite[/b] à la roue de la fortune et une [b]journée parfaite[/b] aux pronostics LNH rapportent chacun un paquet de plus.\n` +
        `• Les [b]défis[/b] (le bonus des trois défis du jour ou de la semaine) rapportent aussi des paquets.\n` +
        `• Les paquets ne s'achètent jamais avec des points.\n\n` +
        `[b]Ouvrir un paquet[/b]\n` +
        `1. Clique sur « Ouvrir un paquet », puis touche le paquet pour le déchirer.\n` +
        `2. Chaque paquet contient 3 cartes. Touche une carte pour la retourner, ou « Tout révéler ». La dernière carte est toujours au moins [b]rare[/b].\n` +
        `3. Les cartes sont tirées par le serveur, jamais par ton navigateur. Les chances de chaque rareté (commune, rare, épique, légendaire) sont affichées sur la page.\n` +
        `4. Une carte [b]légendaire[/b] est garantie au plus tard dans 30 paquets sans en avoir eu.\n\n` +
        `[b]L'album, les éclats et les récompenses[/b]\n` +
        `• L'album compte 4 séries : les équipes de la LNH (le Canadien est légendaire), le cinéma, la musique et Seeduction. Les cartes pas encore obtenues apparaissent en silhouette.\n` +
        `• Un [b]doublon[/b] devient des [b]éclats[/b] (5 pour une commune, jusqu'à 100 pour une légendaire). Avec assez d'éclats, tu peux [b]fabriquer[/b] une carte qui te manque : touche sa silhouette dans l'album.\n` +
        `• Compléter une série rapporte des points, une seule fois (400 pour les équipes de la LNH, 150 pour le cinéma et Seeduction, 100 pour la musique), et l'album entier 1 000 points de plus.\n` +
        `• Les cartes rares brillent : passe la souris dessus pour voir le reflet.\n\n` +
        `[b]À savoir[/b]\n` +
        `• Les cartes n'ont aucune valeur en argent et ne s'échangent pas : c'est une collection.\n` +
        `• Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux.\n\n` +
        `Voir aussi : [url=/wiki/guide-quiz-quotidien]Jouer au quiz quotidien[/url], [url=/wiki/guide-roue-de-la-fortune]Tourner la roue de la fortune[/url], [url=/wiki/guide-pronostics-lnh]Faire ses pronostics sur la LNH[/url].`,
    },
    {
      title: 'Les duels entre membres',
      slug: 'guide-duels',
      keywords: 'duels, duel, défier, adversaire, invitation, quiz, pronostics, défis, consolation, récompense, jeux, gratuit',
      content:
        `Un [b]duel[/b] est un défi amical entre deux membres sur une activité [b]gratuite[/b] : personne ne mise de points. Rendez-vous sur la page [url=/jeux/duels]Duels[/url] de la section Jeux.

` +
        `[b]Lancer un duel[/b]
` +
        `• Choisis un adversaire (tape son pseudo), une activité et une durée de 3 ou 7 jours, puis envoie l'invitation. Tu peux avoir quelques invitations en attente à la fois, et tu peux en annuler une tant qu'elle n'est pas acceptée.
` +
        `• Les activités possibles : le [b]quiz[/b] (qui répond juste au plus de questions), les [b]pronostics LNH[/b] (qui réussit le plus de pronostics) et les [b]défis[/b] (qui en réussit le plus).
` +
        `• Ton adversaire reçoit une notification ; il peut accepter ou refuser. Sans réponse, l'invitation expire après 2 jours.

` +
        `[b]Pendant le duel[/b]
` +
        `• Le duel commence [b]le lendemain[/b] de l'acceptation, pour que personne n'ait d'avance. Les scores se mettent à jour tout seuls pendant que vous jouez normalement : il n'y a rien de plus à faire.

` +
        `[b]À la fin[/b]
` +
        `• Le gagnant reçoit [b]20 points[/b]. Le perdant qui a joué reçoit [b]5 points de consolation[/b]. En cas d'égalité parfaite, chacun reçoit 10 points. Si personne n'a joué, il n'y a pas de points.
` +
        `• Les duels sont réglés automatiquement après la dernière journée (les pronostics attendent la fin des matchs).

` +
        `[b]À savoir[/b]
` +
        `• Pour éviter les échanges de points entre amis ou avec de faux comptes, un membre reçoit des points pour 3 duels par jour au maximum, et une même paire de membres n'est récompensée qu'une fois tous les 7 jours (le duel compte quand même dans tes victoires).
` +
        `• Les points sont ceux du site, sans valeur en argent. Tu peux te retirer des jeux à tout moment depuis la page Jeux.

` +
        `Voir aussi : [url=/wiki/guide-defis]Relever les défis[/url], [url=/wiki/guide-quiz-quotidien]Jouer au quiz quotidien[/url], [url=/wiki/guide-pronostics-lnh]Faire ses pronostics sur la LNH[/url], [url=/wiki/guide-classements]Les classements des jeux[/url].`,
    },
    {
      title: 'Les classements des jeux',
      slug: 'guide-classements',
      keywords: 'classements, classement, meilleurs, top, rang, quiz, pronostics, roue, défis, cartes, collectionneurs, jeux, gratuit',
      content:
        `La page [url=/jeux/classements]Classements[/url] (bouton « 🏆 Classements » sur la page Jeux) montre les meilleurs membres des jeux [b]gratuits[/b].

` +
        `[b]Les six classements[/b]
` +
        `• [b]Quiz : points de la semaine[/b] — les points gagnés au quiz quotidien, du lundi au dimanche.
` +
        `• [b]Quiz : jours de suite[/b] — la plus longue série de jours avec le quiz terminé en cours.
` +
        `• [b]Pronostics LNH[/b] — le nombre de bonnes prédictions de la semaine.
` +
        `• [b]Roue de la fortune : jours de suite[/b] — la série de jours où tu as tourné la roue.
` +
        `• [b]Défis réussis[/b] — les défis quotidiens et hebdomadaires réussis ces 30 derniers jours.
` +
        `• [b]Collectionneurs[/b] — le nombre de cartes différentes dans l'album.

` +
        `[b]Comment grimper[/b]
` +
        `• Fais le quiz chaque jour pour les points et la série, tourne la roue sans jamais sauter une journée, et fais tes pronostics avant le début des matchs.
` +
        `• Les défis et l'ouverture de paquets de cartes font monter les deux derniers classements.

` +
        `[b]À savoir[/b]
` +
        `• Chaque classement affiche le top 10 ; si tu n'y es pas, ton propre rang s'affiche en dessous. Ta ligne est surlignée quand tu y figures.
` +
        `• Une série de jours se garde si tu as joué aujourd'hui ou hier : joue aujourd'hui pour ne pas la perdre.
` +
        `• Aucun classement ne dépend de mises : ils ne comptent que les activités gratuites.

` +
        `Voir aussi : [url=/wiki/guide-defis]Relever les défis[/url], [url=/wiki/guide-quiz-quotidien]Jouer au quiz quotidien[/url], [url=/wiki/guide-cartes]Collectionner les cartes[/url].`,
    },
    {
      title: 'Relever les défis',
      slug: 'guide-defis',
      keywords: 'défis, défi quotidien, défi hebdomadaire, objectifs, bonus, série, récompenses, jeux, gratuit',
      content:
        `Les [b]défis[/b] sont de petits objectifs de la section [url=/jeux]Jeux[/url] : chaque défi réussi rapporte des points, et les réussir tous rapporte un bonus.\n\n` +
        `[b]Comment ça marche[/b]\n` +
        `• Chaque jour, tous les membres ont les [b]mêmes trois défis du jour[/b] : un facile, un moyen et un difficile. Ils changent à minuit, heure de Montréal.\n` +
        `• Chaque semaine (du lundi au dimanche), trois [b]défis de la semaine[/b] plus longs et mieux récompensés.\n` +
        `• Ta progression s'affiche sur la page des défis et se met à jour toute seule pendant que tu joues. Le bouton « Y aller » t'amène au bon jeu.\n\n` +
        `[b]Les récompenses[/b]\n` +
        `• Un défi réussi rapporte des [b]points[/b] tout de suite (de 5 à 25 points pour un défi du jour, de 25 à 70 pour un défi de la semaine), et parfois un paquet de cartes.\n` +
        `• Réussir les [b]trois défis du jour[/b] rapporte un bonus de 15 points et un [b]paquet de cartes[/b] ; les trois défis de la semaine, 60 points et 2 paquets.\n` +
        `• Chaque jour où tu réussis tous tes défis allonge ta [b]série[/b] 🔥.\n\n` +
        `[b]Ce qui compte[/b]\n` +
        `• Les défis portent sur des [b]activités gratuites[/b] : la roue de la fortune, le quiz quotidien, les pronostics LNH, les cartes à collectionner et les [b]parties gratuites du jour[/b] (machines à sous, Plus haut ou plus bas, blackjack, dés).\n` +
        `• Aucun défi ne te demande de miser des points, et les parties payantes ne comptent pas.\n` +
        `• « Jeux différents » compte les jeux que tu as essayés dans la période.\n\n` +
        `[b]À savoir[/b]\n` +
        `• Chaque défi n'est payé qu'une fois. Les récompenses sont des points du site, sans valeur en argent.\n` +
        `• Tu peux te retirer des jeux à tout moment avec « Me retirer des jeux » sur la page Jeux.\n\n` +
        `Voir aussi : [url=/wiki/guide-cartes]Collectionner les cartes[/url], [url=/wiki/guide-quiz-quotidien]Jouer au quiz quotidien[/url], [url=/wiki/guide-roue-de-la-fortune]Tourner la roue de la fortune[/url].`,
    },
    {
      title: 'Faire revivre un torrent mort (Réanimation)',
      slug: 'guide-reanimation',
      keywords: 'réanimation, torrent mort, 0 seeder, reseed, relancer, récompense, demander un reseed, je le relance',
      isFaq: true,
      content:
        `Un torrent sans seeder ne peut plus être téléchargé. En le relançant, tu rends service à tout le monde — et tu gagnes des points.\n\n` +
        `[b]Quand un torrent est-il « mort » ?[/b]\n` +
        `Quand il reste à 0 seeder pendant 48 heures (un court délai de grâce évite les fausses alertes).\n\n` +
        `[b]Étape 1 : trouver quoi relancer[/b]\n` +
        `Ouvre la page [b]Réanimation[/b] (menu). La pastille rouge indique combien de torrents sans seeder [b]tu[/b] as déjà téléchargés : tu en as peut-être encore les fichiers. Les lignes avec un cadre vert sont ceux que tu as téléchargés. Tu peux trier (plus téléchargés, morts depuis longtemps, plus gros, meilleure récompense), chercher, filtrer par catégorie.\n\n` +
        `[b]Étape 2 : relancer[/b]\n` +
        `1. Clique sur [b]« ⬇ Je le relance »[/b] : le .torrent est téléchargé.\n` +
        `2. Ouvre-le dans ton client en pointant vers le dossier où sont tes fichiers (si tu les as encore). Le client vérifie puis seede.\n` +
        `3. Laisse seeder : la récompense est confirmée quand un [b]autre membre finit de le télécharger[/b] grâce à toi (ou, à défaut, quand tu tiens le seed 72 heures).\n\n` +
        `[b]Étape 3 : ou demander de l'aide[/b]\n` +
        `Tu n'as plus les fichiers ? Le bouton [b]« 🔁 Demander un reseed »[/b] prévient (une fois par semaine par torrent) tous ceux qui l'ont déjà téléchargé.\n\n` +
        `[b]Combien ça rapporte ?[/b]\n` +
        `Un montant de points affiché sur chaque ligne, selon la taille et le temps passé mort (avec un plafond). Pas de récompense si tu seedais déjà le torrent juste avant sa mort. La page affiche aussi les [b]réanimateurs du mois[/b].\n\n` +
        `Référence : [url=/wiki/torrents-morts-et-reseed]Torrents morts et récompense de reseed[/url]. Utiliser les points : [url=/wiki/guide-points-bonus]Points bonus[/url].`,
    },
    {
      title: 'Faire une demande (bounty)',
      slug: 'guide-demandes',
      keywords: 'demande, requête, bounty, récompense, contenu manquant, épisode manquant, saison, faire une demande',
      content:
        `Tu cherches un film, une série, un album ou un logiciel qui n'est pas sur Seeduction ? Fais une demande : les membres peuvent y mettre des points bonus en récompense, et celui qui la remplit les gagne.\n\n` +
        `[b]Étape 1 : vérifier que ce n'est pas déjà là[/b]\n` +
        `Cherche dans [url=/browse]Parcourir[/url] (essaie un seul mot, sans l'année) : [url=/wiki/guide-trouver]Trouver ce que tu cherches[/url].\n\n` +
        `[b]Étape 2 : publier la demande[/b]\n` +
        `Ouvre la page [b]Demandes[/b] (menu) et crée une demande : titre précis (avec l'année), catégorie, et si possible la langue ou la qualité souhaitée. Tu peux y ajouter des points bonus de ta poche pour la rendre attractive (si ton profil famille t'y autorise).\n\n` +
        `[b]Raccourci : les épisodes ou saisons manquants[/b]\n` +
        `Dans la vue [b]Groupé[/b] d'une série, un lien [b]« faire une demande »[/b] apparaît à côté de chaque épisode manquant (la demande est pré-remplie, par exemple « Série S13E05 »), et pour une saison incomplète pour demander la saison complète.\n\n` +
        `[b]Étape 3 : suivre et remercier[/b]\n` +
        `Tu retrouves tes demandes dans [b]Mes demandes[/b]. Quand quelqu'un envoie le torrent et le lie à ta demande, tu es prévenu : n'oublie pas de le remercier avec un 👍.\n\n` +
        `[b]Remplir une demande (pour gagner les points)[/b]\n` +
        `Envoie le torrent demandé ([url=/wiki/guide-envoyer-premier-torrent]Envoyer ton premier torrent[/url]) puis lie-le à la demande : la récompense te revient.\n\n` +
        `[b]Comblée automatiquement par le système[/b]\n` +
        `Tu as envoyé une release sans voir qu'une demande l'attendait ? Pas de souci : quand ta release est approuvée, le site la compare aux demandes ouvertes (même titre, même épisode, et l'année, la langue ou la qualité si la demande les précisait). En cas de correspondance, la demande est [b]marquée comme comblée automatiquement[/b], la récompense te revient, et le demandeur comme toi êtes prévenus. En cas de doute, la demande reste ouverte : tu peux toujours la lier toi-même.\n\n` +
        `Les demandes d'épisode manquant faites depuis [url=/wiki/guide-cinema]Seeduction TV[/url] fonctionnent de la même façon, sans langue ni qualité imposées.\n\n` +
        `Référence : [url=/wiki/demandes]Demandes (bounties)[/url].`,
    },
    {
      title: 'Installer Seeduction TV : télé, box, téléphone',
      slug: 'guide-installer-sdtv',
      keywords: 'installer, installation, tutoriel, downloader, code, 3052561, apk, sources inconnues, fire tv, android tv, google tv, box, clé usb, seeduction tv, sdtv, mise à jour',
      content:
        `Seeduction TV n'est pas sur le Play Store : on l'installe soi-même, une seule fois. Choisis la méthode qui correspond à ton appareil. L'accès au catalogue est réservé aux donateurs, aux membres fondateurs et aux uploaders ([url=/wiki/guide-cinema]Seeduction TV[/url]).\n\n` +
        `[b]Télé, box ou clé Fire TV : avec l'application Downloader[/b]\n` +
        `Code à saisir : [b]3052561[/b]\n` +
        `1. Sur la télé, installe [b]Downloader[/b] (par AFTVnews) depuis le magasin d'applications : Play Store sur Android TV et Google TV, Appstore sur Fire TV.\n` +
        `2. Autorise Downloader à installer des applications.\n` +
        `• Android TV / Google TV : Paramètres > Applications > Sécurité et restrictions > Sources inconnues, active Downloader.\n` +
        `• Fire TV : Paramètres > Ma Fire TV > Options pour les développeurs > Installer des applications inconnues > Downloader. Si les options pour les développeurs n'apparaissent pas : Ma Fire TV > À propos, puis appuie sept fois sur le nom de l'appareil.\n` +
        `3. Ouvre Downloader, clique dans la case de saisie de l'accueil, tape [b]3052561[/b] puis « Go ».\n` +
        `4. Le fichier se télécharge : choisis [b]Installer[/b], puis « Terminé ». Tu peux ensuite supprimer le fichier pour libérer de la place.\n` +
        `5. Ouvre Seeduction TV : un QR code s'affiche. Scanne-le avec ton téléphone, ou va sur [url=/tv]la page de connexion de la télé[/url] et saisis le code affiché.\n\n` +
        `[b]Téléphone ou tablette Android[/b]\n` +
        `1. Sur l'appareil, ouvre la page [url=/player]Seeduction TV[/url] et télécharge l'application (.apk).\n` +
        `2. Ouvre le fichier depuis les notifications ou le dossier « Téléchargements ».\n` +
        `3. Autorise l'installation depuis ton navigateur (« Sources inconnues ») ; si Play Protect avertit, choisis « Installer quand même ».\n` +
        `4. Connecte-toi avec ton identifiant (ou courriel) et ton mot de passe, ou avec un code d'association généré sur la page de l'application.\n\n` +
        `[b]Par clé USB[/b]\n` +
        `Télécharge le fichier .apk sur un ordinateur, copie-le sur une clé, branche-la sur la télé ou la box, puis ouvre le fichier avec un gestionnaire de fichiers (autorise-le à installer des applications).\n\n` +
        `[b]Mettre à jour[/b]\n` +
        `Depuis la version 1.7.11, l'application vérifie [b]à chaque démarrage[/b] s'il existe une version plus récente. Si oui, elle la télécharge (sur données mobiles, elle demande d'abord) puis ouvre l'installation : choisis [b]Mettre à jour[/b]. La toute première fois, Android demande aussi d'autoriser Seeduction TV à installer des applications (sur une télé, une liste s'ouvre : active Seeduction TV, puis reviens avec la touche Retour). « Plus tard » repousse au prochain démarrage.\n` +
        `Aussi : Paramètres > Rechercher une mise à jour. Si ton appareil refuse, ou si tu as une version plus ancienne que la 1.7.11, refais la méthode Downloader : la nouvelle version s'installe par-dessus, sans rien perdre.\n\n` +
        `[b]En cas de problème[/b]\n` +
        `• « Application non installée » : libère de l'espace, et vérifie qu'il s'agit d'un appareil Android (une télé Samsung ou LG sans Android ne peut pas l'installer : ajoute une box ou une clé Android).\n` +
        `• « Source inconnue bloquée » : l'autorisation doit être donnée à l'application qui installe (Downloader, le navigateur ou le gestionnaire de fichiers).\n` +
        `• Le code Downloader ne mène nulle part : vérifie les sept chiffres, puis la connexion Internet de la télé. Sinon, écris au [url=/support]Support[/url].`,
    },
    {
      title: 'La radio dans Seeduction TV',
      slug: 'guide-radio',
      keywords: 'radio, radios, stations, fm, am, internet, québec, musique, écouter, favoris, fréquence, indicatif, genres, pays, écran éteint, arrière-plan, chanson, ce qui joue, titre, artiste, émission, égaliseur, equalizer, spectre, visualisation',
      content:
        `La radio dans Seeduction TV\n` +
        `L'onglet [b]Radios[/b] de [url=/wiki/guide-cinema]Seeduction TV[/url] donne les stations du monde entier, le Québec d'abord. Les [url=/wiki/guide-balados]balados[/url] ont leur propre onglet. Avant la version 1.27, les radios sont dans l'onglet « Radio » ou « Audio ».\n` +
        `\n` +
        `[b]Les stations près de chez toi[/b]\n` +
        `Le bouton [b]📍 Ma ville[/b] (version 1.30) sert à choisir ta ville. Les stations les plus proches passent alors en premier : les antennes FM et AM avant les radios Internet, puis les plus écoutées. Au-delà de 200 km, ou quand le lieu d'une station n'est pas connu, ta province vient d'abord. Ta ville reste sur ton appareil : aucun GPS ni permission n'est demandé.\n` +
        `\n` +
        `[b]Trouver une station[/b]\n` +
        `• [b]Le lieu[/b] : Québec, tout le Canada, une province, le monde entier ou un pays.\n` +
        `• [b]FM, AM ou Internet[/b] : les trois boutons filtrent la liste. Une station dont la fréquence n'est pas connue est rangée sous « Internet ».\n` +
        `• [b]Genre[/b] : pop, rock, classique, jazz, country, nouvelles, sports…\n` +
        `• [b]Recherche[/b] : un nom, une ville, un indicatif (CKOI) ou une fréquence (96,9). Elle porte sur le monde entier.\n` +
        `• [b]Les nombres[/b] (version 1.31) : le total trouvé est affiché, et chaque bouton ou choix dit combien de stations il contient.\n` +
        `\n` +
        `[b]Écouter[/b]\n` +
        `• [b]Un appui[/b] sur une station la fait jouer ; la barre « à l'écoute » permet de mettre en pause ou d'arrêter. Elle reste affichée pendant que tu parcours les autres sections.\n` +
        `• [b]La radio continue[/b] quand tu quittes l'application ou éteins l'écran, avec une notification (pause, arrêter). Elle se tait dès qu'une vidéo démarre.\n` +
        `• [b]Favoris[/b] : un appui long sur une station (ou l'étoile de la barre) la garde dans « ★ Favoris ». Chaque profil a les siens.\n` +
        `\n` +
        `[b]Ce qui joue (version 1.31)[/b]\n` +
        `• La barre, la notification et la montre ou la voiture affichent [b]la chanson et l'artiste[/b] quand la station les publie. Sinon, le nom de l'émission quand il est connu.\n` +
        `• Les [b]dernières chansons[/b] sont dans « Lecture en cours » (touche le titre dans la barre, ou le bouton ≋).\n` +
        `• Toutes les stations ne publient pas ces informations, surtout les radios parlées : dans ce cas, la ville et le genre restent affichés.\n` +
        `\n` +
        `[b]Spectre et égaliseur (version 1.31)[/b]\n` +
        `• Dans « Lecture en cours » : six effets de spectre (barres, miroir, cercle, vague, DEL, oscillo) ; un appui sur le dessin passe au suivant.\n` +
        `• [b]Égaliseur[/b] : les préréglages de VLC ou dix bandes à ton goût. Il vaut pour la radio et les balados audio.\n` +
        `• Pour dessiner le spectre, Android demande l'autorisation « micro ». L'application ne lit que son propre son : rien n'est enregistré ni envoyé. Tu peux refuser, tout le reste fonctionne.\n` +
        `\n` +
        `[b]Bon à savoir[/b]\n` +
        `• Les stations viennent d'une base communautaire ; au Canada, les fréquences viennent de la base officielle du gouvernement. La liste se met à jour chaque lundi.\n` +
        `• Une station peut être muette ou mal décrite : dis-le au [url=/support]Support[/url], l'équipe peut la corriger.\n` +
        `• Le son vient [b]directement de la station[/b], qui voit donc l'adresse IP de ton appareil, comme avec n'importe quelle radio en ligne.\n` +
        `• La radio a les mêmes accès que le reste de Seeduction TV. Elle n'est pas offerte sur un profil « enfant seulement ».`,
    },
    {
      title: 'Les balados dans Seeduction TV',
      slug: 'guide-balados',
      keywords: 'balado, balados, podcast, podcasts, baladodiffusion, épisode, épisodes, émission, québec, favoris, reprendre, écran éteint, arrière-plan, vidéo, audio',
      content:
        `Les balados dans Seeduction TV\n` +
        `L'onglet [b]Balados[/b] de [url=/wiki/guide-cinema]Seeduction TV[/url] donne les balados audio et vidéo, ceux du Québec d'abord. Il faut la version 1.26 de l'application ou plus récente (avant la 1.27, les balados sont dans l'onglet « Audio »).\n` +
        `\n` +
        `[b]Trouver un balado[/b]\n` +
        `• [b]Québec, Tous, ★ Favoris, ★ Épisodes, ▶ Reprendre[/b] : ces boutons choisissent la liste.\n` +
        `• [b]Catégorie[/b] (actualités, humour, histoire, sports…) et [b]Audio ou vidéo[/b].\n` +
        `• [b]Les nombres[/b] (version 1.31) : le total trouvé est affiché, et chaque liste, catégorie ou choix dit combien il en contient.\n` +
        `• [b]Recherche[/b] : un titre, un producteur ou un sujet. S'il n'est pas au répertoire, le bouton « Chercher partout » fouille les balados du monde entier.\n` +
        `\n` +
        `[b]Écouter[/b]\n` +
        `• [b]Un appui[/b] sur un balado montre ses épisodes, les plus récents en haut ; un appui sur un épisode le fait jouer.\n` +
        `• [b]La barre « à l'écoute »[/b] reste affichée pendant que tu parcours les autres sections : pause, recul, avance ou arrêt sans revenir aux balados.\n` +
        `• [b]L'écoute continue[/b] quand tu quittes l'application ou éteins l'écran, avec une notification (reculer de 15 secondes, pause, avancer de 30, arrêter).\n` +
        `• [b]Spectre et égaliseur[/b] (version 1.31) : le bouton ≋ de la barre, comme pour la [url=/wiki/guide-radio]radio[/url].\n` +
        `• [b]Les balados filmés[/b] jouent en plein écran. À la télécommande : OK met en pause, les flèches reculent ou avancent.\n` +
        `• [b]Reprise[/b] : chaque profil retrouve l'épisode où il l'a laissé. Dans « ▶ Reprendre », un appui long retire un épisode.\n` +
        `• [b]Balados favoris[/b] : un appui long sur un balado le garde dans « ★ Favoris » (ou l'en retire), comme pour les stations. Le bouton « Favori » de sa page fait la même chose.\n` +
        `• [b]Épisodes favoris[/b] : touche ☆ à côté d'un épisode (ou appui long dans la page du balado). Tu les retrouves dans « ★ Épisodes ».\n` +
        `• [b]🏆 Palmarès[/b] : les plus populaires par pays et par genre (True crime, humour, sports…), relus chaque semaine. « Québec » réunit les balados d'ici du palmarès canadien et ceux que les membres écoutent (version 1.29).\n` +
        `• [b]Sur l'accueil[/b] : « Continuer à écouter », « Pour toi » (avec la raison) et « Populaires au Québec ».\n` +
        `• [b]Enchaînement[/b] : à la fin d'un épisode, le suivant plus récent non écouté démarre, puis on redescend vers les plus vieux. La page d'un balado permet d'inverser l'ordre ; Réglages permet de tout couper.\n` +
        `\n` +
        `[b]Écouter sans connexion[/b]\n` +
        `• [b]⬇ à côté d'un épisode[/b] le télécharge sur l'appareil (version 1.28). Le bouton montre l'avancement ; un appui pendant le transfert l'annule.\n` +
        `• [b]⬇ Téléchargés[/b] donne tes épisodes, même sans Internet, avec la place qu'ils prennent. ✓ ou un appui long les efface.\n` +
        `• La position prise hors ligne est envoyée au site à la prochaine connexion. Avec un compte famille, il faut être en ligne pour choisir le profil au démarrage.\n` +
        `\n` +
        `[b]Bon à savoir[/b]\n` +
        `• Les balados sont repérés dans le répertoire ouvert Podcast Index et dans celui d'Apple ; les nouveaux épisodes sont relevés chaque nuit.\n` +
        `• Le repérage des balados québécois n'est pas parfait : s'il en manque un, ou s'il y en a un de trop, dis-le au [url=/support]Support[/url].\n` +
        `• Le son et la vidéo viennent [b]directement de l'éditeur du balado[/b], qui voit donc l'adresse IP de ton appareil, comme avec n'importe quelle application de balados.\n` +
        `• Les balados ont les mêmes accès que le reste de Seeduction TV. Ils ne sont pas offerts sur un profil « enfant seulement ».`,
    },
    {
      title: 'La musique dans Seeduction TV',
      slug: 'guide-musique',
      keywords: 'musique, album, albums, chanson, chansons, pistes, artiste, mp3, flac, écouter, lecteur audio, au hasard, répéter, spectre, égaliseur, torrents de musique, seeduction tv',
      content:
        `La musique dans Seeduction TV\n` +
        `L'onglet [b]Musique[/b] de [url=/wiki/guide-cinema]Seeduction TV[/url] fait écouter les albums des torrents de musique du site, sans passer par un autre logiciel. Il faut la version 1.32 de l'application ou plus récente.\n` +
        `\n` +
        `[b]Trouver un album[/b]\n` +
        `• [b]Recherche[/b] : un artiste, un album ou le titre d'une chanson.\n` +
        `• [b]Catégories[/b], [b]Genre[/b] et tri ([b]Ajouts récents, Populaires, Artiste A–Z[/b]), avec le nombre d'albums pour chaque choix.\n` +
        `• Seuls les albums qui ont au moins un partageur et des fichiers audio sont montrés. Un album envoyé en archive (.zip, .rar) n'apparaît donc pas. Un nouvel envoi peut prendre une dizaine de minutes à paraître.\n` +
        `\n` +
        `[b]Écouter[/b]\n` +
        `• Un appui sur un album montre ses pistes : [b]Écouter[/b], [b]Au hasard[/b], ou touche une piste.\n` +
        `• La piste est téléchargée par torrent puis jouée ; la suivante est préparée d'avance. Avec peu de partageurs, le début peut prendre un moment.\n` +
        `• L'écoute continue quand tu quittes l'application ou éteins l'écran, avec une notification (piste précédente, pause, suivante, arrêter).\n` +
        `• Le bouton ≋ de la barre « à l'écoute » ouvre la lecture en cours : position, au hasard, répéter, spectre et égaliseur.\n` +
        `\n` +
        `[b]Ratio et partage[/b]\n` +
        `• Comme pour les films, ce que l'application télécharge pour l'écoute n'est [b]pas compté[/b] dans ton ratio, et il n'y a pas d'obligation de partage.\n` +
        `• Les pistes écoutées restent sur l'appareil et continuent d'être partagées. « Mes téléchargements » les regroupe par album : arrêter ou supprimer agit sur tout l'album. S'il manque de place, les plus anciens fichiers sont effacés.\n` +
        `• La musique a les mêmes accès que le reste de Seeduction TV. Elle n'est pas offerte sur un profil « enfant seulement ».`,
    },
    {
      title: 'Seeduction TV (SDTV) : films et séries sur Android et télé',
      slug: 'guide-cinema',
      supersedes: ['guide-lecteur', 'installer-le-lecteur', 'fonctionnement-du-lecteur'],
      keywords: 'seeduction tv, sdtv, application, android, télé, box, netflix, appareils, télécommande, statistiques, notes, étoiles, casting, bande-annonce, épisode manquant, catalogue, vidéo à la demande, donateur, fondateur, uploader, ratio, seeders, connexion, qr code, lecteur, sous-titres, audio, vitesse, épisode suivant, top 10, sagas, genres',
      content:
        `Seeduction TV (SDTV) : films et séries sur Android et télé\n` +
        `[b]Seeduction TV[/b] (« SDTV » pour faire court) est une seule application, façon Netflix, pour regarder les films et les séries de Seeduction sur téléphone, tablette, télé et box Android. Le lecteur est intégré à l'application. Tu ouvres, tu choisis une affiche, ça se lit.\n` +
        `\n` +
        `[b]Qui y a accès ?[/b]\n` +
        `• Les [b]donateurs[/b] (tant que leur soutien est actif), les [b]membres fondateurs[/b] et les [b]uploaders[/b], ainsi que l'équipe.\n` +
        `• Les autres membres voient sur la page [url=/player]Seeduction TV[/url] que l'accès est réservé, avec un lien pour [url=/soutenir]soutenir le site[/url]. Si un don arrive à son terme, l'accès se ferme tout seul.\n` +
        `• Pendant chaque [b]freeleech de tout le site[/b], et pendant les [b]événements[/b] où l'équipe l'a choisi (Admin > Événements), Seeduction TV est [b]ouvert à tous les membres[/b], avec la date de fin affichée.\n` +
        `• [b]Exception[/b] : un membre dont les téléchargements sont bloqués (ratio sous le minimum, ou trop de hit & run) n'y a pas droit, même pendant un freeleech. La page [url=/player]Seeduction TV[/url] lui dit pourquoi ; une fois la situation réglée, l'accès s'ouvre.\n` +
        `• À la fin, un [b]délai de 4 heures[/b] permet de finir ce qui était commencé (non compté dans le ratio), sans lancer de nouveau titre.\n` +
        `• L'application [b]prévient[/b] (version 1.13.0 ou plus) : une notification dit que Seeduction TV est ouvert et jusqu'à quand, puis un rappel dans les dernières heures. Elle reprend aussi ta session, sans rien retaper. Il faut s'y être déjà connecté une fois sur l'appareil (session de moins de 60 jours) ; « Déconnecter » coupe ces avis, tout comme Paramètres > Accès libre. Android peut retarder la notification de quelques heures, et beaucoup de télés ne montrent pas les notifications.\n` +
        `\n` +
        `[b]Lancer un titre depuis le site[/b]\n` +
        `• Seeduction TV est un service de [b]vidéo à la demande (VOD) basé sur BitTorrent[/b] : chaque titre se lit directement depuis les membres qui le partagent. Le contrôle se fait [b]sur l'appareil[/b] et [b]depuis le site[/b].\n` +
        `• Sur la fiche d'un film ou d'une série, le bouton [b]📺 Jouer dans Seeduction TV[/b] lance le titre sur un appareil de ton compte en ligne : depuis la version 1.7.12, il le reste même quand l'application est fermée (voir « Toujours joignable » plus bas). Un seul appareil en ligne : la lecture y démarre tout de suite ; plusieurs : une fenêtre te laisse [b]choisir l'appareil[/b] ; une saison complète : tu choisis d'abord l'épisode.\n` +
        `• Sur [b]Mon espace Seeduction TV[/b], chaque appareil a un [b]📍 emplacement[/b] (Salon, Chambre, Cuisine, Bureau… ou le tien) : il s'affiche avec le nom de l'appareil partout où il est cité (choix de l'appareil, « Continuer à regarder », accueil), pratique quand ta télé est dans le salon et une autre dans la chambre. Dans « Continuer à regarder », une lecture en pause est indiquée [b]« Lecture en pause »[/b], avec l'appareil.\n` +
        `• La page [url=/stats]Statistiques[/url] a un onglet [b]📺 Seeduction TV[/b] : personnes qui regardent en ce moment, lectures en cours et en pause, appareils connectés, membres qui l'utilisent (24 h, 7 j, 30 j), heures regardées, titres les plus regardés de la semaine, appareils par type et versions installées (que des totaux, jamais de noms). L'administration (Vue d'ensemble) montre les mêmes chiffres avec ceux des membres, des torrents, du réseau (seeders, leechers) et de l'activité.\n` +
        `• Pendant la lecture, [b]« Passer l'intro »[/b] et [b]« Passer le générique »[/b] apparaissent au bon moment, en bas à droite (sur télécommande, [b]OK[/b] les déclenche). Les repères viennent des [b]chapitres du fichier[/b] quand il en a, sinon de [b]TheIntroDB[/b], une base communautaire ; le site les garde ensuite dans sa propre base, donc TheIntroDB n'est interrogé que pour un titre jamais vu. Sans repère sûr, aucun bouton n'est proposé : mieux vaut ne rien montrer que sauter au mauvais endroit. À la fin d'un épisode, « Passer le générique » enchaîne sur l'épisode suivant ; à la fin d'un film, il ferme le lecteur.\n` +
        `• La fiche d'un titre propose sa [b]bande-annonce[/b] : celle de la version choisie, sinon celle d'une autre version du même titre, sinon elle est cherchée tout de suite sur TMDB (français, anglais, puis d'autres langues).\n` +
        `• Si l'application n'est pas encore installée, ou si aucun appareil n'est en ligne, la fenêtre explique ce qu'est Seeduction TV, qui peut en profiter et comment l'installer.\n` +
        `\n` +
        `[b]Pas de ratio à gérer pour celui qui regarde[/b]\n` +
        `• Ce que tu télécharges pendant une lecture n'est [b]pas compté[/b] dans ton ratio, et aucune obligation de partage ni « hit & run » n'en naît.\n` +
        `• Seuls ceux qui [b]seedent[/b] comptent : leur envoi est compté comme d'habitude. Plus un titre est seedé, mieux il démarre : pense à garder tes torrents en seed.\n` +
        `\n` +
        `[b]Quand la lecture bloque[/b] (version 1.15.0 ou plus)\n` +
        `• Si la vidéo n’avance plus alors qu’il en manque une partie, l’application cherche pourquoi et le dit en mots simples : [b]connexion Internet coupée[/b], [b]Seeduction ne répond pas[/b], [b]version retirée[/b], [b]plus personne ne la partage[/b], [b]ta connexion est trop lente[/b] pour cette qualité, ou [b]les partageurs ne répondent pas[/b] (cela peut venir d’eux ou de ton réseau).\n` +
        `• Quand la panne vient du partage (plus personne, ou un seul partageur que ton appareil n’arrive pas à joindre), [b]l’uploader est averti automatiquement[/b] et ceux qui ont déjà téléchargé le torrent reçoivent une demande de reseed (version 1.18.24 ou plus). Un seul envoi par torrent et par jour ; ton nom n’est pas transmis.\n` +
        `• Quand une autre version du même film ou épisode existe, un bouton propose de [b]continuer au même moment[/b] (ta langue d’abord, ou une version plus légère si ta connexion est lente). La qualité et la taille peuvent différer ; sur une version longue ou montée autrement, la position est approximative et l’application le dit. Rien ne change sans que tu le choisisses.\n` +
        `• La position suit aussi quand tu reviens plus tard : une version que personne ne partage plus laisse sa place à la plus proche, au même moment.\n` +
        `• [b]Sans le site[/b] : un film ou un épisode complet sur l’appareil se lit quand même, sans seeders. Si Seeduction ne répond pas, l’accueil montre [b]Disponible sur cet appareil[/b] (pas sur un profil enfant, ni la section XXX ; un compte famille doit d’abord avoir choisi son profil, ce qui demande le site). Une version retirée du site est supprimée de l’appareil, avec un message.\n` +
        `• [b]Après une coupure[/b] (version 1.15.1 ou plus) : si la lecture s’arrête parce qu’une partie du film n’est pas arrivée, elle repart [b]toute seule au même moment[/b] dès que les données reviennent (trois fois au plus).\n` +
        `\n` +
        `[b]Installer et se connecter[/b]\n` +
        `1. Télécharge l'application sur la page [url=/player]Seeduction TV[/url] et installe-la (autorise les « sources inconnues » : elle n'est pas sur le Play Store). Sur une télé ou une box, l'application [b]Downloader[/b] avec le code [b]3052561[/b] est la plus simple : [url=/wiki/guide-installer-sdtv]le tutoriel pas à pas[/url].\n` +
        `2. Ouvre Seeduction et connecte-toi avec ton [b]identifiant (ou courriel) et ton mot de passe[/b]. Un compte avec double authentification demande le code à 6 chiffres ; un compte famille demande le profil (et son NIP s'il en a un).\n` +
        `3. Pas envie de taper ? Sur la page de l'application, [b]Connecter l'application[/b] affiche un code de 8 caractères à saisir dans l'application (« Se connecter avec un code »), valable 5 minutes.\n` +
        `\n` +
        `[b]Dans l'application[/b]\n` +
        `• Les onglets : [b]Accueil[/b], [b]Films[/b], [b]Séries[/b] et [b]Recherche[/b] (et [b]XXX[/b] si tu as activé le contenu pour adultes, voir plus bas). En haut à droite : ton [b]statut[/b] (VIP Donateur avec sa date de fin, ou Uploader, Membre fondateur…, sans expiration) et ton [b]avatar[/b] du site (ton initiale si tu n'en as pas), qui ouvre les [b]Paramètres[/b].\n` +
        `• [b]Ma liste[/b] : sur la fiche d'un titre, « + Ma liste » le garde sur l'accueil. Ce sont les mêmes [url=/favorites]favoris[/url] que sur le site.\n` +
        `• Sur télé, la grande image du haut suit l'affiche sélectionnée : son décor, son année, ses genres et son résumé.\n` +
        `• [b]Remonter en haut[/b] (version 1.16.0 ou plus) : après un long défilement, la touche [b]Retour[/b] (ou [b]Menu[/b]) remonte d'un coup tout en haut et met la sélection sur le menu ; un deuxième Retour revient à l'Accueil. Les listes « Tout voir » font de même. Au doigt, une pastille [b]Haut[/b] apparaît.\n` +
        `• [b]Quitter[/b] : à l'Accueil, Retour demande « Quitter Seeduction TV ? » ([b]Rester[/b] est sélectionné d'avance), pour qu'un Retour de trop ne ferme pas l'application.\n` +
        `\n` +
        `[b]Passer les débuts et les génériques[/b] (version 1.16.0 ou plus pour les deux derniers points)\n` +
        `• Quand l'intro ou le générique est connu (chapitres du fichier, sinon repères de la base communautaire TheIntroDB gardés sur Seeduction), le bouton [b]Passer l'intro[/b] ou [b]Passer le générique[/b] apparaît ; sur télé, OK le déclenche.\n` +
        `• Quand aucun repère d'intro n'est connu, les premières minutes d'un film ou d'un épisode long proposent [b]Avancer de 90 s[/b] avec les commandes (sur télé : OK, puis flèche haut).\n` +
        `• Dans les [b]Paramètres > Intros[/b], [b]Passer automatiquement[/b] saute l'intro toute seule, une fois par lecture, quand elle est connue. Les génériques de fin restent à toi.\n` +
        `\n` +
        `[b]Et maintenant ?[/b] (version 1.16.0 ou plus)\n` +
        `• À la fin d'un film (ou du dernier épisode d'une série), un écran propose jusqu'à quatre titres proches de ce que tu viens de regarder, avec la raison de chacun (« Même saga que… », « Réalisé par… », « Comme … · genre »). Seulement ce que ton profil a le droit de voir ; rien depuis la section XXX, et rien du tout quand aucun titre ne ressemble vraiment.\n` +
        `\n` +
        `[b]Profils de la famille : « Qui regarde ? »[/b]\n` +
        `• Si le [url=/wiki/guide-compte-famille]compte famille[/url] est activé, l'application demande [b]qui regarde[/b] à son ouverture (et après 30 minutes loin d'elle). Chaque profil garde ses [b]lectures en cours[/b] et ses favoris. Pour en changer : Paramètres > Changer de profil.\n` +
        `• Tout se règle [b]sur le site[/b], page Famille : les profils, leur NIP (facultatif) et la case [b]contenu pour enfants seulement[/b].\n` +
        `\n` +
        `[b]Enfants[/b]\n` +
        `• L'onglet [b]Enfants[/b] réunit les films et séries [b]familiaux ou jeunesse[/b], sans horreur ni thriller, dont la cote d'âge ne dit pas 13 ans ou plus.\n` +
        `• Un profil [b]contenu pour enfants seulement[/b] ne voit que cela, partout : accueil, films, séries, recherche. Pas de XXX, de Hockey, de « Mes téléchargements » ni de lien lancé depuis le site, et pas de déconnexion.\n` +
        `• La [b]cote d'âge[/b] (G, 8+, 13+…) est affichée sur les fiches, dans l'application et sur le site. Un titre dont la cote n'a pas encore été demandée n'est pas montré aux enfants : la section se remplit dans les heures qui suivent.\n` +
        `• Cette limite vaut dans Seeduction TV. Sur le site, un profil garde les droits cochés sur la page Famille.\n` +
        `\n` +
        `[b]La section XXX (contenu pour adultes)[/b]\n` +
        `• Elle n'apparaît que si le contenu pour adultes est activé dans ton compte ([b]Profil > Compte[/b] sur le site ; un profil famille doit aussi en avoir le droit). Sinon, rien n'en est visible.\n` +
        `• Elle est [b]à part[/b] : le contenu adulte n'apparaît jamais à l'accueil, dans les films, les séries, la recherche ou les statistiques.\n` +
        `• Pour l'ouvrir, il faut un [b]NIP à quatre chiffres[/b] : [b]0000[/b] au départ. Change-le dans l'application (Paramètres > NIP de la section XXX) ou sur le site (Profil > Compte, avec ton mot de passe, aussi si tu l'as oublié). Après cinq essais ratés, il faut attendre 10 minutes.\n` +
        `• La section se referme dès que tu la quittes pour un autre onglet ou que tu quittes l'application : le NIP est redemandé à chaque retour. Lancer depuis le site un titre adulte demande aussi le NIP sur l'appareil ; le site indique seulement « Contenu protégé » pendant la lecture, et rien n'en est gardé dans tes statistiques.\n` +
        `• On y trouve les vidéos seulement (pas les images, jeux ni livres).\n` +
        `• [b]Accueil[/b] : de grandes affiches qui défilent, puis des rangées : [b]Reprendre[/b] (avec l'épisode suivant des séries), [b]Parce que tu as regardé…[/b] (d'après ton dernier visionnement), [b]Recommandé pour toi[/b], [b]Parce que tu as aimé…[/b], [b]Nouveautés[/b], un [b]Top 10[/b] des titres les plus regardés, [b]Sagas[/b], films récents, séries à découvrir et des rangées par genre. « Tout voir » ouvre la liste complète. La reprise suit ton compte : tu peux commencer sur le site ou ailleurs et finir sur le téléphone.\n` +
        `• [b]Historique[/b] : ce que tu regardes sert à te suggérer des titres. Le profil principal d'un compte famille voit celui de chaque profil (Famille > Visionnement) et les [b]administrateurs du site[/b] voient celui de tous les membres. Le contenu adulte n'apparaît dans aucun historique.\n` +
        `• [b]Selon la fête[/b] : autour de Noël, du Jour de l\'An, de la Saint-Valentin, de Pâques, de la Saint-Jean, de la fête du Canada, d\'Halloween, des fêtes des Mères et des Pères, de la semaine de relâche, des vacances d\'été, de l\'Action de grâce, du 30 septembre et du jour du Souvenir, une rangée de films et de séries du catalogue apparaît en haut de l\'accueil, sur le site comme dans l\'application. Elle change d\'ordre chaque jour et disparaît après la fête. Sur le site, « Personnaliser l\'accueil » permet de la déplacer ou de la cacher. Le lien [b]Voir plus[/b] de la rangée, le menu [b]Catalogue[/b] et les onglets du catalogue ouvrent alors toute la sélection de la fête, avec tous les épisodes des séries ; dans Seeduction TV, [b]Voir tout[/b] et le bouton de la fête des onglets Films et Séries (version 1.21.0 ou plus) font pareil. Hors des fêtes, aucun de ces liens n’apparaît.\n` +
        `• [b]Films[/b] et [b]Séries[/b] : toute la liste, avec le choix d'une [b]catégorie[/b] (genre) et un tri (nouveautés, plus regardés, nom de A à Z, année, mieux notés). Les films proposent aussi les [b]sagas[/b] (toutes les suites d'une même collection, dans l'ordre de sortie).\n` +
        `• La [b]fiche[/b] : grande image, synopsis, [b]bande-annonce[/b], note TMDB et [b]note des membres[/b], [b]distribution[/b] avec photos (touche un acteur : tous ses films et séries disponibles), réalisateurs, scénaristes, studios, pays et langues, la saga du film et des titres du même genre. Un film propose ses versions (qualité, langue, taille, seeders) ; une série, ses [b]saisons[/b] à choisir et leurs épisodes, avec un bouton [b]Tout lire[/b] sur la fiche et [b]Lire la saison[/b] dans chaque saison. Les noms de release ne sont jamais affichés : seulement le titre et « Épisode 5 ».\n` +
        `• Les listes sont [b]compactes[/b] (version 1.20.0 ou plus) : plusieurs rangées à l'accueil, environ dix films par ligne à la télé, et les lettres [b]A à Z[/b] dans les onglets Films et Séries. Le bouton [b]Affiches[/b] (ou les Paramètres) remet les grandes affiches. [b]🎲 Surprends-moi[/b] ouvre un titre au hasard de la liste affichée.\n` +
        `• Depuis la version 1.22.0 : [b]appui long[/b] sur une affiche ou un épisode (marquer comme vu, ma liste, bande-annonce...), bande [b]A–Z à droite[/b] quand la liste est triée par nom, et à la télé le résumé d'un épisode s'affiche dès que la télécommande arrive dessus.\n` +
        `• Sur [b]données mobiles[/b], l'application annonce le poids de la version avant de la lire.\n` +
        `• La fiche est [b]compacte[/b] (version 1.19.0 ou plus) : la pochette est à côté du titre, les versions ou les épisodes sont juste sous les boutons (sur deux colonnes si l'écran est large), puis « Où regarder », la fiche technique et la distribution. Le bouton [b]ⓘ[/b] d'un épisode ouvre sa date de diffusion et son résumé.\n` +
        `• [b]Version trop lourde[/b] : si le poids d'une version dépasse ce que ta connexion mesurée peut suivre, elle est marquée « ne sera pas fluide ». En la choisissant, l'application indique combien de temps la laisser en pause et propose une version plus légère ; tu peux quand même la lire.\n` +
        `• [b]Noter[/b] : donne de 1 à 5 étoiles à un film ou une série (touche une étoile ; touche-la encore pour retirer ta note). Les titres les mieux notés par les membres forment la rangée « Aimés par les membres ».\n` +
        `• La disponibilité d'un titre, c'est son nombre de seeders : le catalogue ne montre que les titres qui ont [b]au moins un seeder[/b]. ⚡ [b]Démarrage rapide[/b] : 5 seeders ou plus ; ● [b]correct[/b] : 2 à 4 ; ● [b]lent[/b] : 1 seul seeder.\n` +
        `\n` +
        `[b]Le lecteur intégré[/b]\n` +
        `• Tous les formats, reprise là où tu t'es arrêté, statut « en train de regarder » sur le site, retiré dès que la lecture est en pause, arrêtée ou quittée (l'en-tête du site suit en une minute environ).\n` +
        `• [b]Avancer et reculer[/b] de 10 secondes (boutons, double toucher à gauche ou à droite, ou les flèches de la télécommande), glisser sur la barre pour aller n'importe où. Glisser vers le haut ou le bas : [b]luminosité[/b] à gauche, [b]volume[/b] à droite.\n` +
        `• [b]Audio et sous-titres[/b] dans un seul panneau (y compris les sous-titres partagés par les membres), avec le décalage des sous-titres. [b]Vitesse[/b] de lecture de 0,5× à 2×, [b]format[/b] de l'image.\n` +
        `• [b]Chapitres[/b] (quand le fichier en contient) : des repères sur la barre de lecture, le nom du chapitre en cours et un bouton [b]Chapitres[/b] pour sauter à l'un d'eux. Aucune base publique ne fournit d'images de chapitres : elles sont [b]prises dans la vidéo au fil du visionnement[/b] puis gardées sur l'appareil. La première fois, seuls les noms et les heures apparaissent ; certains appareils ne permettent pas de prendre l'image. Aucune image n'est prise dans la section adulte.\n` +
        `• [b]Reprendre[/b] : en rouvrant un titre déjà commencé, l'application demande [b]Continuer[/b] où tu étais ou [b]Recommencer du début[/b] (version 1.14.0 ou plus) ; si rien n'arrive, elle se reconnecte aux partageurs toute seule. Les affiches, la bannière de la fiche, les épisodes et les versions montrent la [b]barre de progression[/b], le [b]pourcentage[/b] et le [b]temps restant[/b].\n` +
        `• Pour une série, [b]Épisode suivant[/b] : en fin d'épisode, le suivant démarre après 6 secondes (Annuler ou Lire maintenant). L'application vérifie que c'est bien le [b]bon[/b] épisode : si le 6 manque alors que le 7 est là, elle te prévient (« l'épisode 6 est manquant ») et te propose de lire le 7 quand même ou de [b]demander l'épisode manquant[/b] : une demande est alors publiée sur [url=/requests]Demandes[/url] à ton nom. Si elle existe déjà (la tienne ou celle d'un autre membre), l'application te le dit au lieu d'en créer une deuxième.\n` +
        `\n` +
        `[b]Choisir la qualité[/b]\n` +
        `Quand un film ou un épisode existe en plusieurs versions (4K, 1080p, 720p, 480p…), l'application te les propose [b]avant de lire[/b] : qualité, [b]langues en toutes lettres[/b] (Français (France), Français (Québec), Français (International), Anglais, Espagnol…), taille, détails (source, codec, audio), sous-titres, et ce que ta connexion permet. Au premier démarrage (version 1.14.0 ou plus), un [b]test de connexion[/b] montre ta liaison (câble ou Wi-Fi, vitesse du lien quand l'appareil la donne), le temps de réponse, le débit et les qualités qui te conviennent ; il se passe d'un bouton et se refait dans les Paramètres ([b]Tester ma connexion[/b]). La mesure est ensuite rafraîchie de temps en temps. Elle passe par un service public de test de vitesse (Cloudflare), sans rien envoyer sur toi et sans rien demander à Seeduction. La liste des versions rappelle ta connexion, et n'est pas recommandée en 4K sur un écran qui ne l'affiche pas. La version [b]★ Recommandé[/b] est la plus belle qui démarre vite et se lit sans coupure d'après la taille du fichier, les seeders et ta connexion ; [b]⚡ Le plus rapide[/b] est celle qui démarre le plus tôt. Chaque ligne indique le délai de démarrage estimé. Tu peux choisir une [b]langue préférée[/b] (elle passe avant la qualité). Un film ou un épisode déjà commencé reprend la même version, sans redemander la qualité. Dans [b]Paramètres > Qualité[/b], choisis [b]Toujours la recommandée[/b] pour lire sans demander. « Tout lire » et l'épisode suivant prennent toujours la recommandée.\n` +
        `\n` +
        `[b]Langue d'une série[/b]\n` +
        `La langue choisie dans les [b]Paramètres[/b] (Français du Québec, de France…) décide de la version recommandée, de la piste audio des fichiers à plusieurs langues et de l'épisode suivant, qui garde la langue écoutée. Avant de lire un épisode dans une autre langue que ceux déjà vus, l'application t'avertit et propose la version dans ta langue quand elle existe (version 1.23.0 ou plus).\n` +
        `\n` +
        `[b]Un seul téléchargement à la fois[/b]\n` +
        `Quand tu quittes un film ou un épisode avant la fin, son téléchargement [b]s'arrête[/b] : le suivant a toute ta bande passante, et rien d'autre n'est téléchargé que ce que tu regardes. Ce qui est déjà arrivé reste sur l'appareil et reprend si tu le relis. Un fichier regardé en entier ou déjà terminé reste partagé comme d'habitude.\n` +
        `\n` +
        `Dans la liste des épisodes, chaque épisode affiche sa [b]date de diffusion originale[/b] quand elle est connue (version 1.18.24 ou plus).\n\n` +
        `Dans les onglets [b]Films[/b] et [b]Séries[/b], le bouton [b]Tous[/b], à gauche de « Catégories », ramène d’un appui à la liste complète (version 1.18.24 ou plus).\n\n` +
        `[b]Studios (section XXX)[/b]\n` +
        `Dans la section XXX de Seeduction TV, le bouton [b]Studios[/b] liste les studios avec leur nombre de titres ; en choisir un affiche ses titres (version 1.18.25 ou plus). Sur le site, dans une catégorie adulte, [b]Filtres > Contenu > Studio[/b] fait la même chose. Seuls les titres dont la fiche nomme un studio y sont classés.\n\n` +
        `Dans la [b]Recherche[/b] de Seeduction TV, les boutons [b]Tout · Films · Séries[/b] trient les résultats et chaque affiche porte une pastille [b]FILM[/b] ou [b]SÉRIE[/b] (version 1.18.25 ou plus).\n\n` +
        `[b]ISO et Blu-ray complets[/b]\n` +
        `Les copies de disque (fichier .iso, dossier BDMV ou VIDEO_TS) ne se lisent pas dans Seeduction TV : elles n'y sont pas affichées. Elles restent disponibles sur le site, à télécharger.\n\n` +
        `[b]Où regarder[/b]\n` +
        `Sur la page d'un torrent et sur la fiche dans Seeduction TV (version 1.18.27 ou plus), un film ou une série montre sa chaîne ou plateforme d'origine, les services qui l'offrent au Canada (abonnement, gratuit, location, achat), le site officiel et un lien vers toutes les offres. Le lien mène à la page du titre quand on la connaît, sinon à une recherche ou à l'accueil du service (c'est écrit sous son nom). Il faut ton propre abonnement. Les offres sont relues chaque jour : un lien disparaît quand la plateforme n\'offre plus le titre (la chaîne d\'origine reste nommée, sans lien). Données : TMDB et JustWatch, qui peuvent avoir un peu de retard et ne couvrent pas tous les titres. Les sites ouverts depuis Seeduction (fiches, forum, messages, liens des membres) ne reçoivent pas l\'adresse d\'où tu viens ; seule exception, le lecteur YouTube des bandes-annonces, qui refuse de jouer sans elle.\n\n` +
        `[b]⚜️ Québec Only[/b]\n` +
        `Dans les onglets [b]Films[/b] et [b]Séries[/b], le bouton [b]⚜️ Québec Only[/b] n'affiche que les productions d'ici (version 1.18.22 ou plus). Touche-le de nouveau pour revoir tout le catalogue.\n` +
        `\n` +
        `[b]Images des épisodes[/b]\n` +
        `Chaque épisode affiche son image d'aperçu, son vrai titre, sa durée et son résumé. Ces fiches viennent de TMDB, puis de TVmaze (et de TheTVDB si configurée) quand TMDB n'a rien ; les images sont copiées sur Seeduction.\n` +        `\n` +
        `[b]Ma télécommande sur le site : appareils et statistiques[/b]\n` +
        `• Sur [url=/application]la page de l'application[/url], la présentation complète ; sur la page [b]Mon espace Seeduction TV[/b] (menu Bibliothèque, ou le bloc « Seeduction TV » du tableau de bord) : tes [b]appareils[/b] (téléphone, tablette, télé), [b]ce qui joue en direct et sur lequel[/b], avec pause, reculer ou avancer de 10 ou 30 secondes, saut à n'importe quel moment et arrêt.\n` +
        `• Tu peux aussi [b]lancer un titre à distance[/b] : cherche dans le catalogue depuis le site, choisis la version ou l'épisode, et l'appareil le démarre (l'application doit être ouverte dessus ; les commandes arrivent en moins de 4 secondes pendant une lecture, jusqu'à 12 secondes sinon). Renomme ou retire un appareil quand tu veux.\n` +
        `• [b]Statistiques[/b] : heures regardées (semaine, 30 jours, total), jour par jour, titres et genres préférés, appareils les plus utilisés, ce que ton application partage. [b]Mes notes[/b] rassemble les titres que tu as notés.\n` +
        `• Ce que l'application télécharge n'apparaît [b]jamais[/b] sur le site (ni dans Mon activité, ni dans Mes torrents) : seul ce qui joue en ce moment est montré, et seulement à toi.\n` +
        `\n` +
        `[b]Sur une télé ou une box Android[/b]\n` +
        `• L'application détecte une télé ou une box et passe en [b]mode TV[/b] : menu en haut, grandes affiches, navigation à la télécommande (flèches et OK, un anneau lumineux montre l'élément sélectionné, Retour revient en arrière). Si la détection se trompe : Paramètres > Affichage.\n` +
        `• [b]Connexion sans clavier[/b] : l'écran de connexion de la télé affiche un [b]QR code[/b] et un code. Scanne le QR code avec ton téléphone (ou va sur [url=/tv]la page de connexion de la télé[/url] et saisis le code), confirme : la télé se connecte. Le code est valable 10 minutes.\n` +
        `• Lecteur : OK met en pause, gauche et droite avancent de 10 secondes (30 en maintenant), haut et bas affichent les commandes ; les touches multimédia fonctionnent aussi.\n` +
        `• Sur une box 32 bits (la plupart des boîtes d'entrée de gamme), il faut la version 32 bits de l'application ; demande-la à l'équipe si l'installation est refusée.\n` +
        `\n` +
        `[b]Autorisations demandées à l'ouverture[/b]\n` +
        `• Au premier lancement, puis à chaque ouverture [b]tant qu'il en manque[/b], un écran [b]Autorisations[/b] propose : notifications, ouverture automatique, installation des mises à jour et, sur téléphone, alerte plein écran et économie de batterie. Chaque bouton ouvre la demande ou le réglage d'Android. [b]Plus tard[/b] le ferme jusqu'à la prochaine ouverture. Aussi dans Paramètres > Autorisations.\n` +
        `• Si ton appareil ne propose pas un réglage (certaines télés), le bouton [b]Mon appareil ne propose pas ce réglage[/b] apparaît après un essai et arrête de le demander. Un profil pour enfants ne voit pas cet écran.\n` +
        `\n` +
        `[b]Toujours joignable[/b]\n` +
        `• Activé d'office : même fermée, et dès le [b]démarrage de l'appareil[/b], Seeduction TV reste à l'écoute du site. Une lecture lancée depuis le site y arrive à l'instant. Android impose une petite [b]notification permanente[/b] tant que c'est actif.\n` +
        `• Pour que la lecture [b]s'ouvre toute seule[/b], choisis dans Paramètres > « Lecture lancée depuis le site » [b]Autoriser l'ouverture automatique[/b] (réglage « Afficher par-dessus les autres applications » d'Android). Sans lui, une notification s'affiche et il faut la toucher ; certaines télés n'affichent pas ces notifications ni ce réglage.\n` +
        `• Si Seeduction TV est [b]en arrière-plan[/b] sur l'appareil choisi (quelqu'un regarde peut-être autre chose), le site le dit et te demande de confirmer avant d'envoyer le titre.\n` +
        `• Sur téléphone : certains modèles ferment les applications pour économiser la batterie ; autorise Seeduction TV dans les Paramètres de l'application. Écran éteint sur batterie, la lecture peut arriver avec du retard.\n` +
        `• Limites : un appareil éteint ou en veille profonde ne répond pas ; après « Forcer l'arrêt » dans les réglages d'Android, il faut rouvrir l'application une fois ; la session de l'application dure 60 jours, après quoi il faut se reconnecter. Pour couper l'écoute : le même écran, ou « Désactiver » dans la notification.\n` +
        `\n` +
        `[b]L'allure de l'application[/b]\n` +
        `• Une courte [b]intro[/b] à la fleur de lys au démarrage (un toucher ou une touche la passe) ; le logo animé pendant les chargements.\n` +
        `• Si le site ne répond pas, l'application le dit en clair et propose de réessayer ; ce qui était déjà affiché reste à l'écran.\n` +
        `\n` +
        `[b]Hockey : les matchs des Canadiens[/b]\n` +
        `• Un onglet [b]Hockey[/b] apparaît quand le site suit les matchs : le match du moment (décompte, puis pointage, période et temps restant), les [b]prochains matchs[/b] avec ceux qui seront diffusés sur Seeduction, et les [b]résultats[/b]. L'onglet devient rouge quand un match approche ou se joue.\n` +
        `• [b]Regarder[/b] : la [b]salle d'attente[/b] ouvre une heure avant la diffusion avec le décompte ; la diffusion [url=/canadiens-en-direct]Canadiens en direct[/url] démarre ensuite toute seule. L'application n'ajoute rien sur l'image : le pointage et les logos sont ceux écrits dans la diffusion.\n` +
        `• [b]Rappels[/b] : l'appareil te prévient avant chaque match, aux mêmes délais que le site. Toucher la notification d'un match diffusé ouvre la salle d'attente. Ils suivent aussi tes préférences de notification du site ([b]Avant-match du Canadien[/b]). Certaines télés n'affichent pas les notifications : un court message apparaît à l'écran quand c'est possible.\n` +
        `• [b]Tu n'en veux pas ?[/b] Paramètres > Hockey : masque la section, ou garde-la et coupe seulement les rappels.\n` +
        `\n` +
        `[b]Sur l'accueil de la télé[/b]\n` +
        `• Sur une télé ou une box Android (8 ou plus), l'application propose ce que tu as commencé à [b]Continuer à regarder[/b] et les nouveautés dans une rangée [b]Seeduction TV[/b]. Une carte ouvre directement la lecture ou la fiche.\n` +
        `• L'accueil de [b]Google TV[/b] n'affiche pas ces rangées pour Seeduction TV : elles servent sur un accueil Android TV. Dans Seeduction TV, [b]Paramètres > Accueil de la télé[/b] indique ce que la télé a reçu au dernier envoi.\n` +
        `• Jamais rien de la section XXX. Pour ne rien y mettre : Paramètres > Accueil de la télé.\n` +
        `\n` +
        `[b]Paramètres[/b]\n` +
        `• [b]Lecteur intégré[/b] (par défaut) ou [b]lecteur externe[/b] (VLC, MX Player… : l'application ne suit alors ni la reprise ni le statut sur le site), [b]Affichage[/b] automatique, TV ou téléphone, [b]partage en Wi-Fi seulement[/b], [b]Mes téléchargements[/b], changement de profil, déconnexion, recherche de mise à jour et journal de diagnostic.\n` +
        `\n` +
        `[b]Partage et espace de l'appareil[/b]\n` +
        `• Après la lecture, le partage continue en arrière-plan (Wi-Fi seulement par défaut) : arrête-le dans Mes téléchargements si besoin.\n` +
        `• L'application [b]se souvient[/b] de tes fichiers : à sa réouverture, ils sont toujours là et le partage reprend. Une lecture interrompue reste dans la liste, arrêtée.\n` +
        `• La [b]notification[/b] de Seeduction TV n\'apparaît que pendant un transfert ou une lecture (Android l\'impose pour continuer en arrière-plan). Des partages qui attendent ne l\'affichent pas.\n` +
        `• Le partage [b]ne ralentit pas la lecture[/b] : pendant que tu regardes, les autres partages sont en pause et l'envoi de la vidéo en cours est limité. Ils reprennent ensuite.\n` +
        `• [b]S'il manque de place[/b] pour la vidéo choisie, les fichiers les plus anciens sont supprimés automatiquement (un message l'indique).\n` +
        `• Un titre [b]retiré du site[/b] est supprimé de l'appareil à la prochaine ouverture ; un fichier disparu de l'appareil sort de la liste.\n` +
        `\n` +
        `Références : [url=/wiki/guide-ratio-seed]Le ratio[/url] · [url=/wiki/guide-demandes]Demandes[/url].`,
    },
    {
      title: 'Personnaliser le site : thèmes, affichages, infobulles',
      slug: 'guide-personnaliser',
      keywords: 'thème, couleur, accent, affichage, vue, grille, liste, compact, infobulle, info-bulle, préférences, profil, compte',
      content:
        `Tu peux adapter l'apparence de Seeduction à tes goûts. Tous ces réglages se trouvent dans [b]Profil > Compte[/b] et te suivent sur tous tes appareils.\n\n` +
        `[b]Décors de saison[/b]\n` +
        `À certaines dates, le site se met aux couleurs de la fête : [b]Saint-Valentin[/b] (cœurs et lettres d'amour), [b]Pâques[/b] (lapin, poussin, œufs et tulipes), [b]Saint-Jean-Baptiste[/b] (fleur de lys et feu de joie), [b]fête du Canada[/b] (feuilles d'érable et feux d'artifice), [b]Halloween[/b] (citrouilles, fantômes, chauves-souris) [b]Noël[/b] (sapin, bonhomme de neige, flocons) et le [b]Jour de l'An[/b] (champagne, confettis, horloge de minuit). Tu verras une guirlande et une mascotte en haut des pages, de petites icônes dans le menu et le forum, et des particules animées qui flottent à l'écran. Tout se règle dans la fenêtre [b]🎨[/b] en haut à droite, sous « Décors de saison » : [b]Complets[/b] (avec animations), [b]Sans animation[/b] ou [b]Désactivés[/b], et une case pour garder ou non les couleurs de l'événement. Le choix est mémorisé sur cet appareil, et les animations s'arrêtent d'elles-mêmes si ton appareil est réglé sur « réduire les animations ». Les dates sont réglées par les administrateurs (Admin > Événements).\n\n` +
        `[b]Compte à rebours du Jour de l'An et score des Canadiens[/b]\n` +
        `• Chaque année, une pastille [b]🎆[/b] apparaît en haut de page environ 30 jours avant minuit et compte les jours, les heures et les minutes jusqu'au 1er janvier. Dans les dernières 24 heures elle affiche aussi les secondes, les dix dernières secondes s'affichent en grand au milieu de l'écran, et à minuit pile : « Bonne année ! » et des confettis (avec les décors en mode « Complets »).\n` +
        `• Une pastille [b]🏒[/b] donne le score des [b]Canadiens de Montréal[/b] à chaque match. Elle apparaît [b]6 heures avant la mise au jeu[/b] et reste jusqu'à quelques heures après la fin ; le reste du temps, seul le logo du Canadien demeure (clique dessus pour les résultats et le calendrier). Elle affiche : en direct (score, période et temps restant, avec « BUT ! » quand le Canadien marque), le résultat final ensuite, puis l'heure du prochain match. Les logos des deux équipes sont affichés ; sur téléphone la pastille a sa propre ligne, avec les logos et le score. Le chrono du match avance en direct, seconde par seconde. Clique dessus pour voir les tirs au but, la chaîne de télé, les 5 derniers résultats et les 3 prochains matchs. Les données viennent de la LNH et se mettent à jour toutes les 10 secondes pendant un match.\n` +
        `• [b]Même sans match aujourd'hui[/b], l'icône du Canadien reste en haut de la page (avec la date du prochain match) : clique dessus pour voir les derniers résultats et les prochains matchs. Tu peux la cacher dans les réglages d'affichage, comme la pastille du match.\n` +
        `• La [b]sirène de but[/b] est [b]désactivée par défaut[/b]. Pour l'activer (elle retentit alors quand le Canadien marque, si ton navigateur l'autorise : il faut avoir cliqué sur la page au moins une fois), coche « Sirène quand le Canadien marque » soit dans la fenêtre du match (clique sur la pastille du score), soit dans la fenêtre [b]🎨[/b]. Tu peux aussi l'écouter depuis la fenêtre 🎨. Sur la page [b]Canadiens en direct[/b], le score, le « BUT ! », la sirène et la notification de but sont [b]retardés comme l'image[/b] (le lecteur a quelques secondes de retard) pour ne pas gâcher le but : le décalage exact est réglé par l'équipe du site (Admin > Canadiens en direct). Ailleurs sur le site, rien n'est retardé. Quand l'équipe choisit « Convertir l'image et le son » (Admin > Canadiens en direct), le [b]logo de Seeduction[/b] est écrit directement dans la vidéo : 8 secondes toutes les 38 secondes dans le coin bas droit, avec les logos des deux équipes, le pointage, la période, le temps restant et « Go HABS Go! » quand le Canadien est à égalité ou devant. Il apparaît donc aussi dans Seeduction TV et dans les autres applications. Si tu quittes la page [b]Canadiens en direct[/b] pendant que l'image joue, le site demande « Voulez-vous continuer à visionner le match durant la navigation sur Seeduction? » : en répondant oui, le match continue [b]en petit en bas à droite[/b], avec le son, pendant que tu parcours le site (boutons pour couper le son, revenir à la page du direct ou fermer).\n` +
        `• Ces deux pastilles se masquent : le compte à rebours avec « Désactivés » dans les décors de saison, le score des Canadiens avec la case [b]Score des Canadiens en direct[/b] de la fenêtre 🎨. Les administrateurs peuvent aussi les couper pour tout le site (Admin > Événements > Autres animations).\n\n` +
        `[b]Mon mur et le fil des membres[/b]\n` +
        `Ton [b]profil s'ouvre sur ton mur[/b], comme celui des autres membres : statuts, images, liens et torrents partagés, mêlés à ce qui s'est passé (envois, badges obtenus, arrivée dans une team). À chaque publication tu choisis qui la lit : [b]Moi seul[/b], [b]Mes amis[/b] ou [b]Tous les membres du site[/b]. En haut de l'accueil, la barre [b]« Qu'avez-vous en tête ? »[/b] publie directement sur ton mur ; si tu fais partie d'une team, choisis [b]Publier comme[/b] pour écrire sur le mur de ta team. Sur une fiche torrent, le bouton [b]📣 Partager sur mon mur[/b] publie la carte du torrent. Les images doivent être envoyées sur le site, et un lien n'est jamais ouvert automatiquement. Le menu [b]Communauté > Fil des membres[/b] réunit les publications de tes amis, de ta team et des teams que tu suis. Écris [b]@pseudo[/b] pour mentionner un membre (des suggestions s'affichent) : il est prévenu s'il a le droit de lire la publication. Un lien collé s'affiche avec un [b]aperçu[/b] (titre, description, site), sans image, chargé par le serveur et jamais depuis ton navigateur. Avec ✏️, tu [b]modifies[/b] tes publications et tes commentaires (la mention « modifié » apparaît). Tu peux signaler (🚩) ou, pour les tiens, supprimer (🗑️) une publication ou un commentaire. Limite : 30 publications et 100 commentaires par jour. Si tu es [b]anonyme sur le site[/b], ton mur est introuvable. Rien du mur n'est visible en dehors de Seeduction.\n\n` +
        `[b]Dernière connexion[/b]\n` +
        `Les autres membres voient « [b]Vu la dernière fois il y a…[/b] » sur ton profil, dans le chat privé et dans la liste d'amis quand tu es hors ligne. Dans [b]Profil > Compte > Dernière connexion[/b], tu peux la cacher. Elle reste aussi cachée quand tu apparais [b]hors ligne[/b] ou [b]anonyme[/b]. L'équipe du site la voit toujours.\n\n` +
        `[b]Thèmes et couleur d'accent[/b]\n` +
        `Choisis le thème (clair ou sombre, selon ceux proposés) et une couleur d'accent : elle colore les boutons et les éléments actifs. Voir [url=/wiki/themes-et-accents]Thèmes et couleurs d'accent[/url].\n\n` +
        `[b]Affichage des listes de torrents[/b]\n` +
        `Sept façons de voir les torrents : [b]Liste[/b] (tableau complet), [b]Confortable[/b] (lignes aérées : affiche, titre, saison / épisode, note, qualité, santé du torrent et téléchargement), [b]Détails[/b] (grandes lignes avec affiche et synopsis), [b]Grille[/b] (cartes), [b]Affiches[/b] (grandes images), [b]Compact[/b] (une ligne fine) et [b]Groupé[/b] (une ligne par film ou série).\n` +
        `• Ton affichage par défaut se règle dans Profil > Compte (« Affichage des listes de torrents »).\n` +
        `• Les boutons en haut d'une liste changent l'affichage de cette page, dans ce navigateur.\n\n` +
        `[b]Le menu : cinq styles au choix[/b]\n` +
        `Tu choisis ton style dans [b]Profil > Compte > Menu de gauche[/b], ou avec le lien « ⚙ Personnaliser le menu » en bas du menu. Tous les membres y ont droit.\n` +
        `• [b]📋 Classique[/b] : une seule liste de gros liens toujours visibles, comme à l\'origine.\n` +
        `• [b]🗂️ En groupes[/b] : des sections colorées repliables (décrites plus bas).\n` +
        `• [b]⭐ Épinglés[/b] : seulement les liens que tu choisis, le reste sous « ☰ Tout le menu ». C\'est le plus court.\n` +
        `• [b]🧭 Deux niveaux[/b] : une colonne d\'icônes de sections et, à côté, les liens de la section choisie.\n` +
        `• [b]🔝 Barre du haut[/b] (le style par défaut) : des menus déroulants en haut de l\'écran et le [b]moteur de recherche bien en vue[/b].\n` +
        `[b]Avec la barre du haut[/b]\n` +
        `• Le menu et la recherche restent collés en haut quand tu défiles.\n` +
        `• Ton ratio est sous ton nom. Le bouton [b]☰[/b], dans la même case, ouvre [b]tous tes chiffres[/b] (ratio, marge de téléchargement, upload, téléchargé, points, seeds, hit & run) et les liens de ton compte.\n` +
        `• Un point rouge sur ☰ signale un ratio sous le minimum ou un hit & run.\n` +
        `• Pour revoir ces chiffres en pastilles dans la barre, coche l\'option sous ces réglages.\n` +
        `• Sur un écran moyen, les menus se réduisent à leurs icônes ; sur téléphone, c\'est le menu habituel.\n` +
        `[b]Réglages de chaque style[/b]\n` +
        `• Le [b]côté[/b] (à gauche ou à droite) et la [b]largeur[/b] du menu.\n` +
        `• La [b]taille des liens[/b] (normaux, gros, très gros) et l\'espacement : [b]fine ligne[/b] entre les liens ou liens [b]aérés[/b].\n` +
        `• Les [b]icônes[/b], les [b]liens supplémentaires[/b] (Mes séries, téléchargements en cours, Mon profil, chaque jeu) et les [b]catégories[/b] sous Parcourir.\n` +
        `• Tu [b]caches[/b] les liens dont tu n\'as pas besoin, tu les [b]réordonnes[/b] avec les flèches et, avec « Épinglés », tu choisis les liens épinglés.\n` +
        `Tout s\'applique tout de suite et te suit sur tous tes appareils ; « Rétablir le menu d\'origine » remet les réglages de départ. Les [b]bulles de discussion[/b] se placent toutes seules selon le menu choisi : à côté du menu, qu\'il soit à gauche ou à droite, large ou réduit, et sous la barre du haut.\n` +
        `[b]Les sections du style En groupes[/b]\n` +
        `• [b]🏠 Accueil[/b] : tableau de bord, nouvelles.\n` +
        `• [b]🎬 Catalogue[/b] : [b]Parcourir[/b] en premier, puis une entrée par type de contenu, réanimation.\n` +
        `• [b]📚 Ma bibliothèque[/b] : mes torrents, mes séries, les téléchargements en cours et complétés, mes envois, mes seeds, favoris, collections, demandes, envoyer.\n` +
        `• [b]👥 Communauté[/b] : chat, forums, suggestions, amis, teams, classements.\n` +
        `• [b]🎲 Jeux[/b], [b]👤 Personnel[/b] (profil, points bonus, inviter un ami), [b]❓ Aide[/b] et [b]🛡️ Équipe[/b] (pour l\'équipe).\n` +
        `Les quatre premières sont ouvertes au départ. La section de la page où tu es s\'ouvre toute seule, tes choix sont mémorisés, et une section repliée affiche une pastille rouge s\'il y a quelque chose à voir dedans. Menu réduit (icônes seules) : la liste reste à plat. Le logo en haut du menu ne change pas.\n\n` +
        `[b]Recherche rapide Ctrl+K[/b]\n` +
        `Appuie sur [b]Ctrl+K[/b] (ou ⌘K sur Mac), ou clique sur le bouton « Ctrl K » dans la barre de recherche (à côté du bouton « Rechercher ») : une seule boîte pour [b]agir et chercher[/b]. Elle propose des [b]actions[/b] (envoyer un torrent, faire une demande, passer en thème clair ou sombre, défilement continu ou pages, se déconnecter...), puis trouve une [b]page du site[/b], un [b]torrent[/b], un [b]membre[/b], une [b]team[/b], un [b]sujet du forum[/b] ou une [b]page du wiki[/b]. Écris [b]>[/b] devant ton texte pour ne voir que les actions ; quand la boîte est vide, tes derniers résultats ouverts reviennent. Flèches pour choisir, Entrée pour ouvrir, Échap pour fermer ; Entrée sans résultat lance la recherche dans tout le catalogue.\n\n` +
        `[b]Icônes du haut de l'écran[/b]\n` +
        `En haut à droite, chaque icône ouvre un petit cadre qui reste toujours dans l\'écran, même sur téléphone.\n` +
        `• [b]🎨 Apparence[/b] : ☀️ Clair, 🌙 Sombre ou 🖥️ Auto (qui suit le réglage de ton appareil), et la couleur d\'accent.\n` +
        `• [b]🌱 Seeds à terminer[/b] : le temps de seed restant de chaque torrent.\n` +
        `• [b]🔔 Notifications[/b].\n` +
        `• [b]✉️ Messages privés[/b] récents : les non lus en évidence, la présence de l\'interlocuteur, « Tout marquer lu », « Nouveau message » et « Voir tous mes messages ».\n` +
        `• [b]👫 Amis en ligne[/b] : leur statut, un bouton 💬 pour leur écrire, les demandes d\'ami en attente et « Voir tous mes amis ».\n\n` +
        `[b]Émoticônes[/b]\n` +
        `Dans le chat, les messages, le forum, les commentaires et partout où tu écris, une émoticône tapée en texte devient un émoji : «;)» donne 😉, «:D» donne 😃, «:(» donne 🙁 et «<3» donne ❤️. Elle se change dès que tu tapes l'espace qui la suit, ou à l'envoi. Pour annuler, efface-la : le texte collé n'est jamais modifié.\n\n` +
        `[b]⚜️ Québec Only[/b]\n` +
        `Le lien [url=/browse?quebec=all]Québec Only[/url] (menu [b]Catalogue[/b]) réunit les [b]productions d'ici[/b] : films, séries et émissions du Québec, repérés automatiquement d'après le champ [b]Origine[/b] du torrent et la [b]fiche[/b] (production canadienne tournée à l'origine en français). Si une production manque, règle son champ Origine sur « Québec » ; si une autre s'y glisse, règle-le sur « France » ou « International ».\n` +
        `Les films et séries d'ailleurs [b]doublés au Québec[/b] se trouvent avec le filtre [url=/browse?doublage=qc]Doublage québécois[/url] de Parcourir (Filtres > Langue et origine).\n` +
        `La page d'un torrent produit ici affiche un écusson [b]⚜️ Production québécoise[/b] sous son titre. Sur la page d'un torrent, [b]Pistes audio[/b] donne les langues du fichier en toutes lettres (« Français (Québec) · Anglais »), lues dans son MediaInfo.\n\n` +
        `[b]Découvrir : nouveautés, plus populaires, recommandations[/b]
` +
        `La page [url=/decouvrir]Découvrir[/url] (menu [b]Catalogue[/b]) réunit, avec le même sélecteur d'affichage que Parcourir (liste, confortable, détails, grille, affiches, compact) et le défilement continu : les [b]Nouveautés[/b] (ajoutés récemment, par période et par catégorie), les [b]Plus populaires[/b] (les plus téléchargés ou les plus seedés), [b]Recommandé pour toi[/b] (d'après ce que tu regardes et tes favoris), le [b]Freeleech[/b] en cours et les torrents [b]À seeder[/b]. Les mêmes rangées sont sur ton accueil, avec la grande affiche [b]À la une[/b] en haut : tu peux les cacher, les déplacer ou les réduire (voir « Organiser l'accueil »).

` +
        `[b]Organiser l'accueil[/b]\n` +
        `Ton tableau de bord est entièrement modulable. Avec [b]⚙️ Personnaliser l'accueil[/b] (en haut de l'accueil), tu choisis [b]ce qui s'affiche[/b] (actions rapides, téléchargements, barres du niveau et du pot, forum et communauté, nouvelles, reprendre la lecture, recommandations, Top 5, derniers ajouts, torrents à seeder, colonne de droite), tu [b]changes l'ordre[/b] avec les flèches ↑ ↓ et tu [b]réduis[/b] (−) ce que tu veux garder sous la main. Le bouton [b]↕ Organiser[/b] affiche sur chaque section une poignée ⠿ pour la [b]glisser-déposer[/b] à la place voulue, les flèches ↑ ↓ et un bouton « Cacher » directement sur la page. Tout est enregistré sur ton compte et te suit sur tous tes appareils ; « Rétablir l'accueil d'origine » remet tout comme au départ.\n\n` +
        `Dans la [b]colonne de droite[/b], sous « À faire », la carte [b]Dons[/b] montre l'objectif du mois avec la même barre que la page [url=/soutenir]Soutenir[/url] (elle n'apparaît que si la page des dons est ouverte et qu'un objectif est réglé).

` +
        `[b]Alléger l'accueil[/b]\n` +
        `[b]En haut[/b]\n` +
        `• [b]Quatre actions[/b] : Envoyer, Demander, Inviter, Mes seeds.\n` +
        `• [b]Téléchargements en cours[/b] : avec leur progression.\n` +
        `• [b]Téléchargements complétés[/b] : les derniers terminés, avec l\'état de l\'obligation de seed.\n` +
        `• [b]Épisode suivant[/b] : ouvre la page Séries.\n` +
        `• [b]Quatre barres[/b] : ton [b]niveau suivant[/b] (le rang visé et la condition la plus en retard : ancienneté, upload ou ratio), tes [b]badges[/b] (« 8 / 61 », avec le prochain à portée de main), le [b]pot commun[/b] (avec « Donner ») et le [b]freeleech[/b] en cours avec le prochain.\n` +
        `• [b]Actualités & Événements[/b] : la dernière nouvelle en grand à gauche, les suivantes en liste à droite, avec des onglets Toutes / Événements / Nouveautés / Annonces.\n` +
        `[b]Plus bas, section par section[/b]\n` +
        `• [b]Continuer à regarder[/b].\n` +
        `• [b]🧭 Parce que tu as aimé…[/b] : un titre que tu as mis en favori, bien noté, aimé ou regardé plus de dix minutes, qui change d\'un jour à l\'autre, avec ce qui lui ressemble (masquable comme les autres sections).\n` +
        `• [b]⭐ Recommandé pour toi[/b].\n` +
        `• [b]🔥 Tendances cette semaine[/b] : le top 5 numéroté.\n` +
        `• [b]🆕 Derniers ajouts[/b] : une pastille par sous-catégorie (Film, Série TV, Audio…) ; un clic filtre la rangée, « Tous » la remet.\n` +
        `• [b]⚠️ À seeder[/b] : les torrents à 1-2 seeders.\n` +
        `• [b]📊 Dernières activités et stats[/b] : forum, classement, chiffres de la communauté.\n` +
        `[b]La barre des bulles de chat (grand écran)[/b]\n` +
        `Elle réunit les canaux publics puis les conversations privées, et se déplace comme la barre des tâches de Windows : glisse sa poignée ⋮⋮ vers le bord gauche, droit, haut ou bas de l\'écran. Ses réglages ⚙ permettent de choisir la position, la taille des bulles (petites, moyennes, grandes) et d\'afficher ou non les noms. Ces choix sont enregistrés sur ton compte et te suivent d\'un appareil à l\'autre.\n` +
        `[b]Réduire les sections[/b]\n` +
        `Chaque autre section de l'accueil (calendrier freeleech, raccourcis, pot commun...) a une petite icône [b]−[/b] en haut à droite : un clic la réduit en une fine barre avec son nom, et un clic sur la barre (＋) la rouvre. Les boutons « Tout réduire » et « Tout afficher » en haut de l'accueil agissent sur toutes les sections d'un coup. Ton choix est mémorisé sur cet appareil.\n\n` +
        `[b]Sur téléphone[/b], l'accueil est allégé : les petites icônes [b]−[/b] n'apparaissent qu'après avoir touché [b]↕ Organiser[/b] ; les trois boutons de mise en page tiennent sur une ligne ; les rangées d'affiches montrent leur nom et « Tout voir » en haut, avec les filtres en dessous sur une bande qu'on glisse du doigt (sans flèches ‹ ›) ; « Tendances » s'affiche sur une colonne. Les sections arrivent en fondu à mesure qu'on descend (sur les navigateurs qui le permettent, et pas si ton appareil demande de réduire les animations). Le menu s'ouvre avec le bouton [b]Menu[/b] de la barre du bas.\n\n` +
        `[b]Infobulles des torrents[/b]\n` +
        `Au survol d'un titre ou d'une affiche, une infobulle montre le détail. 4 styles : [b]Affiche[/b], [b]Cinéma[/b], [b]Classique[/b], [b]Minimal[/b], ou aucune. Un aperçu de chacun est affiché dans Profil > Compte.\n\n` +
        `[b]Tags sous les titres[/b]\n` +
        `Sous chaque release, des pastilles résument l'essentiel : la date de sortie en premier, la langue ensuite, puis résolution, source, codec, et le codec audio à la fin. Pour une série, la saison et l'épisode sont indiqués.\n\n` +
        `[b]Vie privée et contenu adulte[/b]\n` +
        `Le contenu adulte est masqué par défaut. Tu peux l'activer (et régler qui peut t'écrire, ton statut…) : [url=/wiki/vie-privee]Vie privée[/url].\n\n` +
        `[b]Membre anonyme (équipe)[/b]
` +
        `L'équipe peut rendre un membre [b]anonyme[/b] (fiche du membre > Modération > « 🕶️ Membre anonyme ») : pour les autres membres, son pseudo et son avatar deviennent « Anonyme » partout (torrents, commentaires, forum, équipes, classements), sa page de profil est fermée et on ne le trouve plus par son pseudo. L'équipe et lui-même voient toujours la vérité.

` +
        `[b]Qui utilise les lecteurs (équipe)[/b]
` +
        `Admin > Application > [b]Qui utilise Seeduction TV[/b] : le nombre de membres par système, ceux actifs sur 7 jours, et la liste des membres avec leur système, la version de l'application, le nombre de lectures et la dernière utilisation. L'usage s'enregistre à chaque lecture lancée depuis Seeduction TV.

` +
        `[b]Statut de présence[/b]\n` +
        `Clique sur ta carte (avatar + nom) en haut du menu pour choisir En ligne, Absent, Occupé ou Apparaître hors ligne, et écrire un petit message : [url=/wiki/statut-de-presence]Statut de présence[/url].`,
    },
    {
      title: 'Favoris, collections et « Ma liste »',
      slug: 'guide-favoris-collections',
      keywords: 'favoris, collection, ma liste, à télécharger plus tard, liste, étoile, organiser, watchlist',
      content:
        `Pour retrouver un torrent plus tard sans le chercher de nouveau, Seeduction propose trois outils.\n\n` +
        `[b]Ma liste et les favoris (★)[/b]\n` +
        `Sur la fiche d'un torrent, les boutons [b]★ Ma liste[/b] (et l'étoile des favoris) gardent le torrent de côté. Tu les retrouves dans le menu : [b]Favoris[/b]. C'est une liste rapide, idéale pour « à regarder plus tard ».\n\n` +
        `[b]Tous tes favoris au même endroit[/b]\n` +
        `La page [b]Favoris[/b] réunit les films, les séries, les épisodes, les stations de radio, les balados et les épisodes de balado, ceux du site comme ceux de Seeduction TV. Tu peux les retirer, et ajouter des radios ou des balados en les cherchant.\n\n` +
        `[b]Être prévenu des nouveautés[/b]\n` +
        `La cloche (et ton appareil, si les notifications y sont activées) t'avertit d'un nouvel épisode d'un balado ou d'une série que tu gardes, ou d'un autre film de la saga d'un film de ta liste. Pour couper : Notifications > préférences > « Nouveautés de mes favoris ». Les balados sont relus chaque nuit : l'avis d'un nouvel épisode arrive le lendemain matin au plus tard. Dans Seeduction TV (1.30), l'accueil montre « Nouveau dans tes favoris ».\n\n` +
        `[b]Collections[/b]\n` +
        `Une collection est une liste thématique que tu organises toi-même : une saga, une sélection, des films à voir un soir… Sur une fiche, clique sur [b]« Collection »[/b] pour ajouter le torrent à l'une des tiennes (ou en créer une). Chaque collection a sa page, que tu peux partager.\n\n` +
        `[b]Pourquoi c'est utile[/b]\n` +
        `Tes favoris et tes collections servent aussi à te proposer des torrents qui te plaisent (« Tu pourrais aimer ») : plus tu les remplis, plus les suggestions sont pertinentes. Voir [url=/wiki/affichages-et-recommandations]Affichages et offres personnalisées[/url].\n\n` +
        `Référence : [url=/wiki/favoris-et-collections]Favoris et collections[/url].`,
    },
    {
      title: 'Alertes de recherche : être prévenu des nouveautés',
      slug: 'guide-alertes',
      keywords: 'alerte, alertes, recherche enregistrée, notification, nouveau torrent, prévenir, telegram, veille, série, épisode',
      isFaq: true,
      content:
        `Ne cherche plus chaque jour : laisse Seeduction te prévenir quand ce que tu attends arrive.\n` +
        `\n` +
        `[b]Créer une alerte[/b]\n` +
        `1. Dans [b]Parcourir[/b], fais ta recherche : des mots (« Dune 2024 »), une catégorie, une qualité, une langue, la taille… tous les filtres comptent.\n` +
        `2. Clique sur [b]🔔 Alerte[/b] (à côté des vues Liste / Grille). Le panneau te dit combien de torrents correspondent déjà ; tu seras prévenu des [i]prochains[/i].\n` +
        `3. Donne un nom si tu veux, choisis [b]la cloche du site[/b] et/ou [b]Telegram[/b], puis [b]Créer l'alerte[/b].\n` +
        `\n` +
        `[b]Comment tu es prévenu[/b]\n` +
        `• Toutes les 5 minutes, le site cherche les torrents apparus (ou approuvés) depuis la dernière vérification. Si un torrent correspond, une notification arrive dans la cloche, avec le lien du torrent. Plusieurs nouveautés de la même alerte sont regroupées.\n` +
        `• Par Telegram : relie d'abord ton compte sur la page [url=/wiki/guide-telegram]Telegram[/url] ; le robot t'envoie alors un message privé avec les liens.\n` +
        `• Le contenu adulte n'est signalé que si tu as activé cette option dans ton compte, comme dans Parcourir.\n` +
        `\n` +
        `[b]Gérer tes alertes[/b]\n` +
        `La page [b]Mes alertes[/b] (menu de ton compte) liste tes alertes : couper la cloche ou Telegram, [b]Voir les résultats[/b], [b]Vérifier maintenant[/b], mettre en pause ou supprimer. Tu peux en avoir 20. Les notifications d'alertes se règlent aussi dans la page Notifications (catégorie « Alertes de recherche »).\n` +
        `\n` +
        `[b]Astuces[/b]\n` +
        `• Plus l'alerte est précise (titre + qualité + langue), moins tu reçois de bruit.\n` +
        `• Une série : crée l'alerte avec son titre seulement, tu seras prévenu de chaque nouvel épisode.`,
    },
    {
      title: 'Badges et réalisations : tout ce qui se gagne',
      slug: 'guide-badges',
      keywords: 'badge, badges, réalisations, succès, progression, ancienneté, mentor, gardien, irréprochable, sous-titreur, hall of fame, rareté',
      isFaq: true,
      content:
        `Les badges récompensent ce que tu fais pour la communauté. Ils se gagnent tout seuls : rien à demander.\n` +
        `\n` +
        `[b]Où les voir[/b]\n` +
        `• [b]Mes réalisations[/b] (menu de ton compte) : tous les badges, ceux que tu as (avec la date), ta progression vers les autres (une barre et « 320 / 500 h »), et leur rareté (« 12 % des membres l'ont »). Les trois plus proches de l'obtention sont mis en avant.\n` +
        `• Sur un profil, la section Badges montre ceux d'un membre. Le [url=/hall-of-fame]Hall of Fame[/url] classe les membres les plus décorés.\n` +
        `\n` +
        `[b]Les familles de badges[/b]\n` +
        `• [b]📦 Envoi[/b] : torrents approuvés (1, 5, 10, 25, 50, 100, 250).\n` +
        `• [b]🌾 Partage et seed[/b] : volume envoyé (100 Go, 500 Go, 2 To, 10 To, 50 To), ratio (2,0 ; ratio d'or 5,0 ; ratio de légende 10,0), [b]heures de seed cumulées[/b] (Gardien : 500 h, Phare : 2000 h, Sentinelle : 5000 h, Éternel : 20 000 h), torrents dont le partage obligatoire est rempli (Bon élève : 25, Exemplaire : 100, Parole tenue : 250), torrents terminés (100, 500), et [b]Irréprochable[/b] (50 torrents terminés et aucun hit & run en cours).\n` +
        `• [b]🤝 Entraide[/b] : parrainer (3, 10, 25 membres), [b]Mentor[/b] (3 puis 10 parrainés devenus de vrais membres, au-delà du rang « Nouveau »), demandes comblées (5, 25), [b]sous-titres partagés[/b] (5, 30, 100).\n` +
        `• [b]💬 Communauté[/b] : messages du forum (20, 100, 500), commentaires sur des torrents (25, 100, 500), points bonus accumulés, torrents notés, fichiers regardés dans Seeduction TV, quiz quotidiens terminés, tours de roue, pronostics LNH gagnés, et des badges de [b]collection[/b] (10 puis 30 badges).\n` +
        `• [b]⏳ Ancienneté[/b] : 3 mois, 1 an, 2, 3, 4 et 5 ans.\n` +
        `\n` +
        `[b]Des points bonus à chaque badge[/b]\n` +
        `Chaque badge te verse des [b]points bonus une seule fois[/b], au moment où tu l'obtiens : de 25 points pour un premier pas jusqu'à plus de 1 000 pour les plus rares. La notification du badge indique les points reçus, la page Mes réalisations montre ce que rapporte chaque badge et le total encore à gagner, et ces points apparaissent sous « Badges » dans ton historique de points. Les badges obtenus avant l'arrivée de cette récompense ne sont pas payés après coup. Les profils famille gagnent les badges mais pas les points (ceux du compte principal comptent).\n` +
        `\n` +
        `[b]Quand sont-ils attribués ?[/b]\n` +
        `Tout de suite après une action qui compte (torrent approuvé, sous-titres envoyés, message posté, parrainage…), et chaque nuit pour ce qui évolue seul (heures de seed, ancienneté, ratio). Tu reçois une notification pour chaque nouveau badge.\n` +
        `\n` +
        `[b]Astuces[/b]\n` +
        `• Les heures de seed comptent sur tous tes torrents terminés : garde-les en partage, c'est aussi bon pour ton ratio ([url=/wiki/guide-ratio-seed]Ratio et seed[/url]).\n` +
        `• Un hit & run en cours bloque « Irréprochable » ; il revient dès que tu l'as régularisé ([url=/wiki/guide-hit-and-run-reparer]Réparer un hit & run[/url]).`,
    },
    {
      title: 'Le rang Uploadeur : des envois approuvés d\'office',
      slug: 'guide-uploadeur',
      keywords: 'uploadeur, uploader, rang, modération, approuvé, automatique, promotion, confiance, envois réguliers, signalements',
      isFaq: true,
      content:
        `Quand tes envois sont presque toujours approuvés du premier coup, le site te donne le rang [b]Uploadeur[/b] tout seul : ensuite, tes torrents sont [b]approuvés dès l'envoi[/b], sans attendre la modération.\n` +
        `\n` +
        `[b]Comment l'obtenir[/b]\n` +
        `Chaque nuit, le site examine les membres qui ont déjà plusieurs torrents approuvés. Par défaut, il faut : un compte de 30 jours ou plus, au moins 15 torrents approuvés, au moins 10 approuvés [b]du premier coup[/b] (sans demande de correction ni refus) sur les 90 derniers jours et 90 % des torrents examinés approuvés du premier coup, aucun signalement ni correction récente et aucune sanction récente. Ces seuils sont réglables par l'administration (Admin > Torrents).\n` +
        `Tu reçois une notification quand tu deviens Uploadeur, ton pseudo prend la couleur turquoise ([url=/wiki/rangs-et-classes]Rangs et classes[/url]).\n` +
        `\n` +
        `[b]Comment le garder[/b]\n` +
        `• Envoie [b]régulièrement[/b] : au moins un torrent tous les 60 jours.\n` +
        `• Évite les fautes : plus de 2 corrections demandées ou refus en 60 jours, ou plus de 3 signalements sur tes torrents, font retirer le rang.\n` +
        `• Une sanction (avertissement ou bannissement) récente fait aussi retirer le rang.\n` +
        `Si tu perds le rang, tu reçois une notification avec la raison ; tes prochains torrents repassent par la modération et tu peux le regagner en reprenant des envois réguliers et sans faute.\n` +
        `\n` +
        `[b]Bon à savoir[/b]\n` +
        `• Un Uploadeur nommé à la main par l'équipe garde son rang tant que l'équipe ne le retire pas.\n` +
        `• Un torrent approuvé d'office reste sous surveillance : les refus et les signalements comptent comme pour les autres.\n` +
        `• Les règles d'envoi ([url=/wiki/guide-envoyer-premier-torrent]Envoyer un torrent[/url]) restent les mêmes : NFO ou MediaInfo obligatoire, bon nom, bonne catégorie.`,
    },
    {
      title: 'Séries suivies : prévenu dès que le prochain épisode sort',
      slug: 'guide-series-suivies',
      keywords: 'série, séries suivies, suivre, prochain épisode, compte à rebours, sortie, épisode, alerte, notification, TMDB',
      isFaq: true,
      content:
        `Plutôt que de surveiller toi-même la sortie des épisodes, [b]suis la série[/b] : le site te prévient au bon moment.\n` +
        `\n` +
        `[b]Suivre une série[/b]\n` +
        `Ouvre la fiche d'un torrent de la série (un épisode ou une saison) et clique [b]🔔 Suivre cette série[/b]. Le bouton n'apparaît que si le torrent a une fiche de série (TMDB). Tu peux en suivre jusqu'à 100.\n` +
        `\n` +
        `[b]Quand es-tu prévenu ?[/b]\n` +
        `• [b]La veille[/b] de la sortie du prochain épisode (« 📺 Demain : Série S02E05 »).\n` +
        `• [b]Le jour de la sortie[/b] (« S02E05 vient de sortir »), en précisant s'il est déjà sur Seeduction.\n` +
        `• [b]Dès qu'un torrent de cet épisode est approuvé[/b] sur Seeduction (« S02E05 est disponible »). Plusieurs versions du même épisode se regroupent dans une seule notification.\n` +
        `Les dates viennent de TMDB et sont vérifiées chaque matin. Seuls les épisodes à partir de celui du jour où tu as commencé à suivre comptent : tu n'es pas inondé par tout l'ancien catalogue.\n` +
        `\n` +
        `[b]Mes séries suivies[/b]\n` +
        `Menu de ton compte > [b]🔔 Mes séries suivies[/b] : pour chaque série, un [b]compte à rebours[/b] (« demain », « dans 5 jours »), le numéro et le titre du prochain épisode, la date, un lien vers le dernier épisode déjà sur Seeduction, et un bouton pour ne plus suivre. Les séries se trient par sortie la plus proche.\n` +
        `\n` +
        `[b]Bon à savoir[/b]\n` +
        `• Les notifications suivent tes réglages ([url=/wiki/guide-notifications-push]Notifications[/url]) : elles arrivent dans la cloche et, si tu as installé l'application, sur ton appareil. Elles sont rangées avec les « Alertes de recherche ».\n` +
        `• Pour être prévenu d'une qualité ou d'une langue précise, crée plutôt une [url=/wiki/guide-alertes]alerte de recherche[/url].\n` +
        `• Si la date du prochain épisode n'est pas encore connue de TMDB, la série affiche « aucun épisode annoncé » et tu seras prévenu dès qu'elle l'est.`,
    },
    {
      title: 'Mon récap du mois',
      slug: 'guide-recap',
      keywords: 'récap, récapitulatif, mois, statistiques personnelles, meilleur jour, séries regardées, comparaison, classement, points par source',
      isFaq: true,
      content:
        `Chaque mois, le site te prépare un [b]récapitulatif personnel[/b] : ce que tu as partagé, regardé et gagné.\n` +
        `\n` +
        `[b]Où le trouver ?[/b]\n` +
        `Menu de ton compte > [b]📅 Mon récap du mois[/b]. Le 1er de chaque mois, une notification t'annonce celui du mois écoulé (tu peux la couper dans « Nouvelles et événements » : [url=/wiki/guide-notifications-push]Notifications[/url]). Le sélecteur en haut permet de revoir les 12 derniers mois. Le bouton [b]Semaine[/b] affiche [b]Ma semaine[/b] : le même récap sur sept jours (du lundi au dimanche), avec les 8 dernières semaines au choix. Le bouton [b]📣 Partager mon résumé sur mon mur[/b] prépare un message avec tes chiffres (jamais les titres que tu as regardés) : tu peux le modifier avant de le publier. Ctrl+K puis « semaine » y mène aussi.\n` +
        `\n` +
        `[b]Ce qu'il contient[/b]\n` +
        `• [b]Partage[/b] : volume envoyé et reçu, nombre de jours de partage et ton [b]meilleur jour[/b] (avec un graphique par jour). Le relevé se fait chaque nuit ; l'upload comprend le double upload.\n` +
        `• [b]Ce que tu as regardé[/b] : les séries (avec le nombre d'épisodes) et les films lus dans [url=/wiki/guide-cinema]Seeduction TV[/url], et le temps approximatif. Le contenu pour adultes n'y figure que si tu l'as activé dans ton compte (Profil > Compte), comme partout sur le site.\n` +
        `• [b]Points[/b] : combien tu en as gagné et dépensé, [b]par source[/b] (partage, jeux, badges, parrainage...).\n` +
        `• [b]Badges[/b] obtenus dans le mois ([url=/wiki/guide-badges]Badges et réalisations[/url]) et un résumé de ton activité (torrents terminés et approuvés, commentaires, forum).\n` +
        `• [b]Ta place parmi les membres[/b] : « tu dépasses X % des membres actifs », avec la médiane et la moyenne. La comparaison est [b]anonyme[/b] : personne n'est nommé, et seuls les membres actifs du mois sont comptés (le robot du site et les comptes supprimés ne le sont pas). Ce n'est pas un classement, juste de quoi te situer.\n` +
        `\n` +
        `[b]Bon à savoir[/b]
` +
        `• Les comptes famille partagent le récap du compte principal.
` +
        `• Un mois sans activité donne un récap presque vide : il se remplit dès que tu seedes, regardes ou joues.
` +
        `• Les chiffres du mois en cours se mettent à jour chaque nuit.`,
    },
    {
      title: 'Canadiens en direct : les diffusions en direct',
      slug: 'guide-direct',
      keywords: 'direct, diffusion, en direct, live, stream, flux, calendrier, programmation, émission, podcast, vidéo, relais',
      isFaq: true,
      content:
        `La page [b]Canadiens en direct[/b] diffuse les émissions en direct planifiées par l'équipe, directement dans le site. Les matchs se regardent aussi dans [url=/wiki/guide-cinema]Seeduction TV[/url] (onglet Hockey), avec rappels sur l'appareil.\n` +
        `\n` +
        `[b]Être prévenu avant le début[/b] : environ [b]10 minutes avant[/b] chaque diffusion du calendrier (un match du Canadien, une émission...), tu reçois une notification (et un avis sur ton téléphone si tu les as activés) avec le lien vers [url=/canadiens-en-direct]Canadiens en direct[/url]. Tu peux la couper dans les préférences de notifications, sous [b]Nouvelles et événements[/b]. L'équipe règle le délai (ou le coupe) dans Admin > Direct. Pour un [b]match du Canadien[/b] du calendrier de la LNH, un [b]avis d'avant-match[/b] part aussi environ 15 minutes avant la mise au jeu, avec le même lien (sauf quand une diffusion du calendrier Direct commence au même moment : un seul avis) ; tu le coupes à part dans tes notifications, sous [b]Avant-match du Canadien[/b], sans toucher aux buts du Canadien.\n\n` +
        `[b]Où le trouver ?[/b]\n` +
        `Un lien [b]🔴 Canadiens en direct[/b] apparaît dans le menu [b]seulement pendant une diffusion[/b]. Tu peux aussi ouvrir la page [url=/canadiens-en-direct]Canadiens en direct[/url] à tout moment : elle affiche la diffusion en cours ou, sinon, les prochaines émissions prévues, et elle se met à jour toute seule.\n` +
        `\n` +
        `[b]Regarder[/b]\n` +
        `• L'image démarre [b]sans le son[/b] : clique sur le haut-parleur de la vidéo pour l'activer.\n` +
        `• [b]La toute première connexion peut prendre quelques secondes[/b] : le direct n'est lancé que lorsque quelqu'un le regarde, c'est normal.\n` +
        `• [b]Pas de son, ou un son particulier (5.1, plusieurs langues) ?[/b] Touche [b]Ouvrir dans Seeduction TV[/b] : l'application ([url=/wiki/guide-cinema]Seeduction TV[/url]) lit le direct avec le son et l'image d'origine, et te laisse choisir la piste audio. Elle doit être installée sur ton appareil.
` +
        `• [b]Chat et réactions[/b] : pendant une diffusion, le nombre de [b]membres qui regardent[/b] (👁) s'affiche sur l'image ([b]passe la souris sur l'œil[/b], ou touche-le sur téléphone, pour voir [b]qui regarde[/b] ; les membres anonymes ou « invisibles » ne sont pas nommés et sont comptés à part), les [b]réactions[/b] en émojis flottent par-dessus et un [b]chat[/b] est à côté du lecteur. Les réactions sont limitées (quelques-unes par seconde et par minute), le chat a un mode lent, les liens y sont refusés, et l'équipe peut retirer un message ou réduire un membre au silence. Rien n'est conservé : le chat repart à zéro à chaque diffusion.\n` +
        `• [b]Pour être tranquille[/b] : le bouton [b]💬 Chat et réactions[/b], en haut à droite de l'image, coupe d'un coup le chat, les réactions et le compteur (ton choix est retenu). Le bouton ⛶ met le lecteur, le chat et les réactions en plein écran.\n` +
        `• Si l'image se fige, recharge la page. Si une émission est terminée, la page affiche la suivante dès qu'elle commence.\n` +
        `\n` +
        `[b]Pour l'administration : Admin > Canadiens en direct[/b]\n` +
        `• [b]Le relais[/b] : un petit serveur à part (script fourni, voir le dossier tools/relais-live) va chercher le flux chez toi une seule fois et le sert aux membres, pour ne pas surcharger ta connexion. Tu renseignes dans le site son adresse de contrôle, son secret et l'adresse que les membres regardent, puis tu cliques sur [b]Tester le relais[/b].\n` +
        `• [b]Tes flux[/b] : le nom et l'adresse de chacun (par exemple un canal de ton Dispatcharr). Les adresses ne sont jamais montrées aux membres.\n` +
        `• [b]Le calendrier[/b] : pour chaque créneau, le flux, la date et l'heure de début, la durée, et si la diffusion se répète (une fois, tous les jours, chaque semaine, avec une date de fin facultative). Une diffusion répétée garde la même heure toute l'année. Si deux créneaux se chevauchent, le plus récent remplace l'autre.\n` +
        `• [b]À la demande[/b] (recommandé) : le relais ne se connecte à ton Dispatcharr que lorsqu'un membre regarde, et se coupe une minute après le dernier. Décoché, il reste connecté pendant tout le créneau.\n` +
        `• [b]Compatibilité navigateur[/b] : un navigateur lit l'image en H.264 et le son en AAC. Si la vidéo reste noire ou muette, choisis [b]Convertir le son seulement[/b], puis [b]Convertir l'image et le son[/b] si ça ne suffit pas (c'est plus lourd pour le relais).\n` +
        `• Le site envoie l'état voulu au relais toutes les 20 secondes ; la dernière réponse du relais est visible dans la page, avec l'erreur s'il y en a une.`,
    },
    {
      title: 'État du site : le site fonctionne-t-il ?',
      slug: 'guide-etat-du-site',
      keywords: 'état, statut, panne, mise à jour, déploiement, maintenance, disponibilité, le site fonctionne, injoignable, redémarre',
      isFaq: true,
      content:
        `Quand le site semble lent ou ne répond plus, regarde la page [b]État du site[/b] avant de t'inquiéter ou d'écrire à l'équipe.\n` +
        `\n` +
        `[b]Où la trouver ?[/b]\n` +
        `• Dans [url=/stats]Statistiques[/url], le bouton [b]📡 État du site[/b].\n` +
        `• Sur la page de connexion, le lien « Le site fonctionne-t-il ? ». Elle est [b]visible sans te connecter[/b], à l'adresse /status.\n` +
        `• Le bandeau qui apparaît pendant une mise à jour a aussi un bouton « État du site ».\n` +
        `\n` +
        `[b]Ce qu'elle montre[/b]\n` +
        `• Un grand message : [b]fonctionne normalement[/b], [b]ralentissements[/b], [b]panne[/b] ou [b]mise à jour en cours[/b].\n` +
        `• L'état de chaque service : site web et API, tracker BitTorrent, base de données, données sportives, courriels.\n` +
        `• La [b]disponibilité sur 90 jours[/b] : une case par jour (verte, jaune, rouge) et le pourcentage des 30 et 90 derniers jours.\n` +
        `• Les incidents des 30 derniers jours, avec leur durée. Aucun détail technique n'est publié.\n` +
        `\n` +
        `[b]Pendant une mise à jour[/b]\n` +
        `Une mise à jour dure en général 5 à 10 minutes. Pendant ce temps le site peut redémarrer : la page d'état (et le bandeau en haut du site) l'annoncent [b]sans erreur[/b], se reconnectent toutes seules et te préviennent quand une nouvelle version est disponible. Rien n'est perdu : tes téléchargements en cours continuent, ton seed aussi. Inutile de recharger la page ou d'écrire au support.\n` +
        `\n` +
        `Si la page d'état dit que tout va bien alors que tu as un problème, c'est probablement de ton côté (connexion, client BitTorrent) : voir [url=/wiki/guide-support]Obtenir de l'aide[/url].`,
    },
    {
      title: 'Inviter un ami : invitations et parrainage',
      slug: 'guide-parrainage',
      keywords: 'parrainage, invitation, inviter, code, lien, prime, points, invité, recruteur, mentor, quota',
      isFaq: true,
      content:
        `Inviter, c'est faire grandir Seeduction avec des gens de confiance, et être remercié quand ils s'installent.\n` +
        `\n` +
        `[b]Inviter quelqu'un[/b]\n` +
        `1. Ouvre [b]🎟️ Inviter un ami[/b] (menu de ton compte : clique sur ton nom, en haut à gauche ; ou « Invitations » en haut du site) et clique sur [b]＋ Créer une invitation[/b] : le [b]code[/b] et le [b]lien[/b] s'affichent, copie celui que tu préfères et envoie-le à ton invité. Il est valable 7 jours et ne sert qu'une fois.\n` +
        `2. Le nombre d'invitations ouvertes en même temps dépend de ton rang (Power User : 2, Élite : 5, Vétéran : 10, plus celles des dons). Tu peux aussi en acheter directement sur cette page avec le bouton [b]🎁 Acheter une invitation[/b] (le prix en points bonus et ton solde y sont affichés ; c'est le même article que dans la [url=/bonus]boutique bonus[/url]). Tu retires une invitation non utilisée avec 🗑️.\n` +
        `\n` +
        `3. Un ami est à côté de toi ? Sous le lien, un [b]QR code[/b] s'affiche : il le scanne avec son téléphone et arrive directement sur l'inscription, code déjà rempli. Pour une invitation déjà créée, le bouton [b]▦ QR code[/b] de « Mes invitations » l'affiche. Il est généré sur ton appareil, rien n'est envoyé à un service externe.\n` +
        `\n` +
        `[b]La prime de parrainage[/b]\n` +
        `• Quand ton invité devient un vrai membre (par défaut : [b]14 jours[/b] d'ancienneté et le rang [b]Membre[/b]), tu reçois des [b]points bonus[/b] (500 par défaut), une seule fois par invité. Tu es prévenu dans la cloche.\n` +
        `• Les conditions exactes sont affichées en haut de la page Parrainage. Tu peux recevoir au plus quelques primes par mois (5 par défaut) : les suivantes attendent le mois d'après.\n` +
        `• Pas de prime si l'invité utilise la même adresse IP que toi (comptes multiples), ni pour un code distribué par l'équipe.\n` +
        `\n` +
        `[b]Tes invitations en chiffres[/b]\n` +
        `Quatre étapes côte à côte : invitations créées, amis inscrits, toujours actifs, devenus membres, chacune avec la part de l'étape d'avant. Ça montre où tes invités s'arrêtent (code jamais utilisé, compte inactif, rang pas encore atteint). Seules tes 50 dernières invitations sont comptées.\n` +
        `\n` +
        `[b]Suivre tes invités[/b]\n` +
        `Le tableau (clique sur un titre de colonne pour trier : membre, inscription, ratio, volume envoyé, dernière visite) montre pour chacun : date d'inscription, rang, ratio, volume envoyé, dernière visite, et où il en est (« encore 6 jours », « rang Membre à atteindre », « 🎁 prime reçue »). Tu restes responsable de la conduite de tes invités : [url=/wiki/guide-premiers-pas]aide-les à bien démarrer[/url] et partage-leur le [url=/wiki]Wiki[/url].\n` +
        `\n` +
        `[b]Badges liés[/b]\n` +
        `Recruteur (3 parrainés), Patriarche (10) et [b]Mentor[/b] (3 parrainés devenus de vrais membres) : voir [url=/wiki/guide-badges]Badges et réalisations[/url].`,
    },
    {
      title: 'Application installable et notifications push',
      slug: 'guide-notifications-push',
      keywords: 'application, installer, pwa, notifications, push, téléphone, android, iphone, ios, écran d\'accueil, cloche, alertes, appareil',
      isFaq: true,
      content:
        `Seeduction s'installe comme une application (téléphone, tablette, ordinateur) et peut te prévenir même quand le site est fermé.\n` +
        `\n` +
        `[b]Installer l'application[/b]\n` +
        `• [b]Android et ordinateur (Chrome, Edge)[/b] : va dans la cloche → Notifications → ⚙️ Préférences, puis clique sur [b]⬇ Installer l'application[/b] (ou utilise « Installer Seeduction » dans le menu du navigateur / l'icône dans la barre d'adresse).\n` +
        `• [b]iPhone et iPad (Safari)[/b] : touche [b]Partager[/b] puis [b]« Sur l'écran d'accueil »[/b]. C'est obligatoire pour recevoir des notifications sur iOS (version 16.4 ou plus).\n` +
        `• L'application s'ouvre sans barre d'adresse, avec raccourcis (Parcourir, Messages, Notifications) par un appui long sur l'icône.\n` +
        `\n` +
        `[b]Notifications regroupées[/b]\n` +
        `Pour ne pas te noyer : plusieurs notifications du même suivi (nouveaux torrents d'un acteur ou d'un studio, épisodes d'une série suivie, alertes de recherche, remerciements...) tant qu'elles ne sont pas lues deviennent une seule ligne avec un compteur (« ×4 »). Dans la page Notifications, 3 notifications ou plus qui se suivent, de la même catégorie et du même jour, se replient en un bloc (« 5 notifications · Séries et alertes ») : clique dessus pour les déplier, ou sur ✓ pour tout marquer comme lu d'un coup.\n` +
        `\n` +
        `[b]Activer les notifications sur un appareil[/b]\n` +
        `1. Ouvre [b]Notifications → ⚙️ Préférences[/b], section [b]📲 Application et notifications push[/b].\n` +
        `2. Clique sur [b]🔔 Activer les notifications sur cet appareil[/b] et accepte la demande du navigateur.\n` +
        `3. [b]Envoyer un essai[/b] vérifie que tout fonctionne. Tu peux abonner jusqu'à 5 appareils (téléphone, ordinateur…) et les retirer un à un.\n` +
        `\n` +
        `[b]Qu'est-ce qui est envoyé ?[/b]\n` +
        `• Les mêmes notifications que la cloche, selon les catégories que tu as gardées : messages privés et mentions quand tu es hors ligne, buts du Canadien, torrents approuvés, [url=/wiki/guide-alertes]alertes de recherche[/url], réponses du support, nouvelles du site…\n` +
        `• Si le site est déjà ouvert devant toi, rien n'est affiché en double. Un clic sur la notification ouvre directement la bonne page.\n` +
        `• Les messages passent chiffrés par le service de notification de ton navigateur (Google, Mozilla, Apple ou Microsoft) ; le contenu reste court.\n` +
        `\n` +
        `[b]Si ça ne marche pas[/b]\n` +
        `• Notifications [b]bloquées[/b] : clique sur le cadenas à gauche de l'adresse, autorise les notifications pour Seeduction, puis réactive-les ici.\n` +
        `• Plus rien depuis un moment : coupe puis réactive les notifications sur l'appareil (le navigateur peut avoir renouvelé son abonnement).\n` +
        `• Chaque profil d'un compte famille a ses propres appareils abonnés.`,
    },
    {
      title: 'Tournoi de la semaine : classement gratuit, prix et gros lot',
      slug: 'guide-tournoi',
      keywords: 'tournoi, semaine, classement, gros lot, jackpot, prix, points, jeux gratuits, champion, participation, jetons freeleech',
      isFaq: true,
      content:
        `Un classement par semaine, gratuit, où chaque jeu gratuit que tu joues te rapporte des points. Le site offre les prix.\n` +
        `\n` +
        `[b]Comment ça marche[/b]\n` +
        `• La semaine va du [b]lundi au dimanche[/b] (heure de Montréal). Tu marques des points en jouant aux jeux [b]gratuits[/b] : la [url=/wiki/guide-roue-de-la-fortune]roue[/url], le [url=/wiki/guide-quiz-quotidien]quiz[/url] (par bonne réponse, plus un bonus sans faute), les [url=/wiki/guide-pronostics-lnh]pronostics[/url], les [url=/wiki/guide-cartes]cartes[/url] et les parties gratuites du jour. Le tableau « Comment marquer des points ? » de la page donne la valeur de chaque action.\n` +
        `• [b]Rien à miser, rien à payer[/b] : miser des points dans un jeu ne rapporte aucun point au tournoi, et il n'y a pas de droit d'entrée.\n` +
        `• Il faut un compte d'au moins quelques jours, avoir atteint le minimum de points pour être classé, et on ne compte pas plus que le plafond de la semaine. À égalité, celui qui a atteint son total en premier passe devant.\n` +
        `\n` +
        `[b]Les prix[/b]\n` +
        `• Le lundi matin, la semaine terminée est réglée : prix pour les premiers rangs (points, [b]jetons freeleech[/b], paquets de cartes), et un [b]petit prix de participation[/b] pour toute personne qui a joué assez de points, même sans podium.\n` +
        `• Le [b]🎰 gros lot[/b] grossit chaque semaine : le 1er l'emporte s'il atteint le minimum de points affiché, sinon il est reporté et grossit encore. Il peut donc devenir très gros.\n` +
        `• Tu reçois une notification (et un message push si tu l'as activé) avec ton rang et tes prix ; le champion est annoncé à tout le monde.\n` +
        `\n` +
        `[b]Où voir tout ça ?[/b]\n` +
        `La case [b]🏆 Tournoi de la semaine[/b] de la page [url=/jeux]Jeux[/url] (ou [url=/jeux/tournoi]directement[/url]) : tes points et ton rang, le classement, les prix, le gros lot, le temps qui reste, les résultats de la semaine passée et la liste des champions.\n` +
        `\n` +
        `[b]Règles de fair-play[/b]\n` +
        `Un seul compte par personne. Les membres retirés des jeux n'apparaissent pas au classement. Les points d'un compte banni ne sont pas comptés au règlement.`,
    },
    {
      title: 'Lire tes statistiques et les classements',
      slug: 'guide-stats',
      keywords: 'statistiques, stats, classement, mon activité, mes seeds, top, records, ratio, graphique',
      content:
        `Seeduction te montre ta situation et celle du site de plusieurs façons.\n\n` +
        `[b]Pour toi[/b]\n` +
        `• L'[b]en-tête[/b] : ratio, upload, téléchargé, points bonus, ton différentiel (upload moins téléchargé), tes seeds 🌱 et tes hit & run.\n` +
        `• [b]📈 Mes torrents[/b] (menu du compte) : tous tes torrents en une seule liste — en seed, en téléchargement avec leur progression, terminés, et tes envois. Tu peux [b]chercher, filtrer[/b] (état, catégorie, qualité, taille, dates), [b]trier[/b] (date, nom, taille, catégorie, reçu, envoyé, ratio, temps de seed...), choisir l'affichage en [b]cartes[/b] ou en [b]liste[/b] avec les colonnes que tu veux, et [b]exporter en CSV[/b] ; tes choix sont retenus. C'est le même style que [b]🌱 Mes seeds[/b] (cartes avec barre de progression). Un clic sur le 🌱 en haut du site ouvre [b]Mes seeds et téléchargements[/b], avec l'obligation de seed de chaque torrent.\n` +
        `• [b]🌱 Mes seeds[/b] : ce que tu seedes, depuis combien de temps, ton ratio sur chaque torrent, et l'état de ton obligation (terminée ✅, en cours ⏳, à relancer 🟠, hit & run 🔴).\n` +
        `• Ton profil : le graphique de l'évolution de ton ratio.\n\n` +
        `[b]Pour tout le site : la page Stats[/b]\n` +
        `Onglets Aperçu, Membres, Torrents, Communauté et Économie : classements (meilleurs ratios, plus gros uploadeurs, plus longs seeders…), torrents les plus populaires, santé du réseau, records et tendances sur 7, 30 ou 90 jours. Le ratio n'est classé que pour les membres qui ont téléchargé au moins 1 Go. Les classements se mettent à jour toutes les 5 minutes.\n\n` +
        `[b]Astuces[/b]\n` +
        `• Les torrents « les plus difficiles à obtenir » (un seul seeder) sont d'excellents candidats pour seeder et gagner des points.\n` +
        `• Le classement des plus assidus récompense la régularité.\n\n` +
        `Référence : [url=/wiki/statistiques-et-classements]Statistiques et classements[/url].`,
    },
    {
      title: 'Messenger : discuter, groupes, appels et GIF',
      slug: 'guide-messenger',
      keywords: 'messenger, chat, discussion, groupe, canal, appel, vidéo, message vocal, gif, sticker, ami, notification, épingler',
      content:
        `Le Messenger est la messagerie de Seeduction : discussions privées, groupes et canaux publics. Ce guide montre les gestes essentiels.\n\n` +
        `[b]Ouvrir le Messenger[/b]\n` +
        `Clique sur [b]Chat[/b] dans le menu : la liste de tes conversations est à gauche, en deux onglets : [b]Privées[/b] (1 à 1 et groupes) et [b]Publiques[/b] (canaux). Sur ordinateur, des [b]bulles[/b] sur le côté gauche du site, juste à droite du menu, te montrent tes conversations sur n'importe quelle page : les canaux publics d'abord, puis (pour les membres fondateurs) le groupe [b]Fondateurs[/b] avec le salon réservé, puis les conversations privées, avec leurs messages non lus. Un troisième onglet [b]🏅 Fondateurs[/b] apparaît alors dans la liste. L'administration peut aussi créer un canal réservé aux fondateurs (case « Réservé aux membres fondateurs » dans Admin > Canaux). Un clic ouvre la conversation dans une fenêtre. Tu peux les désactiver dans Profil > Compte > « Bulles de discussion ». Passe la souris sur une bulle pour faire apparaître une petite [b]croix[/b] en haut à droite : elle retire la bulle sans fermer la conversation, et elle revient dès qu'un nouveau message arrive (le bouton « ↺ » en bas les réaffiche toutes). Les fenêtres de discussion se [b]déplacent[/b] (glisse l'en-tête vers la gauche ou la droite), s'[b]agrandissent[/b] avec 🗖 et le bouton ⤢ ouvre la conversation dans le grand chat. La pastille de couleur sur la photo indique le statut : vert en ligne, jaune absent, rouge occupé, gris hors ligne. La bulle de la conversation ouverte est entourée d'un cercle blanc et doré bien visible. Quand tu remontes dans une conversation, une [b]flèche ↓[/b] apparaît en bas à droite des messages : un clic te ramène au dernier message.\n\n` +
        `[b]Écrire à quelqu'un[/b]\n` +
        `Ouvre le profil du membre et clique sur le bouton de message, ou cherche-le dans le Messenger. Par défaut, tout le monde peut t'écrire ; tu peux réserver ça à tes amis dans Profil > Compte.\n\n` +
        `[b]Cliquer sur un pseudo[/b]\nPartout sur le site, un clic sur le pseudo d'un membre ouvre une petite fenêtre : ses informations de base (rang, ratio, torrents, ancienneté), puis les boutons [b]Voir le profil[/b], [b]Message[/b] et [b]Ajouter en ami[/b]. (Ctrl + clic ouvre directement le profil dans un nouvel onglet.) Le pseudo est aussi écrit dans la couleur de son rang : [url=/wiki/rangs-et-classes]Rangs et classes[/url].\n\n` +
        `[b]Demande de message[/b]\nPour écrire à quelqu'un qui n'est [b]pas ton ami[/b], tu lui envoies d'abord une [b]demande de message[/b] (bouton « ✉️ Demander à écrire ») avec, si tu veux, un message d'introduction pour expliquer pourquoi tu souhaites le contacter. Il la reçoit dans [b]Messages[/b] (et par notification) et l'accepte ou la refuse. [b]Une fois acceptée[/b], vous pouvez discuter dans les deux sens. Un refus ne le prévient pas par une notification : tu ne peux simplement pas renvoyer de demande avant 7 jours. Quelques exceptions : [b]l'équipe n'a pas besoin d'approbation[/b] (elle peut écrire à tout le monde, et tu peux écrire à l'équipe sans demande), tes [b]amis[/b], et les discussions déjà commencées avant ce système. Tu peux garder le contrôle : un membre peut toujours bloquer quelqu'un ou réserver ses messages à ses amis.\n\n` +
        `[b]Créer un groupe[/b]\n` +
        `Un groupe réunit jusqu'à 50 personnes de ta liste d'[b]amis[/b]. Donne-lui un nom et une image. Le créateur est propriétaire et peut nommer des administrateurs. Pour ajouter quelqu'un, il doit d'abord être ton ami (page [b]Amis[/b] ou bouton « Ajouter en ami » sur un profil).\n\n` +
        `[b]Envoyer plus que du texte[/b]\n` +
        `• Émojis, photos, [b]GIF animés[/b] (10 Mo max) et fichiers (20 Mo max) : trombone, copier-coller d'une image ou glisser-déposer.\n` +
        `• [b]Message vocal[/b] : bouton 🎤 quand le champ est vide (5 minutes maximum).\n` +
        `• Bouton 😀 : émojis, autocollants et GIF (recherche dans une grande bibliothèque).\n` +
        `• Bouton 🎬 : partager la fiche d'un torrent avec son affiche et ses seeders.\n` +
        `• @pseudo : mentionne quelqu'un (il est prévenu).\n\n` +
        `[b]Appeler[/b]\n` +
        `Dans une conversation privée, 📞 lance un appel audio et 🎥 un appel vidéo (si l'autre est en ligne). Tu peux couper ton micro, activer la caméra, partager ton écran.\n\n` +
        `[b]S'organiser[/b]\n` +
        `[b]Mise en forme, sondages, recherche et mentions[/b]\n` +
        `• [b]Mise en forme en direct[/b] : ce que tu écris s'affiche déjà mis en forme dans la zone de saisie, sans codes à lire. Sélectionne un mot puis clique sur le bouton [b]Aa[/b] à côté de la saisie : [b]B[/b] gras, [i]I[/i] italique, S barré, code, spoiler (un clic le révèle dans le message) ou citation. Raccourcis : Ctrl+B, Ctrl+I, Ctrl+Maj+X (barré) et Ctrl+E (code). Les habitués peuvent aussi taper les marqueurs (**gras**, *italique*, ~~barré~~, un mot entre accents graves, ||spoiler||) : ils se transforment dès que tu les refermes. Pour un bloc de code, tape trois accents graves avant et après le texte. Maj+Entrée fait un retour à la ligne, Entrée envoie.\n` +
        `• [b]Sondages[/b] : le bouton 📊 crée une question avec 2 à 8 choix (un ou plusieurs votes, durée facultative) ; chacun vote en un clic et peut changer d'avis, les résultats s'affichent en barres en direct, et l'auteur ou la modération peut le terminer. Dans un canal public, seule la modération en crée.\n` +
        `• [b]Transférer[/b] un message (menu ⋯) dans une autre conversation ; [b]recherche dans tous tes messages[/b] : tape 3 lettres ou plus dans la zone de recherche de la liste, un clic sur un résultat t'amène au message ; [b]aperçu des liens[/b] (titre et description, sans image) récupéré par le serveur, désactivable.\n` +
        `• [b]Présentation[/b] (🔔 de la liste, réglage de cet appareil) : bulles ou [b]lignes compactes[/b] (par défaut dans les canaux publics), taille du texte, avatars. Les pseudos du staff sont colorés avec une étiquette (ADMIN, MOD...) et les brouillons sont gardés même après un rechargement.\n` +
        `• [b]@pseudo[/b] : en tapant @ puis quelques lettres, une liste propose les membres ; la personne est notifiée (catégorie « Messages et mentions »). Ça marche aussi dans le [b]forum, les commentaires, les nouvelles et les suggestions[/b], où le @pseudo devient un lien vers le profil.\n\n` +
        `[b]Mettre un membre en sourdine, signaler, bannir[/b]\n` +
        `Le menu ⋯ d'un message ouvre trois actions. [b]🔇 Mettre en sourdine[/b] : pour la durée de ton choix, tu ne vois plus les messages de ce membre (il n'est pas prévenu) ; tu les réactives dans Profil > Compte > « Membres en sourdine ». [b]🚩 Signaler[/b] : le message part au staff avec ton motif. [b]🚫 Bannir du chat[/b] (modération) : raison, durée, ce canal ou tous les canaux ; le membre voit la raison et la date de fin. Dans le panneau ⓘ d'un canal, les membres en ligne sont classés par rang.\n\n` +
        `Le menu ⋯ d'une conversation permet de l'épingler, de la mettre en sourdine ou de l'archiver. Les messages importants peuvent être épinglés (25 maximum par conversation).\n\n` +
        `[b]Les canaux publics[/b]\n` +
        `Des salons ouverts à toute la communauté (« Général » est le principal). Lis le message du jour en haut du canal : il rappelle ses règles.\n\n` +
        `Référence complète : [url=/wiki/messenger]Messenger : discussions, groupes et canaux[/url].`,
    },
    {
      title: 'Telegram : rejoindre le groupe et relier ton compte',
      slug: 'guide-telegram',
      keywords: 'telegram, groupe, robot, bot, lier, compte, code, /lier, annonces, freeleech, chat, discussion',
      content:
        `Seeduction a un groupe Telegram : tu peux y discuter avec les autres membres et y recevoir les annonces du site. Ce guide explique comment le rejoindre et, si tu veux, relier ton compte pour que ton chat Telegram et le Messenger du site ne fassent qu'un.\n\n` +
        `[b]Rejoindre le groupe[/b]\n` +
        `Clique sur le [b]logo Telegram[/b] en haut du site (à côté des notifications), ou ouvre [b]Telegram[/b] dans le menu de ton compte (la tuile Telegram de l'accueil fonctionne aussi) : la page propose [b]Rejoindre sur Telegram[/b]. Le groupe est privé : le lien est réservé aux membres de Seeduction, ne le partage pas. L'équipe peut valider chaque entrée.\n\n` +
        `[b]Ce que tu reçois dans le groupe[/b]\n` +
        `• Les [b]nouvelles[/b] du site, le début de chaque [b]freeleech global[/b] et, si l'équipe l'a activé, les [b]nouveaux torrents[/b] (jamais le contenu adulte).\n` +
        `• Le chat : ce que tu écris dans le groupe peut apparaître dans le canal « Telegram » du Messenger, et inversement.\n\n` +
        `[b]Relier ton compte (facultatif)[/b]\n` +
        `Sans lien, tu lis et tu écris sur Telegram normalement, mais tes messages ne sont pas transmis au site. Avec le lien, ils arrivent dans le Messenger sous ton pseudo Seeduction, avec tes vrais droits (si tu es banni ou en mode lent, ça s'applique aussi).\n` +
        `1. Page [b]Telegram[/b] > [b]Générer mon code[/b] (valable 15 minutes, utilisable une seule fois).\n` +
        `2. Clique sur [b]Ouvrir Telegram et lier[/b] : le robot s'ouvre, appuie sur « Démarrer ». Ou envoie-lui toi-même en message privé : [b]/lier TONCODE[/b].\n` +
        `3. Le robot confirme « Compte lié ». La page se met à jour toute seule.\n` +
        `Tu peux aussi envoyer la commande dans le groupe : le robot supprime ton message pour ne pas montrer le code. Le plus discret reste le message privé.\n\n` +
        `[b]Ce qui est copié, ce qui ne l'est pas[/b]\n` +
        `• Copiés : texte, images (et GIF du site), réponses, modifications et suppressions.\n` +
        `• Pas copiés : fichiers, messages vocaux, vidéos et autocollants (le site indique seulement qu'il y en avait un).\n` +
        `• Un torrent adulte partagé dans le chat n'est jamais détaillé sur Telegram.\n\n` +
        `[b]Ta vie privée[/b]\n` +
        `Quand tu écris dans le canal « Telegram » du Messenger, ton message part dans le groupe Telegram, qui est un service extérieur à Seeduction. N'y écris rien que tu ne dirais pas dans un groupe. Ton pseudo Telegram n'est visible que de l'équipe (page d'administration), pas des autres membres du site. Tu peux retirer le lien à tout moment depuis la page Telegram.\n\n` +
        `[b]Ça ne marche pas ?[/b]\n` +
        `• « Code invalide ou expiré » : génère un nouveau code et envoie-le sans le modifier (il n'y a ni 0, ni O, ni 1, ni I, pour éviter les confusions).\n` +
        `• « Déjà lié à un autre compte » : ce compte Telegram est relié à un autre compte Seeduction. Demande à l'équipe de retirer l'ancien lien.\n` +
        `• Tes messages n'arrivent pas : vérifie que tu as bien relié ton compte, et lis la réponse du robot dans le groupe (mode lent, compte limité...).\n` +
        `• Le robot ne répond pas en privé : écris-lui d'abord /start depuis son profil.`,
    },
    {
      title: 'Suggestions : proposer une idée et voter',
      slug: 'guide-suggestions',
      keywords: 'suggestion, idée, amélioration, voter, vote, proposer, demande de fonctionnalité, retour, feedback, à l\'étude, planifiée',
      content:
        `La page [b]Suggestions[/b] (menu du haut) sert à améliorer Seeduction ensemble : un membre propose une idée, les autres votent. Plus une suggestion a de votes, plus elle monte dans la liste et plus elle a de chances d'être réalisée.\n\n` +
        `[b]Proposer une suggestion[/b]\n` +
        `1. Clique sur [b]+ Proposer une suggestion[/b].\n` +
        `2. Donne un titre court et clair, choisis la catégorie (site, torrents, messagerie, lecteur, communauté, bonus...) et explique ton idée : ce qui manque ou te gêne, comment l'améliorer, pourquoi ce serait utile aux autres.\n` +
        `3. Pendant que tu écris, le site te montre les [b]suggestions qui ressemblent à la tienne[/b] : si l'idée existe déjà, vote pour elle plutôt que d'en créer une nouvelle (les votes comptent plus quand ils sont regroupés).\n` +
        `Tu peux proposer 3 suggestions par jour et en avoir 15 en cours. Un [b]bug[/b] ? Utilise plutôt le forum « Bugs et problèmes » ou le [url=/wiki/guide-support]Support[/url].\n\n` +
        `[b]Voter[/b]\n` +
        `Clique sur le bouton ▲ à gauche d'une suggestion. Un compte = un vote, que tu peux retirer en recliquant. Ta propre suggestion compte pour un premier vote. Les votes sont fermés quand une suggestion est réalisée, refusée ou en doublon.\n\n` +
        `[b]Ce que deviennent les suggestions[/b]\n` +
        `• 💡 [b]Proposée[/b] : elle attend des votes. Une barre montre où elle en est.\n` +
        `• 🔎 [b]À l'étude[/b] : elle passe ici [b]toute seule[/b] quand elle atteint le nombre de votes réglé par les administrateurs (10 par défaut), et l'équipe est prévenue.\n` +
        `• 🗓️ [b]Planifiée[/b], 🛠️ [b]En cours[/b], ✅ [b]Réalisée[/b] : l'équipe la fait avancer, avec un message pour expliquer ce qui est prévu. Une suggestion planifiée ou en cours apparaît automatiquement dans la section [b]« À venir »[/b] de la page [url=/roadmap]Roadmap[/url], avec son nombre de votes, jusqu'à ce qu'elle soit réalisée : elle en disparaît alors toute seule et le changement se retrouve dans le journal des modifications.\n` +
        `• ⛔ [b]Refusée[/b] : l'équipe explique pourquoi.\n` +
        `• 🔁 [b]Doublon[/b] : elle est regroupée avec une autre suggestion, et [b]tes votes sont transférés[/b] sur celle-ci.\n` +
        `Tu reçois une [b]notification[/b] à chaque changement de statut d'une suggestion pour laquelle tu as voté (ou que tu as proposée), et quand quelqu'un commente la tienne.\n\n` +
        `[b]Commenter, modifier, supprimer[/b]\n` +
        `Sous chaque suggestion, tu peux ajouter un avis ou un cas d'usage. Tu peux modifier ta suggestion tant qu'elle est « proposée », et la supprimer tant qu'elle n'a ni vote des autres ni commentaire.\n\n` +
        `[b]Retrouver tes suggestions[/b]\n` +
        `Les filtres de la page permettent de ne voir que [b]mes suggestions[/b] ou celles [b]où j'ai voté[/b], de chercher par mot, de filtrer par catégorie et de trier par votes, nouveautés ou commentaires. L'onglet « Réalisées » montre ce qui a déjà été fait grâce à vous.`,
    },
    {
      title: 'Forum, nouvelles et commentaires',
      slug: 'guide-forum-nouvelles',
      keywords: 'forum, nouvelles, annonces, commentaires, réactions, sujet, répondre, éditeur, mise en forme, correction automatique',
      content:
        `Pour échanger avec la communauté et suivre l'actualité du site.\n\n` +
        `[b]Les nouvelles[/b]\n` +
        `La page [b]Nouvelles[/b] annonce ce qui change : 📯 nouveautés, 🆕 mises à jour, 🎉 événements, 🛠️ maintenances et ⚠️ informations importantes. Une pastille rouge dans le menu compte celles que tu n'as pas lues. Tu peux filtrer par type, chercher un mot, [b]réagir[/b] avec un émoji (une seule réaction par nouvelle) et [b]commenter[/b]. Détails : [url=/wiki/les-nouvelles]Les nouvelles[/url].\n\n` +
        `[b]Le forum[/b]\n` +
        `1. Ouvre [b]Forum[/b] dans le menu et choisis une catégorie, puis un forum.\n` +
        `2. Pour répondre, ouvre un sujet et écris dans la zone en bas. Pour lancer une discussion, clique sur le bouton de nouveau sujet.\n` +
        `3. Les sujets [b]épinglés[/b] en haut sont importants (règles, annonces). Un sujet [b]verrouillé[/b] n'accepte plus de réponses.\n` +
        `4. Dans un forum d'entraide (✅), l'auteur du sujet marque la réponse qui l'a aidé avec « C'est la solution » : le sujet devient [b]Résolu[/b]. Le bouton [b]🔔 Suivre[/b] te prévient de chaque réponse ; la pastille rouge de « Forums » compte les sujets non lus, et « ✓ Marquer comme lu » les efface. Certains forums sont réservés à un rang, aux uploaders, aux donateurs ou au 18+ : la page dit toujours pourquoi tu ne peux pas y écrire.\n\n` +
        `[b]Écrire avec l'éditeur[/b]\n` +
        `Tous les champs de texte (forum, commentaires, messages, nouvelles) utilisent le même éditeur : gras, italique, listes, citations, images. Le français est [b]corrigé pendant que tu écris[/b] (accents courants, majuscules, guillemets « », espace avant ? et !) : voir [url=/wiki/notes-merci-commentaires]Notes, Merci et commentaires[/url].\n\n` +
        `[b]Coller depuis ailleurs[/b] : ce que tu copies d'une page web, de Word, de Google Docs ou d'un courriel garde sa mise en forme quand tu le colles (gras, italique, souligné, barré, titres, listes, citations, liens, images et couleurs lisibles). Le texte est nettoyé : aucune police, taille, couleur foncée ni fond de l'autre page, et rien d'exécutable. Dans le chat privé, la mise en forme devient celle du chat (gras, italique, barré, citation) et un lien garde son adresse. Du [b]Markdown[/b] collé (titres #, **gras**, listes, liens, blocs de code) est lui aussi converti. Du code copié depuis un éditeur reste du texte simple.\n\n` +
        `[b]Commenter un torrent[/b]\n` +
        `Sur la fiche, l'onglet [b]Commentaires[/b] sert à poser une question, signaler un souci avec le fichier ou remercier. Tu peux aussi noter (étoiles) et dire merci (👍).\n\n` +
        `[b]Bonnes manières[/b]\n` +
        `Respecte le [url=/wiki/reglement-general]règlement[/url]. Un message inapproprié ? Utilise le bouton de signalement ([url=/wiki/signaler-un-probleme]Signaler un problème[/url]) plutôt que de répondre.`,
    },
    {
      title: 'Membres fondateurs',
      slug: 'guide-fondateurs',
      keywords: 'fondateur, fondateurs, bêta, beta, statut, pseudo en or, salon, avantages, invitations, jetons freeleech',
      content:
        `Les [b]membres fondateurs[/b] sont les membres de la bêta qui ont aidé à bâtir Seeduction. Ce guide explique le statut, ses avantages et comment il est attribué.\n\n` +
        `[b]Le statut[/b]\n` +
        `Leur pseudo [b]brille en or[/b] partout sur le site (chat, forum, profil, classements), avec le badge [b]🏅 Fondateur[/b] et une place sur le [url=/fondateurs]mur des fondateurs[/url] (menu Communauté).\n\n` +
        `[b]Les avantages[/b]\n` +
        `• Un [b]salon de chat privé[/b] réservé aux fondateurs : le bouton se trouve sur la page [url=/fondateurs]Fondateurs[/url].\n` +
        `• [b]3 invitations de plus[/b] que celles de ton rang.\n` +
        `• Ton [b]rang est protégé[/b] : il ne baisse jamais à cause d'une inactivité (il monte normalement).\n` +
        `• [b]3 jetons freeleech par an[/b], versés à l'arrivée du statut puis chaque année.\n` +
        `• [b]+5 % de points[/b] gagnés en seedant, en permanence.\n` +
        `• [b]Un changement de pseudo gratuit[/b] (une seule fois ; tu es déconnecté ensuite pour que le nouveau pseudo s'affiche partout).\n` +
        `• Les nouveautés annoncées en premier dans le salon.\n\n` +
        `[b]Comment le statut est attribué[/b]\n` +
        `Il est réservé aux membres inscrits [b]avant la fin de la bêta[/b] et qui ont été [b]actifs[/b] : le site propose les candidats d'après leur activité (jours de connexion, messages au forum et commentaires, torrents envoyés, suggestions et billets de support, temps de seed, et une présence récente), puis l'administration [b]valide chaque fondateur[/b] (Admin > Fondateurs). Le statut peut être retiré par l'administration.`,
    },
    {
      title: 'Rejoindre ou suivre une Team',
      slug: 'guide-teams',
      keywords: 'team, équipe, postuler, candidature, chef, officier, recrutement, release group',
      content:
        `Une team est un groupe de membres (souvent des releasers) avec un chef et des officiers. Ce guide montre comment en rejoindre une.\n\n` +
        `[b]Étape 1 : explorer les teams[/b]\n` +
        `Ouvre la page [b]Teams[/b] (menu) : chaque team affiche son chef, ses membres, son upload cumulé et si elle [b]recrute[/b].\n\n` +
        `[b]Étape 2 : postuler[/b]\n` +
        `1. Ouvre la page de la team et lis ce qu'elle attend de ses candidats.\n` +
        `2. Écris un message de présentation et envoie ta candidature.\n` +
        `3. Tu peux avoir 3 candidatures en attente et la retirer à tout moment. Tu es prévenu de la réponse.\n\n` +
        `[b]Règles à connaître[/b]\n` +
        `• Un compte ne peut appartenir qu'à [b]une seule team[/b] : quitte la tienne avant d'en rejoindre une autre.\n` +
        `• Le chef et ses officiers acceptent ou refusent les candidatures. Ta team s'affiche sur ton profil.\n\n` +
        `[b]La page d'une team (chef et officiers)[/b]\n` +
        `Le chef personnalise sa team : [b]logo[/b], [b]bannière[/b], slogan, couleur et [b]objectif de releases par mois[/b] (bouton « Modifier la team »). Le chef et les officiers publient des [b]annonces et nouvelles[/b] (annonce, nouvelle, recrutement, événement) : à chaque publication, le chef choisit « [b]Ma team seulement[/b] » ou « [b]Tous les membres du site[/b] » (ces dernières s'affichent aussi en haut de la page Teams) ; la team est prévenue à la publication. Les membres ont un [b]tableau de bord[/b] : membres en ligne, releases et volume du mois, objectif, activité récente, contributions ; le chef et les officiers y voient aussi la [b]santé de la team[/b] (torrents à 1-2 seeders, hit & run ouverts, membres inactifs).\n\n` +
        `[b]Suivre une team, chat et historique[/b]
` +
        `Le bouton [b]🔔 Suivre[/b] d'une team te prévient (notification) de ses nouvelles releases approuvées. Les membres ont aussi un [b]💬 Chat de la team[/b] (une conversation privée réservée à la team, à jour des arrivées et des départs) et un [b]historique[/b] des arrivées, des départs et des changements de rôle.

` +
        `[b]Le mur de la team[/b]\n` +
        `Sous les annonces, la page de la team a son [b]mur[/b] : les membres de la team y publient un message, une image, un lien ou un torrent, et les autres réagissent (👍 ❤️ 😂 😮 😢 🔥) et commentent. À chaque publication, tu choisis [b]Ma team seulement[/b] (par défaut) ou [b]Tous les membres du site[/b]. Le chef et les officiers peuvent supprimer n'importe quelle publication. Les membres anonymes dans la team apparaissent « Anonyme ». Le mur n'est [b]jamais visible hors du site[/b].\n\n` +
        `[b]Anonymat dans la team[/b]\n` +
        `Dans Profil > Compte > [b]Mon anonymat[/b], tu peux te cacher : sur tout le site, sur les torrents que tu envoies (par défaut) et dans ta team. Le chef peut aussi rendre un membre — lui compris — anonyme dans la team (bouton 🕶️ Anonymat) : les autres membres voient « Anonyme », seuls le chef, les officiers et l'équipe du site voient le nom.\n\n` +
        `[b]Les teams détectées automatiquement[/b]\n` +
        `Quand une release est partagée, le site lit le nom de la team à la fin du titre (« …x264-TOXIC ») et crée sa page, sans propriétaire. Si tu en fais vraiment partie, ouvre la page de la team pour en demander la reprise. Dans la vue groupée, un badge d'équipe n'apparaît que si toutes les versions affichées viennent de la même.\n\n` +
        `Référence : [url=/wiki/teams]Teams[/url].`,
    },
    {
      title: 'Obtenir de l\'aide : wiki, chat Support et billets',
      slug: 'guide-support',
      keywords: 'aide, support, billet, ticket, assistant, contacter le staff, signaler, wiki, question, problème',
      isFaq: true,
      content:
        `Besoin d'un coup de main ? Voici comment obtenir une réponse le plus vite possible.\n\n` +
        `[b]1. Cherche dans le wiki (2 minutes)[/b]\n` +
        `La barre de recherche du [url=/wiki]wiki[/url] renvoie les articles les plus proches de ta question. Les [url=/wiki]guides du centre d\'aide[/url] expliquent pas à pas les grandes fonctions. Beaucoup de réponses y sont déjà : ratio, hit & run, envoi, lecteur, compte…\n\n` +
        `[b]2. Pose ta question à l'assistant[/b]\n` +
        `Dans le Messenger, le canal [b]#Support[/b] est tenu par l'assistant Seeduction, qui répond tout de suite en s'appuyant sur le wiki. Sous sa réponse : « ✅ Ça règle mon problème » ou « 🙋 Demander l'aide de l'équipe ».\n\n` +
        `[b]3. Parle à l'équipe[/b]\n` +
        `Clique sur « Demander l'aide de l'équipe » (ou écris que tu veux parler à quelqu'un) : l'équipe est prévenue et te répond dans le canal.\n\n` +
        `[b]4. Ouvre un billet pour un suivi privé[/b]\n` +
        `Un billet est une conversation privée avec l'équipe. Choisis une catégorie, donne un titre clair et décris le problème avec le plus de détails possible (captures d'écran acceptées, 4 maximum). Tu es prévenu quand l'équipe répond. Une fois résolu, tu peux noter le support.\n\n` +
        `[b]Un bon message de support contient[/b]\n` +
        `• ce que tu essayais de faire, ce qui s'est passé, le message d'erreur exact ;\n` +
        `• le torrent concerné (lien) ;\n` +
        `• ton client torrent et sa version, ou l'outil utilisé (Sonarr, Prowlarr…) ;\n` +
        `• ce que tu as déjà essayé. Ne donne jamais ton mot de passe, ta passkey ni ta clé API.\n\n` +
        `[b]Signaler un contenu ou un membre[/b]\n` +
        `Utilise le bouton de signalement (sur un torrent, un message, un profil) : le staff est prévenu avec le lien et le motif ([url=/wiki/signaler-un-probleme]Signaler un problème[/url]).\n\n` +
        `Référence : [url=/wiki/support-chat-et-billets]Support : chat en direct et billets[/url].`,
    },
    {
      title: 'Sécuriser ton compte : 2FA, mot de passe, courriel',
      slug: 'guide-compte-securite',
      keywords: 'sécurité, 2fa, double authentification, totp, authenticator, codes de secours, mot de passe, courriel, passkey, clé api',
      isFaq: true,
      content:
        `Ton compte porte ton ratio, tes points et ta passkey : ça vaut la peine de le protéger. Compte 5 minutes.\n\n` +
        `[b]1. Choisir un bon mot de passe[/b]\n` +
        `Un mot de passe long et unique (une phrase). Ne le réutilise pas sur un autre site. Un gestionnaire de mots de passe aide beaucoup.\n\n` +
        `[b]2. Activer la double authentification (2FA)[/b]\n` +
        `1. Installe une application d'authentification (Google Authenticator, Authy, Microsoft Authenticator…).\n` +
        `2. Va dans [b]Profil > Sécurité[/b] et lance l'activation de la 2FA : un code QR s'affiche.\n` +
        `3. Scanne-le avec l'application, puis saisis le code à 6 chiffres qu'elle affiche pour valider.\n` +
        `4. [b]Garde précieusement les codes de secours[/b] affichés à l'activation (imprime-les ou mets-les dans ton gestionnaire) : ils te permettent de te reconnecter si tu perds ton téléphone. Le staff ne peut pas désactiver ta 2FA sans une procédure de vérification d'identité.\n\n` +
        `[b]3. Changer ton mot de passe ou ton courriel[/b]\n` +
        `Depuis Profil > Sécurité, il faut ton mot de passe actuel (et ton code 2FA) puis un code à 6 chiffres reçu par courriel. Pour un nouveau courriel, le code part vers la [i]nouvelle[/i] adresse et l'[i]ancienne[/i] reçoit une alerte. Un changement que tu n'as pas fait ? Préviens le staff tout de suite.\n\n` +
        `[b]4. Mot de passe oublié[/b]\n` +
        `Sur la page de connexion, « Mot de passe oublié » envoie un lien par courriel (usage unique, durée limitée).\n\n` +
        `[b]5. Protéger ta passkey et tes clés API[/b]\n` +
        `• Ta passkey est dans chaque fichier .torrent que tu télécharges : ne partage pas ces fichiers.\n` +
        `• Tes clés API (Profil > Développeur) permettent à des outils de télécharger en ton nom : donne-leur le minimum de portées, une clé par outil, et révoque celles que tu n'utilises plus ([url=/wiki/guide-api-et-cles]Comprendre l'API[/url]).\n\n` +
        `[b]6. Surveiller[/b]\n` +
        `Si tu vois des téléchargements que tu n'as pas faits (page Mon activité), change ton mot de passe, révoque tes clés et contacte le staff ([url=/wiki/guide-support]Obtenir de l'aide[/url]).\n\n` +
        `Référence : [url=/wiki/connexion-et-securite]Connexion, mot de passe oublié et 2FA[/url].`,
    },
    {
      title: 'Compte famille : profils et NIP',
      slug: 'guide-compte-famille',
      keywords: 'famille, profil, nip, pin, enfant, parent, contrôle parental, droits, supervision, qui est-ce',
      content:
        `Le compte famille permet à plusieurs personnes d'utiliser Seeduction avec un seul compte, chacune avec son profil. Pratique pour des enfants, un conjoint ou des colocs, avec un contrôle parental.\n\n` +
        `[b]Activer et créer des profils[/b]\n` +
        `1. Clique sur [b]👨‍👩‍👧 Famille[/b] (visible depuis le profil principal). Avec le menu de gauche, il est sous ton nom ; avec la barre du haut, clique sur ton nom (menu du compte).\n` +
        `2. Si tu veux, choisis un [b]NIP à 4 chiffres[/b] pour toi (facultatif, mais conseillé si des enfants utilisent le compte).\n` +
        `3. Crée jusqu'à 4 profils en tout (le tien compris) : nom, avatar et, au choix, un NIP.\n` +
        `Avec [b]🎨 Avatar[/b], choisis parmi plus de 150 dessins (portraits, paysages, passions, emblèmes pour les adultes ; animaux, personnages, robots et monstres, objets) ou envoie ta photo. La même collection est proposée dans [b]Mon profil[/b].\n\n` +
        `[b]Utiliser les profils[/b]\n` +
        `À chaque connexion, après le mot de passe, l'écran [b]« Qui est-ce ? »[/b] demande le profil (et son NIP s'il en a un). Pour changer de profil : [b]↔ Changer de profil[/b]. Après 5 NIP erronés, le profil est verrouillé 10 minutes.\n\n` +
        `[b]Régler les droits de chaque profil[/b]\n` +
        `Avec le bouton [b]🔑 Droits[/b], le profil principal décide pour chacun : contenu adulte, envoi de torrents, dépense des points, téléchargement, messagerie, commentaires et forum. La case [b]🧒 contenu pour enfants seulement[/b] limite Seeduction TV aux films et séries pour enfants quand ce profil est choisi.\n\n` +
        `[b]Ce qui est commun et ce qui est personnel[/b]\n` +
        `• Commun : ratio, upload, seed, hit & run, passkey, points, invitations, mot de passe, 2FA, courriel, clés API (seul le profil principal y touche).\n` +
        `• Propre à chaque profil : messagerie et amis, favoris, collections, commentaires, notes, notifications, affichage et recommandations.\n\n` +
        `[b]Superviser[/b]\n` +
        `Le profil principal voit un journal d'activité (connexions, téléchargements, recherches, commentaires…) et peut lire les conversations de chaque profil. Préviens les membres de ta famille. Un profil peut être bloqué puis débloqué.\n` +
        `L'onglet [b]Visionnement[/b] montre ce que chaque profil a regardé dans Seeduction TV : titre, épisode, avancement, date du dernier visionnement. Le contenu adulte n'y figure pas.\n\n` +
        `Référence : [url=/wiki/compte-famille]Compte famille : profils et NIP[/url].`,
    },
  ],
};

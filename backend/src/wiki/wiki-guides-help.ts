/**
 * Les pages ajoutées avec le centre d'aide (sujets qui n'avaient pas d'article) et les pages qui reçoivent les sections des guides
 * découpés : celles-ci n'ont ici que leur présentation et leur « Voir aussi » (voir wiki-help.ts).
 */
import type { WikiSeedArticle } from './wiki-seed';

const page = (slug: string, title: string, keywords: string, ...blocks: string[]): WikiSeedArticle => ({ slug, title, keywords, content: blocks.join('\n\n') });
const see = (...links: [string, string][]) => `[b]Voir aussi[/b]\n${links.map(([slug, label]) => `• [url=/wiki/${slug}]${label}[/url]`).join('\n')}`;

const SDTV: [string, string][] = [
  ['guide-cinema', 'Accès et première lecture'],
  ['guide-installer-sdtv', 'Installer l\'application'],
  ['guide-sdtv-lecture', 'La lecture : qualité, langue, blocages'],
  ['guide-sdtv-tele', 'Sur la télé et la box'],
  ['guide-sdtv-catalogue', 'Le catalogue'],
  ['guide-sdtv-famille', 'Profils et enfants'],
];
const sdtv = (self: string) => see(...SDTV.filter(([s]) => s !== self));

export const GUIDES_HELP: WikiSeedArticle[] = [
  page('guide-sdtv-lecture', 'Seeduction TV : la lecture (qualité, langue, blocages)', 'lecteur, bloque, coupe, qualité, langue, vfq, sous-titres, sdtv',
    'Tout ce qui se passe pendant que tu regardes : la qualité, la langue, les génériques, et quoi faire si la lecture bloque.',
    sdtv('guide-sdtv-lecture')),
  page('guide-sdtv-tele', 'Seeduction TV sur la télé et la box', 'télévision, box, android tv, fire tv, télécommande, accueil, hockey, autorisations, sdtv',
    'Ce qui est propre à la télé : la télécommande, l\'accueil, les autorisations demandées et les matchs de hockey.',
    sdtv('guide-sdtv-tele')),
  page('guide-sdtv-catalogue', 'Seeduction TV : trouver quoi regarder', 'catalogue, films, séries, où regarder, québec, images, sdtv',
    'Les informations qui aident à choisir un film ou une série dans l\'application.',
    sdtv('guide-sdtv-catalogue')),
  page('guide-sdtv-famille', 'Seeduction TV : profils et enfants', 'famille, profils, enfants, nip, qui regarde, sdtv',
    'Chaque personne de la maison peut avoir son profil, et les enfants leur propre section.',
    see(['guide-compte-famille', 'Créer les profils sur le site'], ['guide-cinema', 'Accès et première lecture'])),
  page('guide-sdtv-xxx', 'Seeduction TV : section pour adultes', 'xxx, adulte, nip, studios, sdtv',
    'La section pour adultes est masquée tant que tu ne l\'as pas activée.',
    see(['vie-privee', 'Contenu adulte et vie privée'], ['guide-cinema', 'Accès et première lecture'])),

  page('guide-appareils', 'Piloter tes appareils depuis le site', 'télécommande, appareils, mon espace, à distance, lancer sur la télé, statistiques de visionnage',
    'La page [url=/appareils]Mon espace Seeduction TV[/url] montre tes appareils et ce qui joue, et permet de les piloter depuis ton ordinateur ou ton téléphone.',
    '[b]Ce qu\'il faut[/b]\n• Seeduction TV installée et ouverte sur l\'appareil à piloter.\n• Un appareil hors ligne ne peut pas être piloté : ouvre l\'application dessus d\'abord.',
    '[b]Piloter une lecture[/b]\n• Lecture ou pause.\n• Reculer ou avancer de 10 ou 30 secondes.\n• Arrêter la lecture.\n• Quand rien ne joue, choisis un titre sur la page et appuie sur [b]Lancer[/b] : il démarre sur l\'appareil.',
    see(['guide-installer-sdtv', 'Installer l\'application'], ['reprise-et-statut-en-train-de-regarder', 'Reprendre une lecture'])),

  page('guide-fetes', 'Noël et les fêtes', 'noël, halloween, pâques, fêtes, événements, décors, voir plus de noël, hockey score',
    'Pendant une fête, le site change de décor et met en avant les films et les séries de circonstance.',
    '[b]Le catalogue de la fête[/b]\n• Sur l\'accueil, le lien [b]Voir plus[/b] de la rangée de la fête ouvre la liste complète, avec tous les épisodes des séries.\n• Le catalogue des films et des séries a aussi un onglet pour la fête, sur le site et dans Seeduction TV.\n• Hors de la fête, ces liens n\'apparaissent pas.',
    see(['guide-decouvrir', 'Découvrir et parcourir'], ['guide-personnaliser', 'Personnaliser le site'])),

  page('guide-amis-fil', 'Amis, fil des membres et messages privés', 'amis, ajouter un ami, mur, fil, publications, message privé, bloquer, sourdine, dernière connexion',
    'Comment retrouver des membres, partager avec eux et décider qui peut te joindre.',
    '[b]Ajouter un ami[/b]\nSur la page [url=/friends]Amis[/url], tape son nom d\'utilisateur et envoie la demande (ou fais-le depuis son profil). Tes demandes reçues et envoyées sont sur la même page.',
    '[b]Qui peut t\'écrire[/b]\n• Dans [b]Mon profil > Compte[/b], choisis qui peut t\'envoyer un message privé sans être ton ami.\n• Tu peux mettre un membre en sourdine dans le chat : ses messages n\'apparaissent plus chez toi.',
    see(['guide-messenger', 'Messenger : les gestes essentiels'], ['statut-de-presence', 'Statut de présence'], ['vie-privee', 'Vie privée'])),

  page('guide-decouvrir', 'Découvrir : quoi télécharger ou regarder', 'découvrir, nouveautés, populaires, recommandations, idées, tendances',
    'Pas d\'idée précise ? La page [url=/decouvrir]Découvrir[/url] propose ce qui vaut le coup d\'œil.',
    '[b]Ce qu\'on y trouve[/b]\n• Les nouveautés et les torrents les plus populaires.\n• Des recommandations selon ce que tu aimes.\n• Les torrents en freeleech.\n• Les torrents à seeder, qui ont besoin de monde.',
    '[b]Filtrer[/b]\nChoisis la période (24 heures, cette semaine, ce mois ou tout). La liste s\'affiche comme dans [url=/browse]Parcourir[/url], avec le même choix d\'affichage, et se charge au fil du défilement.',
    see(['guide-trouver', 'Recherche et filtres'], ['guide-alertes', 'Alertes de recherche'], ['guide-fetes', 'Noël et les fêtes'])),

  page('guide-soutenir', 'Soutenir le site : dons et avantages', 'don, donateur, soutenir, paiement, avantages, cœur, mur des donateurs, paliers',
    'Les dons paient le serveur. Tout se passe sur la page [url=/soutenir]Soutenir[/url] ; les dons sont facultatifs.',
    '[b]Comment donner[/b]\n1. Fais ton don avec un des liens de la page [url=/soutenir]Soutenir[/url].\n2. Écris [b]ton pseudo précédé d\'un @[/b] dans le message du don.\n3. Si le pseudo est reconnu, tes avantages s\'activent seuls et tu reçois une notification ; sinon l\'équipe crédite ton don, en général dans la journée.\nLa page affiche les consignes à jour et l\'objectif du mois.',
    '[b]Les avantages[/b]\nIls dépendent du palier et sont listés sur la page Soutenir (par exemple : freeleech personnel, hit & run désactivé, invitations, accès à Seeduction TV). Les avantages d\'un nouveau don s\'ajoutent à ceux en cours.',
    '[b]Ton statut de donateur[/b]\n• Un ❤️ apparaît à côté de ton pseudo ; à la fin de la période, il devient 🤍 et ne disparaît jamais.\n• Tu choisis si ton pseudo figure sur le mur des donateurs.',
    see(['cadeau-de-bienvenue', 'Le cadeau de bienvenue'], ['freeleech', 'Le freeleech'], ['guide-cinema', 'Accès à Seeduction TV'])),

  page('guide-signaler', 'Signaler un problème ou bloquer un membre', 'signaler, signalement, plainte, abus, bloquer, harcèlement, fichier mauvais, faux torrent',
    'Le bouton [b]🚩 Signaler[/b] envoie le problème à l\'équipe.',
    '[b]Signaler[/b]\n• Un torrent : sur sa fiche (fichier qui ne correspond pas, mauvaise qualité annoncée, contenu interdit).\n• Un commentaire, un message du forum ou du mur : le 🚩 à côté.\n• Un membre : sur son profil.\nExplique en quelques mots ce qui ne va pas, puis Envoyer. L\'équipe est la seule à le voir.',
    '[b]Bloquer un membre[/b]\nDans la [url=/messages]messagerie[/url], tu peux bloquer quelqu\'un ou réserver tes messages à tes amis.',
    see(['guide-messenger', 'La messagerie'], ['guide-support', 'Contacter l\'équipe'])),

  page('guide-passkey', 'Ta passkey : la protéger, et quoi faire si elle a fuité', 'passkey, clé secrète, announce, fuite, volée, partagée, compromise, régénérer, nouvelle passkey',
    'Ta passkey est la clé secrète cachée dans l\'adresse d\'annonce de chacun de tes .torrent. Celui qui l\'a peut télécharger à ton nom : c\'est ton ratio et ton compte qui paient.',
    '[b]Où la voir[/b]\nDans [url=/profile]Mon profil[/url], onglet [b]Développeur[/b].',
    '[b]La protéger[/b]\n• Ne donne jamais ta passkey ni un fichier .torrent téléchargé sur Seeduction : il la contient.\n• Avant de coller un journal de ton client ou une capture d\'écran quelque part, cache l\'adresse d\'annonce.\n• Le personnel ne te la demandera jamais.',
    '[b]Si elle a fuité[/b]\n1. Ouvre un billet au [url=/support]Support[/url] tout de suite : un administrateur en génère une nouvelle. L\'ancienne cesse de fonctionner.\n2. Dans ton client, remplace l\'adresse d\'annonce des torrents que tu seedes, ou retélécharge leurs .torrent depuis le site.\n3. Si tu as aussi montré une [b]clé API[/b], supprime-la dans [b]Mon profil > Développeur[/b] et crées-en une autre.\n4. Change ton mot de passe s\'il a pu être vu.',
    see(['guide-compte-securite', 'Sécuriser ton compte'], ['guide-api-et-cles', 'Les clés API'], ['fair-play-anti-triche', 'Fair-play'])),

  page('guide-vpn', 'Utiliser un VPN', 'vpn, adresse ip, confidentialité, proxy, seedbox',
    'Un VPN est permis : aucune règle du site ne l\'interdit.',
    '[b]Bien l\'utiliser[/b]\n• Garde une adresse stable quand c\'est possible, plutôt qu\'un VPN qui change sans arrêt.\n• Un téléphone ou un VPN qui change de réseau n\'est pas traité comme une passkey partagée.\n• Ne donne jamais ta passkey à quelqu\'un.',
    '[b]Si tu partages moins depuis que tu l\'as activé[/b]\nBeaucoup de VPN ne laissent pas entrer les connexions : moins de membres peuvent te rejoindre. Voir [url=/wiki/guide-port-connectable]Ouvrir le port[/url].',
    see(['guide-port-connectable', 'Ouvrir le port'], ['guide-passkey', 'Protéger ta passkey'], ['fair-play-anti-triche', 'Fair-play'])),

  page('guide-port-connectable', 'Ouvrir le port pour mieux partager', 'port, connectable, pare-feu, routeur, box, redirection, upnp, pas d\'upload, personne ne télécharge chez moi',
    'Si les autres membres peuvent entrer en connexion avec ton client, tu envoies à plus de monde et ton ratio monte plus vite.',
    '[b]Savoir où tu en es[/b]\nLe site ne l\'affiche pas : regarde ton client. Dans qBittorrent, l\'icône au bas de la fenêtre dit si les connexions entrantes passent ; un symbole de pare-feu veut dire que non.',
    '[b]Ouvrir le port[/b]\n1. Dans les options de connexion de ton client, note le port d\'écoute.\n2. Autorise ton client dans le pare-feu de l\'ordinateur.\n3. Sur ton routeur, active l\'UPnP, ou redirige ce port vers ton ordinateur.\n4. Redémarre le client et revérifie l\'icône.',
    '[b]Avec un VPN ou un réseau partagé[/b]\nPlusieurs VPN et réseaux (mobile, école, travail) ne permettent pas d\'ouvrir un port. Tu peux quand même partager, mais avec moins de monde : laisse tes torrents actifs plus longtemps.',
    see(['guide-ratio-seed', 'Le ratio'], ['guide-vpn', 'Utiliser un VPN'])),

  page('guide-profil', 'Mon profil et mes réglages', 'réglages, paramètres, compte, où changer, notifications, thème, menu, anonyme, 2fa, passkey, clé api',
    'Tout se règle depuis [url=/profile]Mon profil[/url], en quatre onglets.',
    '[b]Aperçu[/b]\nTon ratio et son évolution sur 30 jours, tes badges.',
    '[b]Compte[/b]\n• Qui peut t\'envoyer un message privé.\n• Affichage par défaut des listes, infobulles et menu de gauche.\n• Anonymat, dernière connexion et « en train de regarder ».\n• Notifications du site et du navigateur, bulles de discussion, membres en sourdine.\n• Contenu adulte (masqué par défaut).',
    '[b]Sécurité[/b]\nDouble authentification (2FA), changement de mot de passe et dernières connexions.',
    '[b]Développeur[/b]\nTa passkey et tes clés API.',
    see(['guide-personnaliser', 'Personnaliser le site'], ['guide-compte-securite', 'Sécuriser ton compte'], ['guide-mon-activite', 'Suivre ton activité'])),

  page('guide-mon-activite', 'Suivre mon activité : seeds, envois, historique', 'mes seeds, mes torrents, mes envois, historique, hit and run, export, activité, ce que j\'ai regardé',
    'Chaque question a sa page.',
    '[b]Qu\'est-ce que je seede en ce moment ?[/b]\n[url=/seeds]Mes seeds[/url] : ce que tu seedes et télécharges, depuis combien de temps, et si l\'obligation de partage est remplie.',
    '[b]Tous mes torrents[/b]\n[url=/activity]Mes torrents[/url] : filtres, dates, colonnes au choix et export vers un tableur.',
    '[b]Mes envois sont-ils acceptés ?[/b]\n[url=/mes-envois]Mes envois[/url] : l\'état de chaque torrent publié, ce que l\'équipe demande de corriger et le lien pour le modifier.',
    '[b]Qu\'est-ce que j\'ai regardé ?[/b]\n[url=/historique]Mon historique[/url] : les films et épisodes vus dans Seeduction TV. Avec un compte famille, le profil principal voit ceux de tous les profils.',
    '[b]Mes avertissements de seed[/b]\n[url=/hit-and-run]Hit & run[/url] : les torrents à régulariser.',
    see(['guide-recap', 'Mon récap du mois'], ['guide-hit-and-run-reparer', 'Réparer un hit & run'])),

  page('guide-api-reference', 'API : la référence complète', 'api, rest, torznab, endpoint, adresse, json, rss, x-api-key, portées, scopes, limites, erreurs, documentation développeur',
    'Toutes les adresses qu\'un script ou un outil peut utiliser avec une clé API. La page [url=/integrations]API & flux RSS[/url] génère les adresses toutes prêtes.',
    '[b]La clé et les portées[/b]\nCrée ta clé dans [b]Mon profil > Développeur[/b] ; elle n\'est montrée qu\'une fois. Chaque clé n\'a que les portées que tu choisis :\n• [b]torrents:read[/b] : chercher, lire les fiches, les catégories et le flux\n• [b]torrents:download[/b] : télécharger les .torrent\n• [b]torrents:upload[/b] : envoyer un torrent\n• [b]user:read[/b] : tes statistiques\n• [b]stats:read[/b] : les statistiques du site',
    '[b]Envoyer la clé[/b]\nDe préférence dans l\'en-tête : [code]x-api-key: sd_ta_cle[/code]\nSinon [code]Authorization: Bearer sd_ta_cle[/code]\nPour les lecteurs RSS, qui n\'envoient pas d\'en-tête : [code]?apikey=sd_ta_cle[/code] (ou [code]?key=[/code]).\nUne adresse qui contient ta clé est aussi secrète que la clé.',
    '[b]Chercher des torrents[/b]\n[code]GET {SITE}/api/public/torrents?search=dune&categoryId=ID&limit=25[/code]\nPortée torrents:read. Les torrents approuvés, les plus récents d\'abord. limit : de 1 à 100 (25 par défaut).\nChaque résultat : id, name, size (en octets, écrit en texte), seeders, leechers, createdAt, year, resolution, language, category (name, slug).',
    '[b]La fiche d\'un torrent[/b]\n[code]GET {SITE}/api/public/torrents/ID[/code]\nPortée torrents:read. En plus : description, completedCount, tags, codec, hdr, audio, source, containerFormat.',
    '[b]Les catégories[/b]\n[code]GET {SITE}/api/public/categories[/code]\nPortée torrents:read. id, name, slug, parentId et leaf (vrai pour une catégorie qu\'on peut choisir à l\'envoi).',
    '[b]Envoyer un torrent[/b]\n[code]POST {SITE}/api/public/torrents[/code]\nPortée torrents:upload. Formulaire multipart : torrentFile, name, category ou categoryId, et nfo (texte) ou nfoFile. Détails et exemple : [url=/wiki/guide-api-envoi]Envoyer par l\'API[/url].',
    '[b]Ton compte[/b]\n[code]GET {SITE}/api/public/me[/code]\nPortée user:read. username, uploaded, downloaded, ratio, bonusPoints, createdAt, et le nombre de torrents envoyés et d\'invités.',
    '[b]Les statistiques du site[/b]\n[code]GET {SITE}/api/public/stats[/code]\nPortée stats:read. totalUsers, totalTorrents, totalSeeders, totalLeechers.',
    '[b]Flux RSS simple[/b]\n[code]GET {SITE}/api/public/rss/torrents.xml?key=sd_ta_cle&categoryId=ID&limit=25[/code]\nPortée torrents:read. Les liens mènent aux fiches du site. Pour que ton client télécharge tout seul, prends plutôt le flux Torznab ci-dessous.',
    '[b]Torznab (Prowlarr, Sonarr, Radarr...)[/b]\nAdresse de base : [code]{SITE}/api[/code]\n• [code]{SITE}/api?t=caps[/code] : fonctions et catégories, sans clé\n• t=search, tvsearch, movie, music ou book, avec apikey\n• Recherche : q, cat, season, ep, tmdbid, year, artist, album, author, title\n• Pages : limit (50 par défaut, 100 au plus) et offset\n• Filtres de Seeduction : language, resolution, source, codec, audio, freeleech=1, minseeders, sort=date, seeders ou size',
    '[b]Télécharger un .torrent[/b]\n[code]GET {SITE}/api/torznab/download/ID?apikey=sd_ta_cle[/code]\nPortée torrents:download. Le fichier contient ta passkey : traite-le comme un secret.',
    '[b]Limites[/b]\n• Adresses /api/public : 60 requêtes par minute.\n• Envoi : 20 par minute.\n• Torznab : 120 par minute et par clé.\n• Le contenu adulte n\'est pas listé par les adresses /api/public.',
    '[b]Erreurs[/b]\n• /api/public : 401 clé manquante, invalide ou supprimée ; 403 portée manquante ; 429 trop de requêtes ; 400 champ manquant ou invalide.\n• Torznab répond en XML : 100 clé manquante ou invalide, 101 compte suspendu, 105 portée manquante, 202 fonction inconnue, 500 trop de requêtes, 900 erreur interne.',
    see(['guide-api-et-cles', 'Les clés et les flux expliqués'], ['guide-depannage-api', 'Dépannage'], ['guide-api-envoi', 'Envoyer par l\'API'])),
];

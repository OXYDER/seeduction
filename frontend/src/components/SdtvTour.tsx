import { useEffect, useState } from 'react';

/**
 * Visite guidée de Seeduction TV : des captures de l'application (faites avec des titres inventés) et ce que fait chaque section et chaque réglage.
 * Les images sont dans public/sdtv/ : « tv-… » en 1280 × 720, « tel-… » en 540 de large.
 */
interface Shot { img: string; t: string; d: string }
interface Group { id: string; title: string; intro: string; phone?: boolean; shots: Shot[] }

const GROUPS: Group[] = [
  {
    id: 'demarrer', title: 'Démarrer',
    intro: "On connecte l'appareil une seule fois. Ensuite, l'application s'ouvre directement sur l'accueil, ou sur « Qui regarde ? » si ton compte a des profils famille.",
    shots: [
      { img: 'tv-connexion', t: 'Connexion sur la télé', d: "Scanne le QR code avec ton téléphone, ou saisis le code affiché sur le site : rien à taper à la télécommande. L'identifiant et le mot de passe fonctionnent aussi." },
      { img: 'tv-qui-regarde', t: 'Qui regarde ?', d: "Chaque profil garde ses lectures en cours et ses favoris. La question revient au démarrage et après une longue absence (30 minutes)." },
      { img: 'tv-nip', t: 'NIP de profil (facultatif)', d: "Si un profil a un NIP, il est demandé avant d'entrer. Les profils et leurs NIP se règlent sur le site, page Famille." },
    ],
  },
  {
    id: 'accueil', title: 'Accueil',
    intro: "La première page : ce qui est à l'affiche, ta lecture en cours, les nouveautés et le Top 10. En haut, le menu ; à droite, ton statut et ton avatar, qui ouvre les paramètres.",
    shots: [
      { img: 'tv-accueil', t: "À l'affiche", d: "La sélection du moment défile avec son image, son année, sa qualité, ses genres et son résumé. Plus bas, « Continuer à écouter » reprend une radio ou un balado." },
      { img: 'tv-rangees', t: 'Les rangées', d: "Reprendre la lecture, Ma liste, Nouveautés, genres… Le ⚡ et son chiffre indiquent un démarrage rapide et le nombre de seeders. « Voir tout » ouvre la liste complète." },
      { img: 'tv-top10', t: 'Top 10 du moment', d: 'Les titres les plus populaires, numérotés.' },
    ],
  },
  {
    id: 'catalogue', title: 'Films, séries et recherche',
    intro: 'Tout le catalogue du site, rangé pour la télécommande.',
    shots: [
      { img: 'tv-films', t: 'Films', d: 'Une grille d\'affiches avec trois boutons : Catégories, Tri et Sagas.' },
      { img: 'tv-categories', t: 'Catégories', d: 'Les genres, avec le nombre de titres de chacun.' },
      { img: 'tv-tri', t: 'Tri', d: 'Nouveautés, les plus regardés, nom de A à Z, année ou mieux notés.' },
      { img: 'tv-sagas', t: 'Sagas', d: 'Les séries de films regroupées et rangées dans leur ordre de sortie.' },
      { img: 'tv-series', t: 'Séries', d: 'La même présentation et les mêmes tris pour les séries.' },
      { img: 'tv-recherche', t: 'Recherche', d: "Films, séries et sagas. Tant que tu n'as rien écrit, les plus regardés sont proposés." },
    ],
  },
  {
    id: 'fiches', title: 'Fiches et lecture',
    intro: "Une affiche ouvre la fiche : résumé, cote d'âge, durée, note, distribution, et le bouton Lecture.",
    shots: [
      { img: 'tv-fiche', t: "La fiche d'un film", d: "La cote d'âge (G, 8+, 13+…) est à côté de l'année. Sous les boutons : la vitesse de démarrage prévue, et les étoiles pour donner ta note." },
      { img: 'tv-qualite', t: 'Choix de la qualité', d: "Quand plusieurs versions existent, tu vois la langue, la taille et les seeders de chacune. « Recommandé » tient compte de la vitesse mesurée de ta connexion." },
      { img: 'tv-serie', t: "La fiche d'une série", d: 'Reprendre là où tu en es, tout lire, ou ajouter à Ma liste (tes favoris).' },
      { img: 'tv-episodes', t: 'Saisons et épisodes', d: "Chaque épisode a son image, son titre et son résumé, avec une barre de progression. « Lire la saison » enchaîne les épisodes." },
    ],
  },
  {
    id: 'ecouter', title: 'Radios, balados et musique',
    intro: "Trois onglets pour écouter. Le son continue d'une section à l'autre, dans une barre qui reste à l'écran, et l'écran éteint sur un téléphone.",
    shots: [
      { img: 'tv-radios', t: 'Radios', d: "FM, AM ou Internet, ta ville d'abord, et le nombre de stations de chaque filtre. Quand la station le publie, la chanson en cours s'affiche." },
      { img: 'tv-spectre', t: 'Spectre et égaliseur', d: "Le bouton ≋ de la barre ouvre l'écran d'écoute : six effets visuels, les dernières chansons et l'égaliseur." },
      { img: 'tv-balados', t: 'Balados', d: 'Palmarès, Québec ou partout, favoris, épisodes à reprendre et téléchargements.' },
      { img: 'tv-musique', t: 'Musique', d: 'Les albums des torrents de musique : albums ou compilations, genres, tri et recherche par artiste, album ou chanson.' },
    ],
  },
  {
    id: 'enfants', title: 'Enfants et contrôle',
    intro: "La section Enfants réunit les titres familiaux et jeunesse, sans horreur ni thriller, dont la cote d'âge est de moins de 13 ans. Sur la page Famille du site, un profil peut être réglé sur « contenu pour enfants seulement ».",
    shots: [
      { img: 'tv-enfants', t: "L'onglet Enfants", d: 'Avec ses propres catégories, films, séries et recherche.' },
      { img: 'tv-profil-enfant', t: 'Un profil enfant', d: "Il ne reçoit que le contenu pour enfants : pas de section pour adultes, pas de Hockey, pas de téléchargements ni de déconnexion dans les paramètres." },
      { img: 'tv-xxx-nip', t: 'Section pour adultes', d: "Elle n'existe que si tu l'as activée dans ton compte, reste à part du reste et demande un NIP, redemandé à chaque retour. Rien n'en paraît sur l'accueil." },
    ],
  },
  {
    id: 'hockey', title: 'Hockey : les Canadiens de Montréal',
    intro: "Prochain match, résultats et diffusion en direct quand elle est offerte sur Seeduction. La section et ses rappels se désactivent dans les paramètres.",
    shots: [
      { img: 'tv-hockey', t: 'Le prochain match', d: "Compte à rebours, aréna, chaînes, et la salle d'attente du direct. L'heure du rappel est indiquée." },
      { img: 'tv-matchs', t: 'Calendrier et résultats', d: 'Les prochains matchs à gauche, les derniers résultats à droite.' },
      { img: 'tv-direct', t: 'Pendant le match', d: 'Le pointage et la période, et « Regarder en direct ».' },
    ],
  },
  {
    id: 'parametres', title: 'Paramètres',
    intro: "On y arrive par l'avatar, en haut à droite. En plus de ce qui suit, tout en bas : rechercher une mise à jour et partager le journal de diagnostic si une lecture ne démarre pas.",
    shots: [
      { img: 'tv-param-lecture', t: 'Lecture', d: "Lecteur intégré (conseillé : reprise, sous-titres, pistes audio) ou lecteur externe comme VLC. Qualité : te la demander à chaque fois, ou toujours prendre la recommandée." },
      { img: 'tv-param-langue', t: 'Langue préférée', d: 'Français de France, du Québec, international ou version originale : les versions dans ta langue passent en premier.' },
      { img: 'tv-param-affichage', t: 'Connexion et affichage', d: "« Tester ma connexion » mesure ta vitesse. Affichage automatique, ou forcé en mode TV ou en mode téléphone." },
      { img: 'tv-param-partage', t: 'Partage et téléchargements', d: "Partage en Wi-Fi seulement, et « Mes téléchargements » pour lire, arrêter ou supprimer. S'il manque de place, les plus anciens fichiers sont supprimés tout seuls." },
      { img: 'tv-param-accueil', t: 'Depuis le site et accueil de la télé', d: "« Toujours joignable » permet de lancer un titre depuis le site même quand l'application est fermée. « Accueil de la télé » propose tes films sur l'écran d'accueil, si ta télé le permet." },
      { img: 'tv-param-compte', t: 'Hockey et compte', d: 'Afficher ou masquer le Hockey et ses rappels, changer de profil, déconnecter le catalogue ou ouvrir le site.' },
    ],
  },
  {
    id: 'telephone', title: 'Sur téléphone et tablette', phone: true,
    intro: 'La même application, pensée pour le doigt, avec le menu en bas, qui se fait glisser de côté.',
    shots: [
      { img: 'tel-qui-regarde', t: 'Qui regarde ?', d: 'Les mêmes profils que sur la télé.' },
      { img: 'tel-accueil', t: 'Accueil', d: "À l'affiche, ta lecture en cours, puis « Continuer à écouter »." },
      { img: 'tel-rangees', t: 'Les rangées', d: 'Fais défiler vers le bas, et de côté dans chaque rangée.' },
      { img: 'tel-films', t: 'Films', d: 'Catégories, tri et sagas.' },
      { img: 'tel-fiche', t: 'Fiche', d: 'Lecture, Ma liste, ta note et la distribution.' },
      { img: 'tel-radios', t: 'Radios', d: 'La station qui joue et sa chanson, avec la barre d\'écoute au-dessus du menu.' },
      { img: 'tel-spectre', t: 'Écran d\'écoute', d: 'Le spectre, les dernières chansons et l\'égaliseur.' },
      { img: 'tel-balados', t: 'Balados', d: 'La liste, avec tes favoris marqués d\'une étoile.' },
      { img: 'tel-balado', t: 'Les épisodes', d: 'Où tu en es, ce qui est déjà écouté, favori et téléchargement pour chaque épisode.' },
      { img: 'tel-musique', t: 'Musique', d: 'La grille des albums et les filtres.' },
      { img: 'tel-album', t: 'Un album', d: 'Écouter, au hasard, ou toucher une piste.' },
      { img: 'tel-enfant', t: 'Profil enfant', d: 'Un menu réduit et seulement du contenu pour enfants.' },
    ],
  },
];

const ALL = GROUPS.flatMap((g) => g.shots.map((s) => ({ ...s, phone: !!g.phone })));
const src = (img: string) => `/sdtv/${img}.webp`;

export default function SdtvTour() {
  const [open, setOpen] = useState<number | null>(null);
  const move = (step: number) => setOpen((i) => (i === null ? null : (i + step + ALL.length) % ALL.length));
  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
      if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowLeft') move(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open === null]);
  const shown = open === null ? null : ALL[open];
  return (
    <section className="sc-sec" id="visite">
      <h2>La visite, écran par écran</h2>
      <p>Touche une image pour l'agrandir. Les captures viennent de l'application, avec des titres, des affiches et des matchs inventés pour la démonstration.</p>
      <nav className="sc-tournav" aria-label="Sections de la visite">
        {GROUPS.map((g) => <button type="button" key={g.id} onClick={() => document.getElementById(`visite-${g.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{g.title}</button>)}
      </nav>
      {GROUPS.map((g) => (
        <div key={g.id} id={`visite-${g.id}`} className="sc-tour">
          <h3>{g.title}</h3>
          <p>{g.intro}</p>
          <div className={`sc-shots${g.phone ? ' phone' : ''}`}>
            {g.shots.map((s) => (
              <figure key={s.img}>
                <button type="button" onClick={() => setOpen(ALL.findIndex((a) => a.img === s.img))} aria-label={`Agrandir : ${s.t}`}>
                  <img src={src(s.img)} alt={`Seeduction TV : ${s.t}`} loading="lazy" decoding="async" width={g.phone ? 540 : 1280} height={g.phone ? 1130 : 720} />
                </button>
                <figcaption><strong>{s.t}</strong><span>{s.d}</span></figcaption>
              </figure>
            ))}
          </div>
        </div>
      ))}
      {shown && (
        <div className="sc-zoom" role="dialog" aria-modal="true" aria-label={shown.t} onClick={() => setOpen(null)}>
          <figure onClick={(e) => e.stopPropagation()}>
            <img src={src(shown.img)} alt={`Seeduction TV : ${shown.t}`} className={shown.phone ? 'phone' : ''} />
            <figcaption><strong>{shown.t}</strong><span>{shown.d}</span></figcaption>
            <div className="sc-zoom-bar">
              <button type="button" className="secondary" onClick={() => move(-1)}>← Précédente</button>
              <button type="button" className="secondary" onClick={() => setOpen(null)} autoFocus>Fermer</button>
              <button type="button" className="secondary" onClick={() => move(1)}>Suivante →</button>
            </div>
          </figure>
        </div>
      )}
    </section>
  );
}

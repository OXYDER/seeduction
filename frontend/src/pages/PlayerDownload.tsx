import { thumb } from '../lib/thumb';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useVodStatus } from '../lib/vodLive';
import { formatBytes } from '../lib/format';
import QrCode from '../components/QrCode';
import AppChangelog from '../components/AppChangelog';
import SdtvInstallGuide, { DOWNLOADER_CODE } from '../components/SdtvInstallGuide';
import SdtvTour from '../components/SdtvTour';

// Même principe pour Android : l'APK (environ 57 Mo) est ajouté à la release GitHub, sous ce nom (voir android-player/README.md).
const ANDROID_URL = 'https://github.com/OXYDER/seeduction/releases/download/android-player-v0.1.0/Seeduction.Player.apk';
const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

interface Release { version: string; size: number; publishedAt: string; notes: string | null; url: string }

/** Version, taille et date d'un installateur publié, avec les nouveautés si l'équipe en a indiqué. */
function Meta({ r }: { r: Release | undefined }) {
  if (!r) return <p className="muted" style={{ fontSize: 12.5, margin: '0 0 10px' }}>Version publiée sur GitHub (le site n'héberge pas encore cet installateur).</p>;
  return (
    <p className="muted" style={{ fontSize: 12.5, margin: '0 0 10px' }}>
      Version <strong>{r.version}</strong> · {formatBytes(r.size)} · publiée le {new Date(r.publishedAt).toLocaleDateString('fr-CA')}
      {r.notes ? <><br />{r.notes}</> : null}
    </p>
  );
}

interface VodStatus { eligible: boolean; label: string | null; rule: string; blocked?: string | null }

/** « Seeduction TV » : catalogue vidéo de l'application Android, réservé aux donateurs, fondateurs et uploaders. Le code (ou le lien) associe l'application sans jamais lui donner le mot de passe. */
function VodPanel() {
  const [st, setSt] = useState<VodStatus | null>(null);
  const [pair, setPair] = useState<{ code: string; link: string; until: number } | null>(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [tvCode, setTvCode] = useState('');
  const [tvMsg, setTvMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { api.get('/vod/status').then((r) => setSt(r.data)).catch(() => setSt(null)); }, []);
  useEffect(() => {
    if (!pair) return;
    const t = setInterval(() => { const s = Math.max(0, Math.round((pair.until - Date.now()) / 1000)); setLeft(s); if (s === 0) setPair(null); }, 1000);
    return () => clearInterval(t);
  }, [pair]);
  if (!st) return null;
  const generate = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.post('/vod/pair');
      setPair({ code: r.data.code, link: r.data.link, until: Date.now() + (r.data.expiresInSeconds ?? 300) * 1000 });
      setLeft(r.data.expiresInSeconds ?? 300);
    } catch (e: any) { setErr(e?.response?.data?.message ?? 'Impossible de générer le code.'); }
    finally { setBusy(false); }
  };
  const connectTv = async (e: React.FormEvent) => {
    e.preventDefault();
    setTvMsg(null);
    try {
      await api.post('/vod/device/approve', { code: tvCode });
      setTvMsg({ ok: true, text: 'Télé connectée : elle ouvre le catalogue dans quelques secondes.' });
      setTvCode('');
    } catch (err: any) { setTvMsg({ ok: false, text: err?.response?.data?.message ?? 'Code refusé.' }); }
  };
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  return (
    <div className="panel ornate" style={{ textAlign: 'center' }}>
      <h3 style={{ margin: '0 0 4px' }}>🔑 Se connecter à l'application</h3>
      <p className="muted" style={{ margin: '0 0 14px' }}>
        Dans l'application, connecte-toi avec ton <strong>identifiant (ou courriel) et ton mot de passe</strong>. Tu peux aussi utiliser un code : touche « Connecter l'application » ci-dessous. Ce que tu regardes n'est <strong>pas compté dans ton ratio</strong> : seuls ceux qui seedent comptent.
      </p>
      {!st.eligible ? (
        <p className="muted" style={{ margin: 0 }}>🔒 {st.rule}{st.blocked ? <> <a href="/hit-and-run">Voir mes Hit &amp; run</a></> : <> Pour y accéder, <a href="/soutenir">soutiens le site</a> ou deviens uploader.</>}</p>
      ) : (
        <>
          <p style={{ margin: '0 0 12px', fontSize: 13 }}>✅ Accès ouvert ({st.label}).</p>
          {!pair ? (
            <button type="button" className="download-btn" disabled={busy} onClick={generate}>{busy ? '…' : "Connecter l'application"}</button>
          ) : (
            <div className="grid" style={{ gap: 10, justifyItems: 'center' }}>
              <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '0.18em', fontFamily: 'ui-monospace, monospace' }}>{pair.code}</div>
              <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="secondary" onClick={() => { navigator.clipboard?.writeText(pair.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); }}>{copied ? 'Copié ✓' : 'Copier le code'}</button>
                <a className="download-btn" href={pair.link} style={{ textDecoration: 'none', display: 'inline-block' }}>Ouvrir dans l'application</a>
              </div>
              <QrCode value={pair.link} size={150} label="QR code d'association de l'application" />
              <p className="muted" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.6 }}>
                Sur ton téléphone, ouvre l'application et saisis ce code (ou touche « Ouvrir dans l'application », ou scanne le QR code). Valable encore <strong>{mm}</strong>, une seule fois.
              </p>
            </div>
          )}
          {err && <p style={{ color: 'var(--danger, #f87171)', margin: '10px 0 0', fontSize: 13 }}>{err}</p>}
          <form onSubmit={connectTv} style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--line, rgba(255,255,255,.1))', display: 'grid', gap: 8, justifyItems: 'center' }}>
            <strong>Connecter une télé ou une box</strong>
            <span className="muted" style={{ fontSize: 12.5 }}>Ouvre l'application sur la télé : un code s'affiche. Saisis-le ici, rien à taper à la télécommande.</span>
            <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <input id="tv-code" value={tvCode} onChange={(e) => setTvCode(e.target.value.toUpperCase())} maxLength={9} placeholder="Code de la télé" aria-label="Code affiché sur la télé" autoComplete="off" style={{ width: 170, textAlign: 'center', letterSpacing: '0.12em', fontFamily: 'ui-monospace, monospace' }} />
              <button type="submit" className="secondary" disabled={tvCode.replace(/[^A-Z0-9]/g, '').length < 8}>Connecter</button>
            </div>
            {tvMsg && <span style={{ fontSize: 13, color: tvMsg.ok ? 'var(--ok, #34d399)' : 'var(--danger, #f87171)' }}>{tvMsg.text}</span>}
          </form>
        </>
      )}
    </div>
  );
}

/** Une carte par onglet de l'application : ce qu'on y trouve. À tenir à jour quand une section arrive ou change. */
const SECTIONS: { ic: string; t: string; d: string; list: string[]; wiki?: string }[] = [
  { ic: '🏠', t: 'Accueil', d: 'Ce qui est à voir et à écouter pour toi, dès l\'ouverture.', list: [
    'À l\'affiche, reprendre la lecture, Ma liste, nouveautés, Top 10 et genres',
    'Continuer à écouter, « Pour toi » et « Populaires au Québec » pour les balados et les radios',
    'Tes épisodes favoris et ce qui est nouveau dans tes favoris',
    'Pendant les fêtes (Noël, Halloween…), une rangée et un catalogue spéciaux',
  ] },
  { ic: '🎬', t: 'Films et séries', d: 'Tout le catalogue du site, rangé pour le doigt et la télécommande.', list: [
    'Catégories, tri, sagas dans l\'ordre de sortie et lettres A à Z',
    '« ⚜️ Québec Only » pour les productions d\'ici, « 🎲 Surprends-moi » pour un titre au hasard',
    'Affiches compactes (une dizaine par ligne à la télé) ou grandes affiches',
    'Fiche avec distribution, « Où regarder », versions, langues et épisodes avec leur résumé',
  ] },
  { ic: '🔎', t: 'Recherche', d: 'Films, séries et sagas au même endroit.', list: [
    'Suggestions pendant que tu écris, sans tenir compte des accents',
    'Tes recherches récentes, gardées pour chaque profil',
    'Résultats triés par Tout, Films ou Séries',
  ] },
  { ic: '📻', t: 'Radios', wiki: '/wiki/guide-radio', d: 'Les stations du monde entier, le Québec d\'abord.', list: [
    'FM, AM ou Internet, genres, recherche par nom, ville, indicatif ou fréquence',
    '« 📍 Ma ville » : les stations les plus proches en premier',
    'La chanson et l\'artiste en direct, et les dernières chansons, quand la station les publie',
    'Favoris, et le nombre de stations affiché pour chaque filtre',
  ] },
  { ic: '🎙️', t: 'Balados', wiki: '/wiki/guide-balados', d: 'Audio et vidéo, ceux du Québec d\'abord, et la recherche partout dans le monde.', list: [
    'Palmarès par pays et par genre, catégories, audio ou vidéo',
    'Reprise là où tu étais rendu, et épisodes qui s\'enchaînent',
    'Balados et épisodes favoris',
    'Téléchargement d\'épisodes pour écouter sans connexion',
  ] },
  { ic: '🎵', t: 'Musique', wiki: '/wiki/guide-musique', d: 'Les albums des torrents de musique du site, sans autre logiciel.', list: [
    'Grille d\'albums, recherche par artiste, album ou chanson',
    'Catégories, genres et tri, avec le nombre d\'albums',
    'Écouter l\'album, au hasard, répéter, piste suivante préparée d\'avance',
    'Comme pour les films, ce qui est écouté n\'est pas compté dans ton ratio',
  ] },
  { ic: '🧒', t: 'Enfants', d: 'Des titres familiaux et jeunesse seulement.', list: [
    'Choisis selon les genres et la cote d\'âge (moins de 13 ans)',
    'Un profil « contenu pour enfants seulement » ne voit rien d\'autre : ni radios, ni balados, ni musique',
  ] },
  { ic: '🏒', t: 'Hockey', d: 'Les Canadiens de Montréal.', list: [
    'Prochain match, calendrier et résultats',
    'Diffusion en direct quand elle est offerte, avec salle d\'attente',
    'Rappels avant les matchs ; la section se masque si tu n\'en veux pas',
  ] },
];

const FEATURES: { ic: string; t: string; d: string; hot?: boolean }[] = [
  { ic: '🚫', t: 'Zéro ratio pour toi', d: "Ce que tu regardes et ce que tu écoutes en musique n'est jamais compté dans ton ratio. Ni minimum à respecter, ni « hit & run ».", hot: true },
  { ic: '⚡', t: 'Lecture instantanée', d: "Une affiche, un clic : ça démarre pendant le chargement. Un voyant te dit d'avance si le titre est rapide ou lent à démarrer.", hot: true },
  { ic: '🎞️', t: 'Un lecteur de cinéma', d: 'Langues audio, sous-titres avec décalage, vitesse, format de l\'image, chapitres avec leurs images, luminosité et volume au glissement, avance de 10 s.' },
  { ic: '⏭️', t: 'Intros et génériques', d: '« Passer l\'intro » et « Passer le générique » quand le repère est connu, l\'épisode suivant offert à la fin, et des suggestions après un film.' },
  { ic: '🎧', t: 'Écoute en arrière-plan', d: 'Radio, balados et musique continuent l\'écran éteint ou dans une autre application, avec les commandes dans la notification. La barre « à l\'écoute » te suit d\'une section à l\'autre.', hot: true },
  { ic: '≋', t: 'Spectre et égaliseur', d: 'Six effets visuels, les préréglages de VLC ou dix bandes à ton goût, pour la radio, les balados et la musique.' },
  { ic: '⭐', t: 'Favoris et nouveautés', d: 'Stations, balados, épisodes, films et séries : un appui long les garde. L\'accueil et le site te signalent ce qui est nouveau.' },
  { ic: '🔁', t: 'Reprise partout', d: 'Commence sur le téléphone dans l\'autobus, finis sur la télé au salon : ta progression te suit, et « Transférer » envoie la lecture sur l\'autre appareil.' },
  { ic: '📺', t: 'Télé et box Android', d: 'Un mode TV pensé pour la télécommande, et une connexion sans clavier : scanne le QR code avec ton téléphone, c\'est branché.' },
  { ic: '🎛️', t: 'Télécommande sur le site', d: 'Mon application : vois en direct ce qui joue et sur quel appareil, mets en pause, saute dans le film, ou lance un titre à distance.' },
  { ic: '🎭', t: 'Casting et bandes-annonces', d: 'Synopsis, distribution avec photos, réalisateurs et studios. La bande-annonce se lance en aperçu sur l\'affiche (avec ou sans le son, au choix).' },
  { ic: '📝', t: 'Ton avis compte', d: 'Étoiles sur les films et les séries, 👍 ou 👎 à la fin d\'un épisode. Les notes servent aux suggestions.' },
  { ic: '🛠️', t: 'Quand ça bloque, elle le dit', d: 'L\'application explique en mots simples ce qui ne va pas, propose une autre version et repart seule après une coupure. Un film complet sur l\'appareil se lit même si le site ne répond pas.' },
  { ic: '👨‍👩‍👧', t: 'Profils famille', d: "À l'ouverture, « Qui regarde ? » : chaque profil a ses lectures en cours et ses favoris. NIP facultatif, et option « contenu pour enfants seulement »." },
  { ic: '📊', t: 'Tes statistiques', d: 'Heures regardées, jour par jour, genres et titres préférés, appareils les plus utilisés : un tableau de bord rien qu\'à toi.' },
  { ic: '🔒', t: 'Chez nous', d: 'Seeduction n\'ajoute aucune publicité et ne demande aucun abonnement tiers. Les films, les séries et la musique viennent des membres qui les partagent.' },
];

const FAQ: [string, string][] = [
  ['Comment protéger les enfants ?', "Sur le site, page Famille, crée un profil et coche « contenu pour enfants seulement ». En choisissant ce profil au démarrage, l'application ne montre que du contenu pour enfants : pas de radios, de balados ni de musique. Mets un NIP sur les autres profils pour qu'un enfant ne puisse pas les choisir. Cette limite vaut dans Seeduction TV."],
  ['Et le contenu pour adultes ?', "Si tu l'as activé dans ton compte (Profil > Compte), l'application a une section « XXX » à part, jamais mélangée au reste du catalogue, ouverte avec un NIP à quatre chiffres (0000 au départ, à changer dans l'application ou sur ton profil). Sinon, la section n'existe pas."],
  ['C\'est quoi, exactement ?', "Un service de vidéo à la demande (VOD) basé sur le protocole BitTorrent : les films et les séries de Seeduction se lisent directement depuis les membres qui les partagent, sans serveur de streaming. La musique fonctionne de la même façon. L'application réunit aussi des radios et des balados, qui viennent directement de leur diffuseur."],
  ['Comment lancer un titre depuis le site ?', "Sur la fiche d'un film ou d'une série, clique sur « Jouer dans Seeduction TV » : si plusieurs de tes appareils ont l'application ouverte, tu choisis celui qui doit jouer. Mon application permet ensuite de piloter la lecture (pause, avance, arrêt)."],
  ['Qui peut utiliser l\'application ?', "Les membres Donateurs (VIP) tant que leur soutien est actif, tout le monde pendant les freeleechs et certains événements (l'application t'avertit), et en plus les membres fondateurs, les uploaders et l'équipe. Les radios, les balados et la musique suivent les mêmes règles. Si un don arrive à terme, l'accès se ferme tout seul, et se rouvre dès le prochain don : tes notes et ta progression sont gardées."],
  ['Est-ce que ça touche à mon ratio ?', "Non. Ce que l'application télécharge pour toi (films, séries, musique) n'est pas compté et ne crée aucune obligation de partage. Seul l'envoi (le partage) compte, et il compte en ta faveur."],
  ['Est-ce que ça fonctionne sans Internet ?', "En partie. Les épisodes de balados téléchargés (⬇) s'écoutent hors ligne, et un film ou un épisode complet sur l'appareil se lit même si Seeduction ne répond pas. Les radios ont besoin d'Internet."],
  ['D\'où vient le son des radios et des balados ?', "Directement de la station ou de l'éditeur du balado, avec leurs propres publicités s'ils en ont. Comme avec n'importe quelle radio en ligne, ils voient l'adresse IP de ton appareil. Sur données mobiles, l'écoute utilise ton forfait."],
  ['Pourquoi l\'application demande-t-elle le « micro » ?', "Seulement pour dessiner le spectre du son : Android exige cette autorisation. L'application ne lit que son propre son, rien n'est enregistré ni envoyé. Tu peux refuser, tout le reste fonctionne."],
  ['Sur quels appareils ?', "Téléphones et tablettes Android, télévisions et box Android (mode TV avec télécommande). Le même fichier convient aux appareils 32 bits et 64 bits."],
  ['Pourquoi des fichiers restent sur mon appareil ?', "L'application partage en arrière-plan ce qu'elle a téléchargé (en Wi-Fi seulement par défaut) : c'est ce qui permet aux autres membres d'en profiter à leur tour. Tu peux tout arrêter ou supprimer depuis Paramètres > Mes téléchargements."],
  ['Et si le film est lent à démarrer ?', "La disponibilité d'un titre, c'est son nombre de seeders : ⚡ rapide à partir de 5, correct de 2 à 4, lent avec un seul. Seeder tes propres torrents aide tout le monde, toi compris."],
  ['Puis-je utiliser VLC ou MX Player ?', "Oui, pour la vidéo : Paramètres > Lecteur externe. Le lecteur intégré reste conseillé : il garde ta progression et ton statut « en train de regarder »."],
];

function Phone({ covers }: { covers: string[] }) {
  const c = covers.length ? covers : [];
  return (
    <div className="sc-phone" aria-hidden>
      <div className="sc-screen">
        <div className="hero" style={c[0] ? { backgroundImage: `url(${c[0]})` } : undefined}>
          <div className="tt"><b>À l'affiche ce soir</b><span style={{ fontSize: 11, color: '#cfd6e4' }}>2025 · Thriller · ⭐ 4,5</span><span className="btn">▶ Lecture</span></div>
        </div>
        <div>
          <div className="lbl">TOP 10 EN CE MOMENT</div>
          <div className="rail">{c.slice(1, 5).map((u) => <img key={u} src={thumb(u, 420)} alt="" loading="lazy" decoding="async" />)}</div>
        </div>
        <div className="tabs"><b>Accueil</b><span>Films</span><span>Séries</span><span>Radios</span><span>Musique</span></div>
      </div>
    </div>
  );
}

/** « Seeduction TV » : la page de présentation (et de promotion), l'installation et la connexion. */
export default function PlayerDownload() {
  const [rel, setRel] = useState<{ android?: Release }>({});
  const st = useVodStatus();
  useEffect(() => { api.get('/downloads/players').then((r) => setRel(r.data)).catch(() => undefined); }, []);
  const andUrl = rel.android?.url ?? ANDROID_URL;
  const promo = st?.promo ?? null;
  const covers = promo?.covers ?? [];
  const eligible = !!st?.eligible;
  const titles = promo ? promo.movies + promo.series : 0;
  const rows = [covers.filter((_, i) => i % 3 === 0), covers.filter((_, i) => i % 3 === 1), covers.filter((_, i) => i % 3 === 2)].filter((r) => r.length > 0);
  const n = (v: number) => v.toLocaleString('fr-CA');
  return (
    <div className="showcase page-narrow">
      <header className="sc-hero">
        <div className="sc-wall" aria-hidden>{rows.map((r, i) => <div className="row" key={i}>{[...r, ...r, ...r, ...r].map((u, j) => <img key={`${u}-${j}`} src={thumb(u, 160)} alt="" loading="lazy" decoding="async" />)}</div>)}</div>
        <div className="sc-hero-in">
          <div className="sc-kicker">Seeduction TV · SDTV · Android, télé et box</div>
          <h1>Films, séries, musique, radios. <em>Sans ratio.</em> Sur toutes tes télés.</h1>
          <p>Seeduction TV est l'application de <strong>divertissement de Seeduction</strong>. Les films, les séries et la musique du site, rangés comme sur les grandes plateformes, se lisent directement depuis les membres qui les partagent, grâce au <strong>protocole BitTorrent</strong>. S'y ajoutent les <strong>radios du monde entier</strong> et les <strong>balados</strong>. Pas de client BitTorrent à régler, pas de ratio à surveiller.</p>
          <div className="sc-cta">
            {eligible
              ? <a href="#installer" className="download-btn big">⬇ Installer l'application</a>
              : <Link to="/soutenir" className="download-btn big">❤️ Débloquer l'application</Link>}
            <a href="#sections" className="ghost">Ce qu'il y a dedans</a>
            <a href="#visite" className="ghost">Voir l'application en images</a>
            <a href="#comment" className="ghost">Voir comment ça marche</a>
          </div>
          {promo && titles > 0 && (
            <div className="sc-stats">
              <div><b>{n(promo.movies)}</b><span>films</span></div>
              <div><b>{n(promo.series)}</b><span>séries</span></div>
              {promo.fresh > 0 && <div><b>+{n(promo.fresh)}</b><span>cette semaine</span></div>}
              {promo.hoursWeek > 0 && <div><b>{n(promo.hoursWeek)} h</b><span>regardées cette semaine</span></div>}
              {promo.watchingNow > 0 && <div><b>{promo.watchingNow}</b><span>en lecture à l'instant</span></div>}
            </div>
          )}
        </div>
      </header>

      <section className="sc-sec" id="quoi">
        <h2>C'est quoi, Seeduction TV ?</h2>
        <div className="sc-feats">
          <article className="sc-feat hot"><span className="ic" aria-hidden>🎬</span><h3>Regarder et écouter</h3><p>Films et séries à la demande, albums de musique, radios et balados, sur téléphone, tablette, télé et box Android : tu choisis, ça joue.</p></article>
          <article className="sc-feat hot"><span className="ic" aria-hidden>🧲</span><h3>Propulsé par BitTorrent</h3><p>Aucun serveur de streaming : chaque film, épisode ou album vient des membres qui le partagent. Plus un titre est seedé, mieux il démarre. Ce que tu lis participe au partage.</p></article>
          <article className="sc-feat hot"><span className="ic" aria-hidden>🎛️</span><h3>Deux télécommandes</h3><p>Le contrôle se fait <strong>sur l'appareil</strong> et <strong>depuis le site</strong> : lance un titre depuis une fiche (« Jouer dans Seeduction TV »), choisis l'appareil, mets en pause ou saute dans le film depuis Mon espace.</p></article>
          <article className="sc-feat"><span className="ic" aria-hidden>🔑</span><h3>Qui peut en profiter ?</h3><p>Les membres <strong>Donateurs (VIP)</strong>, et <strong>tout le monde pendant les freeleechs et certains événements</strong> (Noël, Halloween…). Les membres fondateurs, les uploaders et l'équipe y ont aussi accès.</p></article>
        </div>
      </section>

      <section className="sc-sec" id="sections">
        <h2>Section par section</h2>
        <p>Le menu : de grandes cases avec leur titre, en haut sur la télé, en bas sur le téléphone.</p>
        <div className="sc-feats">
          {SECTIONS.map((x) => (
            <article key={x.t} className="sc-feat">
              <span className="ic" aria-hidden>{x.ic}</span><h3>{x.t}</h3><p>{x.d}</p>
              <ul className="sc-list">{x.list.map((l) => <li key={l}>{l}</li>)}</ul>
              {x.wiki && eligible && <Link to={x.wiki} className="sc-more">Le guide complet →</Link>}
            </article>
          ))}
        </div>
      </section>

      <section className="sc-sec">
        <h2>Tout ce que les grandes plateformes ont. Plus ce qu'elles n'ont pas.</h2>
        <p>Une application pensée de A à Z pour regarder et écouter : rapide, belle, simple à la télécommande, et libérée de la contrainte du ratio.</p>
        <div className="sc-feats">{FEATURES.map((f) => <article key={f.t} className={`sc-feat${f.hot ? ' hot' : ''}`}><span className="ic" aria-hidden>{f.ic}</span><h3>{f.t}</h3><p>{f.d}</p></article>)}</div>
      </section>

      <SdtvTour />

      <section className="sc-sec sc-split">
        <div>
          <h2>Regarder et écouter doit être simple.</h2>
          <p style={{ color: 'var(--text-dim)', margin: '0 0 16px', lineHeight: 1.55 }}>Tu ouvres l'application, tu es sur ton accueil. Pas de menus de configuration, pas de fichier à choisir : l'application s'occupe du reste.</p>
          <ul className="sc-checks">
            <li><span><strong>Connexion en 10 secondes</strong> : identifiant et mot de passe, ou un QR code à scanner avec ton téléphone pour la télé.</span></li>
            <li><span><strong>Affiches qui défilent, Top 10, nouveautés</strong>, rangées par genres et sagas : il y a toujours quelque chose à lancer.</span></li>
            <li><span><strong>Un appui long</strong> sur une affiche ou un épisode : lecture, fiche, bande-annonce, marquer comme vu, Ma liste.</span></li>
            <li><span><strong>La reprise là où tu t'es arrêté</strong>, sur n'importe quel appareil, et l'épisode suivant qui démarre tout seul.</span></li>
            <li><span><strong>Télécommande complète sur la télé</strong> : flèches, OK, touches multimédia, un anneau doré montre toujours où tu es.</span></li>
          </ul>
        </div>
        <Phone covers={covers} />
      </section>

      <section className="sc-sec" id="comment">
        <h2>Comment ça marche</h2>
        <p>Quatre étapes, cinq minutes.</p>
        <div className="sc-steps">
          <div className="sc-step"><h3>Deviens Donateur (VIP)</h3><p>Un don (même modeste) ouvre l'application tant que ton soutien est actif. Elle s'ouvre aussi à tous lors de certains événements ; les fondateurs, les uploaders et l'équipe y ont droit d'office.</p></div>
          <div className="sc-step"><h3>Installe l'application</h3><p>Un seul fichier pour téléphone, tablette, télé et box Android. Sur une télé, l'application « Downloader » et un code suffisent. Tu l'installes une fois, les mises à jour se proposent toutes seules.</p></div>
          <div className="sc-step"><h3>Connecte-toi</h3><p>Identifiant et mot de passe, ou le QR code de la télé scanné avec ton téléphone. Double authentification et profils famille compris.</p></div>
          <div className="sc-step"><h3>Regarde et écoute</h3><p>Choisis une affiche, un album, une station ou un balado. L'application partage ce qu'elle télécharge : c'est ce qui fait vivre le catalogue pour tout le monde.</p></div>
        </div>
      </section>

      <section className="sc-sec sc-split">
        <Phone covers={covers.slice(5)} />
        <div>
          <h2>Pourquoi sans ratio ?</h2>
          <p style={{ color: 'var(--text-dim)', margin: '0 0 16px', lineHeight: 1.55 }}>Sur Seeduction, la vraie richesse, ce sont ceux qui seedent. L'application renverse la logique : le spectateur n'a rien à gérer, et ceux qui partagent restent récompensés comme d'habitude.</p>
          <ul className="sc-checks">
            <li><span>Ce que l'application télécharge pour toi <strong>n'est pas compté</strong> et ne crée pas d'obligation de partage.</span></li>
            <li><span>Le partage de l'application <strong>compte normalement en ta faveur</strong> (envoi, points, classements).</span></li>
            <li><span>La disponibilité d'un titre, c'est son nombre de seeders : plus on seede, mieux ça démarre pour tout le monde.</span></li>
          </ul>
        </div>
      </section>

      {eligible ? (
        <section className="sc-sec" id="installer" style={{ display: 'grid', gap: 18 }}>
          <h2>Installer l'application</h2>
          <div className="panel ornate" style={{ textAlign: 'center', ...(isAndroid ? { order: -1 } : {}) }}>
            <img loading="lazy" decoding="async" src="/logo-icon.png" alt="" width={72} height={72} style={{ marginBottom: 10 }} />
            <h3 style={{ margin: '0 0 4px' }}>Seeduction TV pour Android</h3>
            <p className="muted" style={{ margin: '0 0 16px' }}>Un seul fichier pour téléphone, tablette, télé et box Android (le lecteur est intégré : tous les formats, langues audio, sous-titres, reprise, épisode suivant).</p>
            <Meta r={rel.android} />
            <AppChangelog />
            <a href={andUrl} className="download-btn" style={{ display: 'inline-block', textDecoration: 'none' }}>⬇ Télécharger l'application (.apk)</a>
            <p className="muted" style={{ fontSize: 13, margin: '12px 0 0', lineHeight: 1.7 }}>
              Sur une télé ou une box : dans l'application <strong>Downloader</strong>, tape le code <strong>{DOWNLOADER_CODE}</strong>. Le détail pas à pas est ci-dessous. Le même fichier convient aux appareils 32 bits et 64 bits.
            </p>
          </div>
          <SdtvInstallGuide apkUrl={andUrl} />
          <VodPanel />
          <p className="muted" style={{ margin: 0 }}>Une fois connecté : <Link to="/appareils">🎛️ Mon application</Link> montre tes appareils, ce qui joue en direct, tes statistiques et tes notes.</p>
        </section>
      ) : (
        <section className="sc-donate">
          <div className="sc-kicker">Débloque tout ça</div>
          <h2>Un don. Tout le catalogue, dans ta poche et sur ta télé.</h2>
          <p style={{ margin: 0, color: 'var(--text-dim)', maxWidth: '62ch', lineHeight: 1.55 }}>
            Soutenir Seeduction, c'est faire vivre le site, les serveurs et la communauté… et ouvrir l'application : {titles > 0 ? `${n(titles)} titres` : 'tous les films et séries'} à lancer en un clic, sans jamais penser à ton ratio. Ton accès s'active dès que ton don est confirmé.
          </p>
          <div className="sc-cta">
            <Link to="/soutenir" className="download-btn big">❤️ Soutenir et débloquer l'application</Link>
            <span className="muted" style={{ fontSize: 13 }}>{st?.rule}</span>
          </div>
        </section>
      )}

      <section className="sc-sec sc-faq">
        <h2>Questions fréquentes</h2>
        <div style={{ marginTop: 14 }}>{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
      </section>

      {!eligible && (
        <div className="sc-cta" style={{ justifyContent: 'center' }}>
          <Link to="/soutenir" className="download-btn big">❤️ Je veux l'application</Link>
        </div>
      )}
    </div>
  );
}

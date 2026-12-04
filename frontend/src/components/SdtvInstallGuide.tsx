import { useState } from 'react';
import { Link } from 'react-router-dom';

/** Code à saisir dans l'application « Downloader » (télé, box, clé Fire TV) pour obtenir Seeduction TV. Le même est cité dans le Wiki (guide-installer-sdtv). */
export const DOWNLOADER_CODE = '3052561';

type Way = 'downloader' | 'phone' | 'usb';

const WAYS: { id: Way; label: string }[] = [
  { id: 'downloader', label: '📺 Télé et box (Downloader)' },
  { id: 'phone', label: '📱 Téléphone et tablette' },
  { id: 'usb', label: '💾 Clé USB' },
];

/** Tutoriel d'installation de Seeduction TV, une méthode à la fois. */
export default function SdtvInstallGuide({ apkUrl, tvFirst }: { apkUrl: string; tvFirst?: boolean }) {
  const phone = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  const [way, setWay] = useState<Way>(phone && !tvFirst ? 'phone' : 'downloader');
  const step = { marginBottom: 8 } as const;
  return (
    <div className="panel" id="tutoriel">
      <h3 style={{ marginTop: 0 }}>📖 Tutoriel d'installation</h3>
      <div className="row" role="tablist" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {WAYS.map((w) => (
          <button key={w.id} type="button" role="tab" aria-selected={way === w.id} className={way === w.id ? '' : 'secondary'} onClick={() => setWay(w.id)}>{w.label}</button>
        ))}
      </div>

      {way === 'downloader' && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>La méthode la plus simple sur Android TV, Google TV, une box ou une clé Fire TV : aucun fichier à transférer.</p>
          <div style={{ textAlign: 'center', margin: '6px 0 16px' }}>
            <div className="muted" style={{ fontSize: 12.5 }}>Code Downloader</div>
            <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: '0.14em', fontFamily: 'ui-monospace, monospace' }}>{DOWNLOADER_CODE}</div>
          </div>
          <ol style={{ lineHeight: 1.7, paddingLeft: 20, margin: 0 }}>
            <li style={step}><strong>Installe « Downloader »</strong> (par AFTVnews) depuis le magasin d'applications de ta télé : Play Store sur Android TV et Google TV, Appstore sur Fire TV.</li>
            <li style={step}><strong>Autorise Downloader à installer des applications.</strong><br />
              <em>Android TV / Google TV :</em> Paramètres &gt; Applications &gt; Sécurité et restrictions &gt; Sources inconnues, puis active <strong>Downloader</strong>.<br />
              <em>Fire TV :</em> Paramètres &gt; Ma Fire TV &gt; Options pour les développeurs &gt; Installer des applications inconnues &gt; <strong>Downloader</strong>. Si « Options pour les développeurs » n'apparaît pas : Ma Fire TV &gt; À propos, puis appuie sept fois sur le nom de l'appareil.</li>
            <li style={step}><strong>Ouvre Downloader</strong>, clique dans la case de saisie de l'accueil, tape <strong>{DOWNLOADER_CODE}</strong> puis « Go ».</li>
            <li style={step}>Le fichier se télécharge : choisis <strong>Installer</strong>, puis « Terminé ». Downloader propose ensuite de supprimer le fichier : accepte pour libérer de la place.</li>
            <li style={step}><strong>Ouvre Seeduction TV</strong> : un QR code s'affiche. Scanne-le avec ton téléphone (ou va sur <Link to="/tv">la page de connexion de la télé</Link> et saisis le code). Rien à taper à la télécommande.</li>
          </ol>
        </>
      )}

      {way === 'phone' && (
        <ol style={{ lineHeight: 1.7, paddingLeft: 20, margin: 0 }}>
          <li style={step}>Sur l'appareil, <a href={apkUrl}>télécharge l'application (.apk)</a>.</li>
          <li style={step}>Ouvre le fichier depuis les notifications ou le dossier « Téléchargements ».</li>
          <li style={step}>Android demande d'autoriser l'installation depuis ton navigateur (« Sources inconnues ») : accepte. L'application n'est pas sur le Play Store.</li>
          <li style={step}>Si Play Protect avertit, choisis « Installer quand même ».</li>
          <li style={step}>Ouvre Seeduction TV et connecte-toi avec ton identifiant (ou courriel) et ton mot de passe, ou avec le code d'association affiché plus bas.</li>
        </ol>
      )}

      {way === 'usb' && (
        <ol style={{ lineHeight: 1.7, paddingLeft: 20, margin: 0 }}>
          <li style={step}>Sur un ordinateur, <a href={apkUrl}>télécharge l'application (.apk)</a> et copie le fichier sur une clé USB.</li>
          <li style={step}>Branche la clé sur la télé ou la box et ouvre-la avec un gestionnaire de fichiers.</li>
          <li style={step}>Autorise ce gestionnaire de fichiers à installer des applications quand Android le demande, puis installe le fichier.</li>
          <li style={step}>Ouvre Seeduction TV et connecte-toi avec le QR code.</li>
        </ol>
      )}

      <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>
        <strong>Mise à jour :</strong> à chaque démarrage, l'application vérifie s'il y a plus récent, télécharge la nouvelle version et ouvre l'installation : il reste à choisir « Mettre à jour ». Elle s'installe par-dessus, sans rien perdre. Un problème ? Le <Link to="/wiki/guide-installer-sdtv">guide complet du Wiki</Link> donne les solutions.
      </p>
    </div>
  );
}

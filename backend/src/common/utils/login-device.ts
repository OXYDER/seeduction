import { playerFromUserAgent, PLATFORM_LABEL } from './player-agent';

/**
 * L'appareil et l'application d'une connexion, pour l'alerte « nouvelle connexion ». Seuls des noms connus sont repris :
 * le texte envoyé par l'appareil n'entre jamais tel quel dans un courriel. `model` : le modèle annoncé par Seeduction TV.
 */
export function describeLogin(userAgent?: string | null, model?: string | null): { app: string; device: string } {
  const ua = String(userAgent ?? '');
  const player = playerFromUserAgent(ua);
  if (player?.platform === 'ANDROID') {
    // Lettres, chiffres et espaces seulement (pas de points : un courriel en ferait un lien).
    const clean = String(model ?? '').replace(/[^\w +()-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    return { app: `Seeduction TV ${player.version ?? ''}`.trim(), device: clean || 'Appareil Android' };
  }
  if (player) return { app: `Lecteur Seeduction ${player.version ?? ''}`.trim(), device: player.platform === 'DESKTOP' ? 'Ordinateur' : `Ordinateur ${PLATFORM_LABEL[player.platform]}` };

  // L'ordre compte : Edge, Opera et Samsung se présentent aussi comme Chrome, et Chrome comme Safari.
  const app = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
    : /OPR\/|OPiOS/.test(ua) ? 'Opera'
    : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : '';
  const device = /SMART-?TV|SmartTV|Tizen|Web0S|BRAVIA|\bAFT\w|CrKey/i.test(ua) ? 'Télévision'
    : /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) ? 'iPad'
    : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Téléphone Android' : 'Tablette Android')
    : /CrOS/.test(ua) ? 'Chromebook'
    : /Windows/.test(ua) ? 'Ordinateur Windows'
    : /Macintosh/.test(ua) ? 'Mac'
    : /Linux|X11/.test(ua) ? 'Ordinateur Linux'
    : 'Appareil inconnu';
  return { app: app ? `${app} (navigateur)` : 'Application inconnue', device };
}

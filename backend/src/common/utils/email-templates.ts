/**
 * Les courriels de Seeduction : un seul gabarit sobre (nuit et or), aucune image ni mouchard.
 * Règle : aucun courriel ne contient les mots « torrent » ni « tracker » (voir `clean`, appliqué à tout ce qui vient d'ailleurs).
 */

export interface Mail { subject: string; text: string; html: string }

interface Content {
  subject: string;
  /** Le grand titre du message. */
  title: string;
  name?: string;
  paragraphs: string[];
  /** Un code à 6 chiffres à recopier. */
  code?: string;
  /** Des détails, un par ligne : « Appareil : iPhone ». */
  rows?: [string, string][];
  /** Des chiffres mis en valeur, côte à côte. */
  stats?: { label: string; value: string }[];
  /** Une ou plusieurs listes ; `mark` et `color` distinguent les bons coups de ce qui est à améliorer. */
  lists?: { heading?: string; items: string[]; mark?: string; color?: string }[];
  button?: { label: string; url: string };
  /** Un second recours, en simple lien sous le bouton. */
  link?: { label: string; url: string };
  /** Une petite ligne grise sous le bouton. */
  note?: string;
  /** Courriel facultatif : le pied offre de s'en désabonner. */
  unsubscribeUrl?: string;
  /** Pourquoi ce courriel facultatif est envoyé (par défaut : conseils et bilans). */
  why?: string;
}

/** Les mots interdits dans les courriels, y compris dans un texte écrit par l'équipe ou un nom de fichier. Les adresses restent intactes. */
export const clean = (s: string) =>
  String(s ?? '').split(/(https?:\/\/\S+)/).map((part, i) => (i % 2 ? part : part
    .replace(/trackers?/gi, (w) => (/s$/i.test(w) ? 'sites' : 'site'))
    .replace(/torrents?/gi, (w) => (/s$/i.test(w) ? 'partages' : 'partage')))).join('');

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function render(c: Content): Mail {
  const title = clean(c.title);
  const hello = c.name ? `Bonjour ${clean(c.name)},` : 'Bonjour,';
  const paragraphs = c.paragraphs.map(clean);
  const stats = (c.stats ?? []).map((s) => ({ label: clean(s.label), value: clean(s.value) }));
  const lists = (c.lists ?? []).filter((l) => l.items.length).map((l) => ({ heading: clean(l.heading ?? ''), items: l.items.map(clean), mark: l.mark ?? '•', color: l.color ?? '#E0B84A' }));
  const rows = (c.rows ?? []).map(([label, value]) => [clean(label), clean(value)]);
  const note = c.note ? clean(c.note) : '';
  const why = c.why ?? (c.unsubscribeUrl ? 'Tu reçois ces conseils et bilans parce que tu as un compte Seeduction.' : 'Message important lié à ton compte Seeduction.');

  const text = [
    hello, '', ...paragraphs.flatMap((p) => [p, '']),
    ...(rows.length ? [...rows.map(([label, value]) => `${label} : ${value}`), ''] : []),
    ...(c.code ? [`    ${c.code}`, ''] : []),
    ...(stats.length ? [...stats.map((s) => `${s.label} : ${s.value}`), ''] : []),
    ...lists.flatMap((l) => [...(l.heading ? [l.heading] : []), ...l.items.map((i) => `- ${i}`), '']),
    ...(c.button ? [`${clean(c.button.label)} : ${c.button.url}`, ''] : []),
    ...(c.link ? [`${clean(c.link.label)} : ${c.link.url}`, ''] : []),
    ...(note ? [note, ''] : []),
    '— Seeduction', why,
    ...(c.unsubscribeUrl ? [`Me désabonner : ${c.unsubscribeUrl}`] : []),
  ].join('\n');

  const p = (s: string, style = 'color:#C9D0E3;font-size:15px;line-height:24px;margin:0 0 14px') => `<p style="${style}">${s}</p>`;
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(clean(c.subject))}</title></head>
<body style="margin:0;padding:0;background:#06080F;font-family:${FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#06080F" style="background:#06080F"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 16px;color:#F3D78A;font-size:19px;font-weight:800;letter-spacing:6px">SEEDUCTION</td></tr>
<tr><td bgcolor="#11172A" style="background:#11172A;border:1px solid #232C47;border-top:3px solid #E0B84A;border-radius:6px;padding:28px 26px">
<h1 style="margin:0 0 18px;color:#F5F7FC;font-size:22px;line-height:29px;font-weight:700">${esc(title)}</h1>
${p(esc(hello))}
${paragraphs.map((s) => p(esc(s))).join('\n')}
${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0A0F1D" style="background:#0A0F1D;border-radius:6px;margin:0 0 16px">${rows.map(([label, value]) => `<tr><td valign="top" style="padding:8px 12px;width:96px;color:#9BA3BA;font-size:13px;line-height:19px">${esc(label)}</td><td style="padding:8px 12px 8px 0;color:#F5F7FC;font-size:14px;line-height:19px;font-weight:600">${esc(value)}</td></tr>`).join('')}</table>` : ''}
${c.code ? `<div style="margin:6px 0 18px;padding:16px;background:#06080F;border:1px solid #3A3320;border-radius:6px;color:#F3D78A;font:700 30px/36px Consolas,Menlo,monospace;letter-spacing:10px;text-align:center">${esc(c.code)}</div>` : ''}
${stats.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="margin:0 -6px 16px"><tr>${stats.map((s) => `<td width="${Math.floor(100 / stats.length)}%" align="center" bgcolor="#0A0F1D" style="background:#0A0F1D;border-radius:6px;padding:12px 4px"><div style="color:#F3D78A;font-size:19px;font-weight:800">${esc(s.value)}</div><div style="color:#9BA3BA;font-size:11px;line-height:15px;margin-top:3px">${esc(s.label)}</div></td>`).join('')}</tr></table>` : ''}
${lists.map((l) => `${l.heading ? p(esc(l.heading), `color:${l.color};font-size:14px;font-weight:700;margin:6px 0 8px`) : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px">${l.items.map((i) => `<tr><td valign="top" style="width:18px;color:${l.color};font-size:14px;line-height:22px">${l.mark}</td><td style="color:#C9D0E3;font-size:14px;line-height:22px;padding-bottom:5px">${esc(i)}</td></tr>`).join('')}</table>`).join('')}
${c.button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 6px"><tr><td bgcolor="#E0B84A" style="background:#E0B84A;border-radius:4px"><a href="${esc(c.button.url)}" style="display:inline-block;padding:12px 24px;color:#1C1404;font-size:14px;font-weight:700;text-decoration:none">${esc(clean(c.button.label))}</a></td></tr></table>` : ''}
${c.link ? p(`<a href="${esc(c.link.url)}" style="color:#F3D78A">${esc(clean(c.link.label))}</a>`, 'font-size:13px;line-height:20px;margin:12px 0 0') : ''}
${note ? p(esc(note), 'color:#8089A3;font-size:12px;line-height:18px;margin:14px 0 0') : ''}
</td></tr>
<tr><td style="padding:16px 4px 0;color:#69718A;font-size:11px;line-height:17px">${esc(why)}${c.unsubscribeUrl ? ` <a href="${esc(c.unsubscribeUrl)}" style="color:#9BA3BA">Me désabonner</a>` : ''}</td></tr>
</table></td></tr></table></body></html>`;

  return { subject: clean(c.subject), text, html };
}

// ------------------------------------------------------------------ compte et sécurité

const codeMail = (subject: string, title: string, intro: string) => (v: { name: string; code: string; url: string; delay: string }) => render({
  subject, title, name: v.name,
  paragraphs: [intro],
  code: v.code,
  button: { label: 'Confirmer', url: v.url },
  note: `Valable ${v.delay}, une seule fois. Si la demande ne vient pas de toi, ignore ce message.`,
});

export const confirmSignup = codeMail('Confirme ton compte Seeduction', 'Bienvenue sur Seeduction', 'Entre ce code pour activer ton compte, ou touche le bouton.');
export const confirmPassword = codeMail('Confirme ton nouveau mot de passe', 'Nouveau mot de passe', 'Entre ce code pour confirmer le changement de ton mot de passe.');
export const confirmEmail = codeMail('Confirme ta nouvelle adresse courriel', 'Nouvelle adresse courriel', 'Entre ce code pour confirmer que cette adresse est bien la tienne.');
export const confirmReactivation = (v: { name: string; url: string }) => render({
  subject: 'Réactive ton compte Seeduction', title: 'Heureux de te revoir', name: v.name,
  paragraphs: ['Pour réactiver ton compte, touche le bouton et confirme. La réactivation prendra effet 48 heures plus tard, et 25 % de tes points bonus seront retirés.'],
  button: { label: 'Réactiver mon compte', url: v.url },
  note: 'Lien valable 24 heures, une seule fois. Si la demande ne vient pas de toi, change ton mot de passe.',
});

/** Deuxième désactivation : le lien mène au formulaire de demande. */
export const reactivationRequest = (v: { name: string; url: string }) => render({
  subject: 'Demande la réactivation de ton compte', title: 'Écris à l’équipe', name: v.name,
  paragraphs: ['Ton compte a été désactivé une deuxième fois. Explique à l’équipe pourquoi le réactiver : elle te répondra par courriel. Si elle accepte, 50 % de tes points bonus seront retirés.'],
  button: { label: 'Écrire ma demande', url: v.url },
  note: 'Lien valable 24 heures, une seule fois.',
});

export const securityAlert = (v: { name: string; what: string; contactUrl: string; resetUrl: string }) => render({
  subject: 'Alerte de sécurité sur ton compte', title: 'Ton compte a été modifié', name: v.name,
  paragraphs: [v.what, "Si ce n'est pas toi, contacte l'équipe sans attendre : quelqu'un d'autre a peut-être accès à ton compte."],
  button: { label: 'Contacter l’équipe', url: v.contactUrl },
  link: { label: 'Choisir un nouveau mot de passe', url: v.resetUrl },
});

export const forgotPassword = (v: { name: string; url: string }) => render({
  subject: 'Réinitialise ton mot de passe', title: 'Mot de passe oublié', name: v.name,
  paragraphs: ['Choisis un nouveau mot de passe en touchant le bouton.'],
  button: { label: 'Choisir un mot de passe', url: v.url },
  note: "Valable 1 heure, une seule fois. Si tu n'as rien demandé, ignore ce message : ton mot de passe ne change pas.",
});

export const forcedReset = (v: { name: string; url: string; hours: number }) => render({
  subject: 'Choisis un nouveau mot de passe', title: 'Une mesure de sécurité', name: v.name,
  paragraphs: ["L'équipe te demande de choisir un nouveau mot de passe avant ta prochaine connexion."],
  button: { label: 'Choisir un mot de passe', url: v.url },
  note: `Valable ${v.hours} heures, une seule fois.`,
});

export const newAddress = (v: { name: string; ip: string; device: string; app: string; when: string; url: string; contactUrl: string }) => render({
  subject: 'Nouvelle connexion à ton compte', title: 'Connexion depuis une nouvelle adresse', name: v.name,
  paragraphs: ["Ton compte vient d'être ouvert. Si c'est toi, tu n'as rien à faire. Sinon, change ton mot de passe et déconnecte tous tes appareils."],
  rows: [['Appareil', v.device], ['Application', v.app], ['Adresse', v.ip], ['Quand', v.when]],
  button: { label: 'Vérifier mon compte', url: v.url },
  link: { label: 'Contacter l’équipe', url: v.contactUrl },
});

export const supportReply = (v: { name: string; number: number; subject: string; status: string; preview: string; url: string }) => render({
  subject: `Réponse à ton billet n° ${v.number}`, title: "L'équipe t'a répondu", name: v.name,
  paragraphs: [`Billet « ${v.subject} » (${v.status}) :`, `« ${v.preview} »`],
  button: { label: 'Lire et répondre', url: v.url },
});

export const lockdown = (v: { by: string }) => render({
  subject: 'Alerte générale Seeduction déclenchée', title: 'Le site est verrouillé',
  paragraphs: [`Seeduction vient d'être verrouillé par ${v.by} : les données sont chiffrées et le site reste fermé jusqu'à la saisie du mot de passe de déverrouillage.`, "Si ce n'est pas prévu, contacte immédiatement les autres administrateurs."],
});

// ------------------------------------------------------------------ activité du compte

export const inactiveFirst = (v: { name: string; deadline: string; url: string }) => render({
  subject: 'On ne t’a pas vu depuis un mois', title: 'Passe nous voir', name: v.name,
  paragraphs: ['Ça fait un mois que tu ne t’es pas connecté.', `Une seule visite suffit à garder ton compte actif. Sans connexion, il sera désactivé le ${v.deadline}.`],
  button: { label: 'Me connecter', url: v.url },
});

export const inactiveSecond = (v: { name: string; deadline: string; url: string }) => render({
  subject: 'Ton compte sera désactivé dans un mois', title: 'Deux mois sans visite', name: v.name,
  paragraphs: [`Ton compte sera désactivé le ${v.deadline} si tu ne te connectes pas d’ici là.`, 'Une connexion, et le compteur repart à zéro.'],
  button: { label: 'Me connecter', url: v.url },
});

export const inactiveLast = (v: { name: string; deadline: string; url: string }) => render({
  subject: 'Dernier rappel : il te reste une semaine', title: 'Plus qu’une semaine', name: v.name,
  paragraphs: [`Ton compte sera désactivé le ${v.deadline}.`, 'Connecte-toi avant cette date pour le conserver. Ensuite, la réactivation demande un délai et te coûte des points.'],
  button: { label: 'Garder mon compte', url: v.url },
});

/** Pour qui partage encore sans se connecter : un merci, et aucune menace. */
export const inactiveSharing = (v: { name: string; url: string }) => render({
  subject: 'Merci de continuer à partager', title: 'Merci !', name: v.name,
  paragraphs: ['Ça fait un moment qu’on ne t’a pas vu, mais tu continues de partager. C’est grâce à des membres comme toi que Seeduction vit.', 'Ton compte reste actif tant que tu partages. Passe nous dire bonjour quand tu veux.'],
  button: { label: 'Visiter Seeduction', url: v.url },
});

/** `step` : la combientième désactivation (la réactivation se durcit à chaque fois). */
export const deactivated = (v: { name: string; url: string; contactUrl: string; step: 1 | 2 | 3 }) => render({
  subject: 'Ton compte est désactivé', title: 'Compte désactivé', name: v.name,
  paragraphs: ['Trois mois se sont écoulés sans connexion : ton compte est maintenant désactivé. Rien n’est supprimé.', [
    'Pour revenir, connecte-toi avec ton mot de passe habituel : on t’envoie un lien, puis ton compte est réactivé 48 heures après ta confirmation. 25 % de tes points bonus seront retirés.',
    'C’est la deuxième fois. Pour revenir, connecte-toi : on t’envoie un lien pour écrire ta demande à l’équipe, qui décidera. Si elle est acceptée, 50 % de tes points bonus seront retirés.',
    'C’est la troisième fois. Seul un administrateur peut maintenant réactiver ton compte : écris-lui pour lui expliquer la situation.',
  ][v.step - 1]],
  button: v.step === 3 ? { label: 'Contacter un administrateur', url: v.contactUrl } : { label: 'Revenir sur Seeduction', url: v.url },
  link: v.step === 3 ? undefined : { label: 'Contacter l’équipe', url: v.contactUrl },
});

export const reactivationScheduled = (v: { name: string; when: string }) => render({
  subject: 'Ta réactivation est confirmée', title: 'Encore un peu de patience', name: v.name,
  paragraphs: [`Ton compte sera de nouveau actif le ${v.when}.`, 'On t’écrit dès que c’est fait.'],
});

export const reactivated = (v: { name: string; url: string; lost: number }) => render({
  subject: 'Ton compte est réactivé', title: 'Bon retour parmi nous', name: v.name,
  paragraphs: ['Ton compte est de nouveau actif.', `${v.lost > 0 ? `Comme prévu au retour d’un compte désactivé, ${v.lost} points bonus ont été retirés. ` : ''}Connecte-toi au moins une fois aux trois mois pour le garder.`],
  button: { label: 'Me connecter', url: v.url },
});

export const reactivationReceived = (v: { name: string }) => render({
  subject: 'Ta demande de réactivation est reçue', title: 'Demande reçue', name: v.name,
  paragraphs: ['L’équipe va l’examiner et te répondra par courriel. Si elle accepte, 50 % de tes points bonus seront retirés.'],
});

export const reactivationRefused = (v: { name: string; reason?: string | null; contactUrl: string }) => render({
  subject: 'Ta demande de réactivation', title: 'Demande refusée', name: v.name,
  paragraphs: ['L’équipe n’a pas accepté de réactiver ton compte pour le moment.', ...(v.reason ? [`Motif : ${v.reason}`] : [])],
  button: { label: 'Contacter l’équipe', url: v.contactUrl },
});

// ------------------------------------------------------------------ partage et ratio

export const seedReminder = (v: { name: string; titles: string[]; hours: number; url: string }) => render({
  subject: v.titles.length > 1 ? `${v.titles.length} partages à reprendre` : 'Un partage à reprendre', title: 'Il te reste du temps', name: v.name,
  paragraphs: [`Pour éviter un avertissement, reprends le partage ${v.titles.length > 1 ? 'de ces titres' : 'de ce titre'} jusqu’à ${v.hours} heures au total, ou jusqu’à un ratio de 1.`],
  lists: [{ items: v.titles.slice(0, 8).concat(v.titles.length > 8 ? [`… et ${v.titles.length - 8} autre(s)`] : []) }],
  button: { label: 'Voir mes partages', url: v.url },
});

export const lowRatio = (v: { name: string; ratio: string; min: string; url: string }) => render({
  subject: 'Ton ratio approche du minimum', title: 'Un petit coup de pouce', name: v.name,
  paragraphs: ['Ton ratio approche du minimum requis pour continuer à télécharger.'],
  stats: [{ label: 'Ton ratio', value: v.ratio }, { label: 'Minimum', value: v.min }],
  lists: [{ heading: 'Pour le remonter', items: ['Laisse tes titres terminés en partage le plus longtemps possible.', 'Choisis des titres marqués « freeleech » : ils ne comptent pas dans ce que tu télécharges.', 'Échange tes points bonus à la boutique.'] }],
  button: { label: 'Voir mon ratio', url: v.url },
});

export const teamWarning = (v: { name: string; reason: string; url: string }) => render({
  subject: 'Un avertissement de l’équipe', title: 'Avertissement', name: v.name,
  paragraphs: ['L’équipe a ajouté un avertissement à ton dossier :', `« ${v.reason} »`, 'Si tu veux en discuter, écris-nous au soutien.'],
  button: { label: 'Contacter l’équipe', url: v.url },
});

export const banned = (v: { name: string; reason?: string | null; contactUrl: string }) => render({
  subject: 'Ton compte est suspendu', title: 'Compte suspendu', name: v.name,
  paragraphs: ['L’équipe a suspendu ton compte.', ...(v.reason ? [`Motif : ${v.reason}`] : []), 'Si tu penses qu’il s’agit d’une erreur, écris à l’équipe.'],
  button: { label: 'Contacter l’équipe', url: v.contactUrl },
});

// ------------------------------------------------------------------ facultatifs (avec désabonnement)

export const welcomeDay1 = (v: { name: string; url: string; unsubscribeUrl: string }) => render({
  subject: 'Bien démarrer sur Seeduction', title: 'Trois choses à savoir', name: v.name,
  paragraphs: ['Bienvenue ! Voici l’essentiel pour bien partir.'],
  lists: [{ items: ['Après un téléchargement, continue de partager au moins 72 heures.', 'Les titres « freeleech » ne comptent pas dans ce que tu télécharges : parfaits pour commencer.', 'Connecte-toi au moins une fois aux trois mois pour garder ton compte.'] }],
  button: { label: 'Lire le guide', url: v.url },
  unsubscribeUrl: v.unsubscribeUrl,
});

const of = (word: string) => (/^[aeiouhéà]/i.test(word) ? `d’${word}` : `de ${word}`);
const plusMinus = (good: string[], improve: string[], improveHeading: string) => [
  { heading: 'Tes bons coups', items: good, mark: '✓', color: '#6FD6A0' },
  { heading: improveHeading, items: improve, mark: '→', color: '#F3D78A' },
];

export const welcomeDay7 = (v: { name: string; good: string[]; improve: string[]; url: string; unsubscribeUrl: string }) => render({
  subject: 'Ta première semaine', title: 'Ta première semaine', name: v.name,
  paragraphs: ['Une semaine déjà ! Voici comment ça se passe pour toi.'],
  lists: plusMinus(v.good, v.improve, 'Pour aller plus loin'),
  button: { label: 'Découvrir Seeduction', url: v.url },
  unsubscribeUrl: v.unsubscribeUrl,
});

/** Trois jours avant un freeleech ou un événement. `tv` : Seeduction TV sera ouverte à tous pendant ce temps. */
export const eventSoon = (v: { name: string; event: string; start: string; end: string; tv: boolean; url: string; tvUrl: string; unsubscribeUrl: string }) => render({
  subject: `Bientôt : ${v.event}`, title: v.event, name: v.name,
  paragraphs: [`Du ${v.start} au ${v.end}, c’est freeleech sur Seeduction.`],
  lists: [{ heading: 'Pendant ce temps', items: [
    'Ce que tu télécharges ne compte pas dans ton ratio.',
    'Ce que tu partages compte toujours : une belle occasion de remonter ton ratio.',
    ...(v.tv ? ['Seeduction TV est ouverte à tous les membres : films et séries sur téléphone, tablette et télé.'] : []),
  ] }],
  button: { label: 'Voir Seeduction', url: v.url },
  link: v.tv ? { label: 'Installer Seeduction TV', url: v.tvUrl } : undefined,
  unsubscribeUrl: v.unsubscribeUrl,
  why: 'Tu reçois les annonces de freeleech et d’événements parce que tu as un compte Seeduction.',
});

export const monthlyReport = (v: { name: string; month: string; stats: { label: string; value: string }[]; comment: string; good: string[]; improve: string[]; url: string; unsubscribeUrl: string }) => render({
  // « d’avril », « de mars »
  subject: `Ton bilan ${of(v.month)}`, title: `Ton mois ${of(v.month)}`, name: v.name,
  paragraphs: [v.comment],
  stats: v.stats,
  lists: plusMinus(v.good, v.improve, 'À améliorer'),
  button: { label: 'Voir mon récap complet', url: v.url },
  unsubscribeUrl: v.unsubscribeUrl,
});

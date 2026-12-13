import { deactivated, reactivationRefused, reactivationRequest, confirmReactivation, type Mail } from './email-templates';
import { createMailLink, type LinkPurpose } from './mail-links';
import { fmtDateTime, reachable } from './mail-format';

interface Sender { enabled: boolean; siteUrl(): string; send(to: string, subject: string, text: string, html?: string): Promise<boolean> }

/** Pas deux fois le même courriel en moins de dix minutes, même si le membre insiste sur « Se connecter ». */
const AGAIN_MS = 10 * 60_000;

/**
 * Un membre désactivé pour inactivité vient de donner le bon mot de passe : on lui envoie le courriel de l'étape où il en est
 * et on renvoie le message à montrer. Nul si le compte n'a pas été désactivé pour inactivité.
 */
export async function inactivityLoginMessage(prisma: any, mail: Sender, user: { id: string; username: string; email: string }): Promise<string | null> {
  const row = await prisma.memberMail.findUnique({ where: { userId: user.id } });
  if (!row?.disabledAt) return null;
  if (row.reactivateAt) return `Ta réactivation est confirmée : ton compte sera de nouveau actif le ${fmtDateTime(row.reactivateAt)}.`;
  if (row.requestAt) return 'Ta demande de réactivation est à l’étude : tu recevras un courriel.';
  if (!mail.enabled || !reachable(user.email)) return 'Ton compte est désactivé pour inactivité : contacte un administrateur.';

  // 1re fois : un lien pour confirmer ; 2e : un lien pour écrire sa demande ; ensuite (ou demande refusée) : seulement écrire à un administrateur.
  const stage = row.refusedAt ? 'refused' : row.disableCount <= 1 ? 'confirm' : row.disableCount === 2 ? 'request' : 'admin';
  const purpose: LinkPurpose = stage === 'confirm' || stage === 'request' ? 'REACTIVATE' : 'CONTACT';
  const recent = await prisma.mailLink.findFirst({ where: { userId: user.id, purpose, createdAt: { gt: new Date(Math.max(Date.now() - AGAIN_MS, row.disabledAt.getTime() + 60_000)) } }, select: { hash: true } });
  if (recent) return 'Ton compte est désactivé pour inactivité. Un courriel vient de t’être envoyé : regarde ta boîte de réception et tes courriels indésirables.';

  const site = mail.siteUrl();
  const url = await createMailLink(prisma, { userId: user.id, purpose, email: user.email }, site);
  const m: Mail = stage === 'confirm' ? confirmReactivation({ name: user.username, url })
    : stage === 'request' ? reactivationRequest({ name: user.username, url })
    : stage === 'refused' ? reactivationRefused({ name: user.username, contactUrl: url })
    : deactivated({ name: user.username, url: `${site}/login`, contactUrl: url, step: 3 });
  if (!(await mail.send(user.email, m.subject, m.text, m.html))) return 'Ton compte est désactivé pour inactivité. Le courriel n’a pas pu partir : réessaie plus tard.';
  return purpose === 'REACTIVATE'
    ? 'Ton compte est désactivé pour inactivité. Un courriel avec le lien de réactivation vient de t’être envoyé.'
    : 'Ton compte est désactivé. Seul un administrateur peut le réactiver : un courriel avec un lien pour lui écrire vient de t’être envoyé.';
}

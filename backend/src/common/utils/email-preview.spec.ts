import * as fs from 'fs';
import * as t from './email-templates';
import { advise, IDEAS, monthComment, type MemberFacts } from './member-advice';
import { middle, star, struggling } from './member-advice.fixtures';

const url = 'https://seeduction.example/profile';
const off = 'https://seeduction.example/api/emails/unsubscribe?u=x';
const name = 'Camille';
const contactUrl = 'https://seeduction.example/contact';
const resetUrl = 'https://seeduction.example/forgot-password';

const week = (f: MemberFacts) => t.welcomeDay7({ name, ...advise({ ...f, period: 'cette semaine', days: 7, seedDays: Math.min(f.seedDays, 6) }), url, unsubscribeUrl: off });
const report = (f: MemberFacts, [up, down, ratio, pts]: string[]) => t.monthlyReport({
  name, month: 'février', comment: monthComment(f), ...advise(f), url, unsubscribeUrl: off,
  stats: [{ label: 'Partagé', value: up }, { label: 'Téléchargé', value: down }, { label: 'Ratio', value: ratio }, { label: 'Points gagnés', value: pts }],
});

/** Tous les courriels, avec des exemples : sert au contrôle des mots interdits et à l'aperçu (APERCU_COURRIELS=chemin.html). */
export const samples: [string, string, t.Mail][] = [
  ['Compte', 'Inscription', t.confirmSignup({ name, code: '482913', url, delay: '24 heures' })],
  ['Compte', 'Nouveau mot de passe', t.confirmPassword({ name, code: '105577', url, delay: '30 minutes' })],
  ['Compte', 'Nouvelle adresse courriel', t.confirmEmail({ name, code: '660241', url, delay: '30 minutes' })],
  ['Compte', 'Mot de passe oublié', t.forgotPassword({ name, url })],
  ['Compte', 'Réinitialisation exigée par l’équipe', t.forcedReset({ name, url, hours: 24 })],
  ['Compte', 'Alerte : compte modifié', t.securityAlert({ name, what: "Le mot de passe de ton compte Seeduction vient d'être modifié.", contactUrl, resetUrl })],
  ['Compte', 'Connexion d’une nouvelle adresse (1 par semaine au plus)', t.newAddress({ name, ip: '203.0.113.24', device: 'Ordinateur Windows', app: 'Chrome (navigateur)', when: '14 mars 2027 à 21 h 05', url, contactUrl })],
  ['Inactivité', 'Jour 30', t.inactiveFirst({ name, deadline: '14 mars 2027', url })],
  ['Inactivité', 'Jour 60', t.inactiveSecond({ name, deadline: '14 mars 2027', url })],
  ['Inactivité', 'Jour 83 (une semaine avant)', t.inactiveLast({ name, deadline: '14 mars 2027', url })],
  ['Inactivité', 'Membre absent qui partage encore (à la place des trois)', t.inactiveSharing({ name, url })],
  ['Inactivité', 'Jour 90 : désactivé (1re fois)', t.deactivated({ name, url, contactUrl, step: 1 })],
  ['Inactivité', 'Jour 90 : désactivé (2e fois)', t.deactivated({ name, url, contactUrl, step: 2 })],
  ['Inactivité', 'Jour 90 : désactivé (3e fois)', t.deactivated({ name, url, contactUrl, step: 3 })],
  ['Réactivation', '1re fois : confirmation', t.confirmReactivation({ name, url })],
  ['Réactivation', '1re fois : délai de 48 heures', t.reactivationScheduled({ name, when: '16 mars 2027 à 14 h' })],
  ['Réactivation', '2e fois : lien pour écrire la demande', t.reactivationRequest({ name, url })],
  ['Réactivation', '2e fois : demande reçue', t.reactivationReceived({ name })],
  ['Réactivation', 'Compte réactivé', t.reactivated({ name, url, lost: 1250 })],
  ['Réactivation', '2e fois : demande refusée', t.reactivationRefused({ name, reason: 'Absences répétées sans explication.', contactUrl })],
  ['Partage', 'Avant un avertissement (regroupé, 1 par jour au plus)', t.seedReminder({ name, titles: ['La Petite Vie — Saison 1', 'Dune : deuxième partie'], hours: 72, url })],
  ['Partage', 'Ratio proche du minimum (une fois)', t.lowRatio({ name, ratio: '0,58', min: '0,50', url })],
  ['Équipe', 'Avertissement', t.teamWarning({ name, reason: 'Commentaires déplacés sous un partage.', url })],
  ['Équipe', 'Suspension', t.banned({ name, reason: 'Non-respect répété des règles.', contactUrl })],
  ['Équipe', 'Réponse à un billet', t.supportReply({ name, number: 128, subject: 'Lecture qui coupe', status: 'Répondu', preview: 'Peux-tu essayer avec la dernière version de Seeduction TV ?', url })],
  ['Équipe', 'Alerte générale (administrateurs seulement)', t.lockdown({ by: 'OXYDE' })],
  ['Événements', 'Freeleech, 3 jours avant (Seeduction TV ouverte)', t.eventSoon({ name, event: 'Freeleech des Fêtes', start: '18 décembre 2026 à 18 h 00', end: '21 décembre 2026 à 23 h 59', tv: true, url, tvUrl: 'https://seeduction.example/wiki/guide-installer-sdtv', unsubscribeUrl: off })],
  ['Événements', 'Freeleech, 3 jours avant (sans Seeduction TV)', t.eventSoon({ name, event: 'Freeleech de la relâche', start: '1 mars 2027 à 0 h 00', end: '3 mars 2027 à 23 h 59', tv: false, url, tvUrl: url, unsubscribeUrl: off })],
  ['Facultatifs', 'Jour 1', t.welcomeDay1({ name, url, unsubscribeUrl: off })],
  ['Facultatifs', 'Jour 7 — bien parti', week({ ...star, ratio: 1.3, seedingNow: 4, uploadsApproved: 0, badges: 1, points: 300, messages: 1, twoFactor: false, completed: 3 })],
  ['Facultatifs', 'Jour 7 — n’a encore rien fait', week({ ...middle, ratio: null, upload: 0, download: 0, seedDays: 0, seedingNow: 0, toComplete: 0, completed: 0, watched: 0, avatar: false })],
  ['Facultatifs', 'Bilan mensuel — membre exemplaire', report(star, ['300 Go', '90 Go', '2,40', '9 120'])],
  ['Facultatifs', 'Bilan mensuel — membre moyen', report(middle, ['40 Go', '55 Go', '0,92', '640'])],
  ['Facultatifs', 'Bilan mensuel — membre en difficulté', report(struggling, ['8 Go', '31 Go', '0,55', '110'])],
];

describe('Courriels', () => {
  it('ne contiennent jamais « torrent » ni « tracker », même venu d’un texte libre', () => {
    const hostile = [...samples.map((s) => s[2]),
      t.teamWarning({ name: 'Torrent', reason: 'Torrents ajoutés sur un autre tracker', url }),
      t.seedReminder({ name, titles: ['Film.torrent'], hours: 72, url })];
    for (const m of hostile) {
      const words = (m.subject + m.text + m.html).replace(/https?:\/\/[^\s"<]+/g, '');
      expect(words).not.toMatch(/torrent|tracker/i);
    }
  });

  it('échappent le texte libre et gardent une version texte avec le lien', () => {
    const m = t.teamWarning({ name, reason: '<script>x</script>', url });
    expect(m.html).not.toContain('<script>');
    expect(m.text).toContain(url);
  });

  it('écrit l’aperçu quand on le demande', () => {
    const out = process.env.APERCU_COURRIELS;
    if (!out) return;
    let group = '';
    const cards = samples.map(([g, label, m], i) => {
      const head = g !== group ? `<h2>${(group = g)}</h2>` : '';
      const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(m.html)![1]; // les styles sont dans chaque élément : le courriel se montre tel quel, sans script
      return `${head}<section><h3>${i + 1}. ${label}</h3><p class="s">Objet : <b>${m.subject}</b></p><div class="m">${body}</div></section>`;
    }).join('\n');
    const example = { ...middle, ratio: 0.9, hnr: 2, toComplete: 2, uploadsApproved: 2, badges: 2, messages: 4, seedDays: 24, seedingNow: 14, points: 6400 };
    const bank = (kind: 'bien' | 'mieux', heading: string) => `<h2>${heading}</h2><table>${IDEAS.filter((i) => i.kind === kind).map((i) => `<tr><th>${i.when}</th><td>${i.texts.map((f) => `<div>${f({ ...example, ratio: /2 et plus/.test(i.when) ? 2.4 : /entre 1 et 2/.test(i.when) ? 1.4 : /sous 0,70/.test(i.when) ? 0.55 : example.ratio })}</div>`).join('')}</td></tr>`).join('')}</table>`;
    const ideas = `<section>${bank('bien', 'Banque d’idées — les bons coups')}${bank('mieux', 'Banque d’idées — à améliorer')}</section>`;
    fs.writeFileSync(out, `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Courriels Seeduction</title><style>body{margin:0;padding:24px max(16px,3vw);background:#1b1f2a;color:#eef1f8;font:14px/1.5 system-ui,sans-serif}h1{margin:0 0 4px}h2{margin:34px 0 4px;color:#f3d78a;border-bottom:1px solid #39415a;padding-bottom:6px}section{max-width:600px;margin:0 auto 26px}h1,h2{max-width:600px;margin-left:auto;margin-right:auto}h3{margin:16px 0 2px;font-size:15px}.s{margin:0 0 8px;color:#aab2c8}.m{border-radius:8px;overflow:hidden;background:#06080f;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif}.m h1{max-width:none;margin:0 0 18px}table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:8px 6px;border-bottom:1px solid #2c3347}th{width:34%;color:#f3d78a;font-weight:600}td div{margin:0 0 6px}</style></head><body><h1>Courriels Seeduction — aperçu (${samples.length})</h1>${cards}${ideas}</body></html>`, 'utf8');
  });
});

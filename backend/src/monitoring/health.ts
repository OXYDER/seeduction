/**
 * Santé du site : évaluation des contrôles et décision des alertes (logique pure, sans base de données ni réseau).
 */
import { JobMonitor, JobState } from '../common/utils/job-monitor';

export type Level = 'ok' | 'warn' | 'error';
export interface Check { id: string; label: string; level: Level; detail: string }

export interface HealthInput {
  /** `slowForMs` : depuis combien de temps les mesures sont lentes sans interruption (absent = on ne sait pas : une mesure lente suffit). */
  db: { ok: boolean; latencyMs: number | null; slowForMs?: number };
  secretWeakness: string | null;
  configWeaknesses?: string[];
  /** Administrateurs actifs sans double authentification (leurs noms). */
  staffWithout2fa?: string[];
  jobs: JobState[];
  jobMonitor: JobMonitor;
  nhl: { lastOkAt: number | null; lastErrorAt: number | null; lastError: string | null };
  rssMB: number;
  /** Pannes (réponses 500) des 10 dernières minutes. */
  errors5xxLast10min: number;
  /** Les routes les plus touchées, pour savoir quoi regarder. */
  errorRoutes?: { route: string; count: number }[];
  smtpConfigured: boolean;
  now?: number;
}

/** Libellés lisibles des tâches suivies. */
export const JOB_LABEL: Record<string, string> = {
  'picks.tick': 'Pronostics LNH : synchronisation et règlement', 'picks.weekly': 'Pronostics LNH : prix de la semaine', 'tournament.weekly': 'Tournoi de la semaine : règlement du lundi', 'moj.tick': 'Mise-O-jeu : règlement des matchs',
  'hilo.sweep': 'Plus haut ou plus bas : parties abandonnées', 'blackjack.sweep': 'Blackjack : parties abandonnées', 'quiz.podium': 'Quiz : podium de la veille',
  'games.cashback': 'Remise de fidélité des jeux', 'economy.watch': 'Économie des points : surveillance', 'security.watch': 'Sécurité : surveillance des connexions suspectes',
};

const worse = (a: Level, b: Level): Level => (a === 'error' || b === 'error' ? 'error' : a === 'warn' || b === 'warn' ? 'warn' : 'ok');
const ago = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`);

/** Tous les contrôles de santé à partir de l'état observé. */
export function evaluate(i: HealthInput): Check[] {
  const now = i.now ?? Date.now();
  const out: Check[] = [];
  out.push(i.db.ok
    ? (() => {
      // Une seule mesure lente (pic ponctuel pendant une tâche lourde) n'est pas une alerte : il faut que la lenteur dure d'un contrôle à l'autre (plus de 4 min).
      const slow = (i.db.latencyMs ?? 0) > 1500;
      const lasting = slow && (i.db.slowForMs === undefined || i.db.slowForMs >= 4 * 60_000);
      return { id: 'database', label: 'Base de données', level: (lasting ? 'warn' : 'ok') as Level, detail: `Répond en ${i.db.latencyMs} ms${slow && !lasting ? ' (pic ponctuel, pas d’alerte)' : ''}` };
    })()
    : { id: 'database', label: 'Base de données', level: 'error', detail: 'Injoignable' });
  out.push(i.secretWeakness
    ? { id: 'secret', label: 'Sécurité : secret des sessions', level: 'error', detail: `${i.secretWeakness}. Définis un JWT_SECRET long et aléatoire dans backend/.env (les sessions seront réinitialisées et les mots de passe de seedbox et le jeton Telegram sont à ressaisir).` }
    : { id: 'secret', label: 'Sécurité : secret des sessions', level: 'ok', detail: 'Secret personnalisé et assez long' });
  const weak = i.configWeaknesses ?? [];
  out.push(weak.length > 0
    ? { id: 'config', label: 'Sécurité : configuration', level: 'warn', detail: weak.join(' ; ') + '.' }
    : { id: 'config', label: 'Sécurité : configuration', level: 'ok', detail: "Mot de passe de la base personnalisé, accès à l'API limité à ton site" });
  const no2fa = i.staffWithout2fa ?? [];
  out.push(no2fa.length > 0
    ? { id: 'staff2fa', label: 'Sécurité : double authentification des administrateurs', level: 'warn', detail: `${no2fa.length} administrateur${no2fa.length > 1 ? 's' : ''} sans double authentification : ${no2fa.slice(0, 6).join(', ')}${no2fa.length > 6 ? '…' : ''}. Un mot de passe volé suffirait pour prendre le contrôle du site : active la 2FA dans Profil > Sécurité.` }
    : { id: 'staff2fa', label: 'Sécurité : double authentification des administrateurs', level: 'ok', detail: 'Tous les administrateurs ont activé la double authentification' });
  for (const j of i.jobs) {
    const st = i.jobMonitor.statusOf(j, now);
    out.push({ id: `job:${j.name}`, label: `Tâche : ${JOB_LABEL[j.name] ?? j.name}`, level: st.level, detail: st.detail });
  }
  const nhlBad = i.nhl.lastErrorAt !== null && (i.nhl.lastOkAt === null || i.nhl.lastErrorAt > i.nhl.lastOkAt) && now - i.nhl.lastErrorAt < 30 * 60_000;
  out.push(nhlBad
    ? { id: 'nhl', label: 'API de la LNH (pronostics)', level: 'warn', detail: `Ne répond pas depuis ${i.nhl.lastOkAt ? ago(now - i.nhl.lastOkAt) : 'le démarrage'} : ${i.nhl.lastError ?? 'erreur inconnue'}. Les matchs peuvent être réglés à la main dans Admin > Jeux.` }
    : { id: 'nhl', label: 'API de la LNH (pronostics)', level: 'ok', detail: i.nhl.lastOkAt ? `Dernière réponse il y a ${ago(now - i.nhl.lastOkAt)}` : 'Pas encore sollicitée' });
  out.push({ id: 'memory', label: 'Mémoire du serveur', level: i.rssMB > 1500 ? 'warn' : 'ok', detail: `${i.rssMB} Mo utilisés${i.rssMB > 1500 ? ' (élevé)' : ''}` });
  const where = (i.errorRoutes ?? []).map((r) => `${r.route} (${r.count})`).join(', ');
  out.push({ id: 'errors', label: 'Erreurs serveur (10 dernières minutes)', level: i.errors5xxLast10min >= 25 ? 'error' : i.errors5xxLast10min >= 10 ? 'warn' : 'ok', detail: `${i.errors5xxLast10min} erreur(s) 500${where ? ` : ${where}. Détail dans Admin > Erreurs` : ''}` });
  out.push({ id: 'smtp', label: 'Envoi de courriels', level: i.smtpConfigured ? 'ok' : 'warn', detail: i.smtpConfigured ? 'Serveur SMTP configuré' : 'SMTP_HOST n\'est pas défini : les courriels de confirmation d\'inscription ne partent pas' });
  return out;
}

export const overall = (checks: Check[]): Level => checks.reduce<Level>((l, c) => worse(l, c.level), 'ok');

export interface AlertState { at: number; level: Level }

/**
 * Décide des alertes : un problème nouveau est signalé une fois, rappelé après `repeatMs` s'il dure, et un message de rétablissement part quand il disparaît.
 * Les avertissements ne sont signalés qu'au-delà de `warnAfterRuns` contrôles consécutifs (pour ne pas alerter sur un raté d'une seconde).
 */
export function planAlerts(checks: Check[], alerted: Map<string, AlertState>, now: number, repeatMs = 12 * 3_600_000): { raise: Check[]; resolve: { id: string; label: string }[]; next: Map<string, AlertState> } {
  const next = new Map(alerted);
  const raise: Check[] = [];
  const resolve: { id: string; label: string }[] = [];
  const byId = new Map(checks.map((c) => [c.id, c]));
  for (const c of checks) {
    if (c.level === 'ok') continue;
    const prev = next.get(c.id);
    if (!prev || now - prev.at >= repeatMs || (prev.level === 'warn' && c.level === 'error')) { raise.push(c); next.set(c.id, { at: now, level: c.level }); }
  }
  for (const id of [...next.keys()]) {
    const c = byId.get(id);
    if (!c || c.level === 'ok') { resolve.push({ id, label: c?.label ?? id }); next.delete(id); }
  }
  return { raise, resolve, next };
}

/**
 * Incidents restés ouverts « par oubli » : le serveur retient en mémoire ce qu'il a signalé ; après un redémarrage (un déploiement en provoque un, et c'est
 * souvent pendant une rafale d'erreurs), il ne sait plus qu'un incident était ouvert et ne le refermerait jamais. Renvoie les contrôles dont un incident est
 * ouvert en base alors que le contrôle est revenu au vert (ou n'existe plus) et que la mémoire ne le suit pas — ceux qu'elle suit sont fermés par planAlerts.
 */
export function orphanIncidents(openCheckIds: string[], checks: Check[], tracked: Set<string>): string[] {
  const byId = new Map(checks.map((c) => [c.id, c]));
  return [...new Set(openCheckIds)].filter((id) => !tracked.has(id) && (byId.get(id)?.level ?? 'ok') === 'ok');
}

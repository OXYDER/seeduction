import Nick from '../components/Nick';
import Pager from '../components/Pager';
import { useEffect, useState } from 'react';
import { LANGUAGE_LABELS } from '../lib/languageTag';
import { RESOLUTIONS, SOURCES } from '../lib/searchParser';
import { useSearchParams } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { api } from '../api/client';
import { useAuthStore } from '../store/auth';
import { NewsAdmin, FreeleechAdmin } from '../components/AdminNewsFreeleech';
import { WikiAdmin } from '../components/AdminWiki';
import { ChannelsAdmin } from '../components/AdminChannels';
import { InvitesAdmin } from '../components/AdminInvites';
import OpenRegistrationAdmin from '../components/OpenRegistrationAdmin';
import AdminFounders from '../components/AdminFounders';
import { ConfigAdmin } from '../components/AdminConfig';
import MaintenanceAdmin from '../components/MaintenanceAdmin';
import AdminDonations from '../components/AdminDonations';
import AdminDonationsAuto from '../components/AdminDonationsAuto';
import AdminMailboxes from '../components/AdminMailboxes';
import { SupportAdmin } from '../components/AdminSupport';
import { LockdownAdmin } from '../components/AdminLockdown';
import { AdminStaff2fa } from '../components/AdminStaff2fa';
import { AdminReferral } from '../components/AdminReferral';
import { AdminUploaders } from '../components/AdminUploaders';
import AdminTournament from '../components/AdminTournament';
import { ImportAdmin } from '../components/AdminImport';
import PotAdmin from '../components/AdminPot';
import AdminJeux from '../components/AdminJeux';
import AdminLive from '../components/AdminLive';
import AdminPlayers, { PlayerUsage } from '../components/AdminPlayers';
import AdminSlots from '../components/AdminSlots';
import AdminHiLo from '../components/AdminHiLo';
import AdminWheel from '../components/AdminWheel';
import AdminQuiz from '../components/AdminQuiz';
import AdminPicks from '../components/AdminPicks';
import AdminBlackjack from '../components/AdminBlackjack';
import AdminDice from '../components/AdminDice';
import AdminCards from '../components/AdminCards';
import AdminChallenges from '../components/AdminChallenges';
import SecurityWatch from '../components/SecurityWatch';
import AdminDuels from '../components/AdminDuels';
import HealthPanel from '../components/HealthPanel';
import AdminErrors from '../components/AdminErrors';
import AdminOverviewStats from '../components/AdminOverviewStats';
import SiteHistoryPanel from '../components/SiteHistoryPanel';
import AdminEconomy from '../components/AdminEconomy';
import AdminCashback from '../components/AdminCashback';
import AdminUploadCredit from '../components/AdminUploadCredit';
import { TelegramAdmin } from '../components/AdminTelegram';
import AdminAntiCheat from '../components/AdminAntiCheat';
import AdminBackup from '../components/AdminBackup';
import AdminForum from '../components/AdminForum';
import AdminEventThemes from '../components/AdminEventThemes';
import Loading from '../components/Loading';
import AdminWatchHistory from '../components/AdminWatchHistory';
import AdminInactivity from '../components/AdminInactivity';
import AdminUsage from '../components/AdminUsage';
import AdminRadio from '../components/AdminRadio';
import AdminPodcasts from '../components/AdminPodcasts';

const BASE_TABS = ['Vue d\'ensemble', 'Nouvelles', 'Freeleech', 'Catégories torrents', 'Torrents', 'Forum', 'Templates', 'Wiki', 'Support', 'Telegram', 'Anti-triche'] as const;
type Tab = typeof BASE_TABS[number] | 'Paramètres' | 'Invitations' | 'Canaux' | 'Monitoring' | 'Erreurs' | 'Journal' | 'Sécurité' | 'Import' | 'Pot commun' | 'Dons' | 'Sauvegardes' | 'Événements' | 'Jeux' | 'Courriel' | 'Canadiens en direct' | 'Application' | 'Fondateurs' | 'Visionnement' | 'Inactivité' | 'Tendances' | 'Radio' | 'Balados';

export default function Admin() {
  const role = useAuthStore((s) => s.user?.role);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (([...BASE_TABS, 'Import', 'Pot commun', 'Dons', 'Sauvegardes', 'Événements', 'Jeux', 'Courriel', 'Canadiens en direct', 'Application', 'Fondateurs', 'Visionnement', 'Inactivité', 'Tendances', 'Radio', 'Balados'] as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'Vue d\'ensemble'));
  // Le monitoring expose des détails d'infrastructure : réservé ADMIN/OWNER (les modérateurs voient le reste).
  const TABS: Tab[] = role === 'ADMIN' || role === 'OWNER' ? [...BASE_TABS, 'Paramètres', 'Invitations', 'Canaux', 'Journal', 'Monitoring', 'Erreurs', 'Tendances', 'Import', 'Pot commun', 'Dons', 'Sauvegardes', 'Événements', 'Jeux', 'Courriel', 'Canadiens en direct', 'Radio', 'Balados', 'Application', 'Visionnement', 'Fondateurs', 'Inactivité', 'Sécurité'] : [...BASE_TABS];

  return (
    <div className="grid">
      <h1>Administration</h1>
      <div className="row tabs admin-tabs" style={{ flexWrap: 'wrap' }}>
        {TABS.map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      {tab === 'Vue d\'ensemble' && <Overview />}
      {tab === 'Nouvelles' && <NewsAdmin />}
      {tab === 'Freeleech' && <FreeleechAdmin />}
      {tab === 'Catégories torrents' && <TorrentCategoriesAdmin />}
      {tab === 'Torrents' && <><TorrentsAdmin /><AdminUploaders /></>}
      {tab === 'Forum' && <ForumAdmin />}
      {tab === 'Templates' && <TemplatesAdmin />}
      {tab === 'Wiki' && <WikiAdmin />}
      {tab === 'Support' && <SupportAdmin />}
      {tab === 'Paramètres' && <><MaintenanceAdmin /><ConfigAdmin /><AdminUploadCredit /></>}
      {tab === 'Invitations' && <><OpenRegistrationAdmin /><AdminReferral /><InvitesAdmin /></>}
      {tab === 'Fondateurs' && <AdminFounders />}
      {tab === 'Canaux' && <ChannelsAdmin />}
      {tab === 'Journal' && <AuditAdmin />}
      {tab === 'Monitoring' && <MonitoringAdmin />}
      {tab === 'Erreurs' && <AdminErrors />}
      {tab === 'Tendances' && <AdminUsage />}
      {tab === 'Import' && <ImportAdmin />}
      {tab === 'Pot commun' && <PotAdmin />}
      {tab === 'Jeux' && <><AdminEconomy /><AdminJeux /><AdminSlots /><AdminHiLo /><AdminBlackjack /><AdminDice /><AdminCards /><AdminChallenges /><AdminDuels /><AdminTournament /><AdminWheel /><AdminQuiz /><AdminPicks /><AdminCashback /></>}
      {tab === 'Dons' && <><AdminDonationsAuto /><AdminDonations /></>}
      {tab === 'Courriel' && <AdminMailboxes />}
      {tab === 'Canadiens en direct' && <AdminLive />}
      {tab === 'Radio' && <AdminRadio />}
      {tab === 'Balados' && <AdminPodcasts />}
      {tab === 'Application' && <div className="grid" style={{ gap: 16 }}><AdminPlayers /><PlayerUsage /></div>}
      {tab === 'Visionnement' && <AdminWatchHistory />}
      {tab === 'Inactivité' && <AdminInactivity />}
      {tab === 'Telegram' && <TelegramAdmin />}
      {tab === 'Anti-triche' && <AdminAntiCheat />}
      {tab === 'Sauvegardes' && <AdminBackup />}
      {tab === 'Événements' && <AdminEventThemes />}
      {tab === 'Sécurité' && <><AdminStaff2fa /><LockdownAdmin /></>}
    </div>
  );
}

const AUDIT_LABELS: Record<string, string> = {
  CHANNEL_PURGE: '🧹 Canal vidé', TORRENT_EDIT: '✏️ Torrent modifié', TORRENT_DELETE: '🗑️ Torrent supprimé', TORRENT_APPROVE: '✅ Torrent approuvé', TORRENT_REJECT: '⛔ Torrent rejeté',
  USER_EDIT: '👤 Membre modifié', USER_WARN: '⚠️ Avertissement', USER_BAN: '🚫 Bannissement', USER_UNBAN: '✅ Débannissement',
  USER_DELETE: '🗑️ Membre supprimé', TORRENT_EDIT_OWNER: '✏️ Torrent modifié par son envoyeur', TORRENT_DELETE_OWNER: '🗑️ Torrent supprimé par son envoyeur',
  FORUM_TOPIC_DELETE: '🗑️ Sujet supprimé', FORUM_TOPIC_LOCK: '🔒 Sujet verrouillé', FORUM_TOPIC_UNLOCK: '🔓 Sujet déverrouillé',
  FORUM_TOPIC_STICKY: '📌 Sujet épinglé', FORUM_TOPIC_UNSTICKY: 'Sujet désépinglé', FORUM_TOPIC_MOVE: '➜ Sujet déplacé',
  FREELEECH_EVENT_CREATE: '🗓️ Événement freeleech programmé', FREELEECH_EVENT_EDIT: '🗓️ Événement freeleech modifié', FREELEECH_EVENT_DELETE: '🗓️ Événement freeleech supprimé',
  FORUM_STRUCTURE_CREATE: '🗂️ Forum créé', FORUM_STRUCTURE_DELETE: '🗂️ Forum supprimé', FREELEECH_GLOBAL: '🎉 Freeleech global', POT_CONFIG: '🍯 Pot commun : réglages', POT_TRIGGER: '🍯 Pot commun : récompense lancée', POT_TOPUP: '🍯 Pot commun : mise de la maison', MOJ_CONFIG: '🎲 Mise-O-jeu : réglages', TORRENT_HOLD: '⏸ Correction demandée sur un torrent', TORRENT_SEED_WAIT: '📡 Seed demandé (approbation automatique)', SLOTS_CONFIG: '🎰 Machines à sous : réglages', HILO_CONFIG: '🃏 Plus haut ou plus bas : réglages', WHEEL_CONFIG: '🎡 Roue de la fortune : réglages', BLACKJACK_CONFIG: '♠️ Blackjack : réglages', DICE_CONFIG: '🎲 Dés : réglages', CARDS_CONFIG: '🎴 Cartes à collectionner : réglages', CHALLENGES_CONFIG: '🎯 Défis : réglages', ECONOMY_CONFIG: '💰 Économie des points : seuil d\'alerte', QUIZ_CONFIG: '🧠 Quiz quotidien : réglages', PICKS_CONFIG: '🎯 Pronostics LNH : réglages', PICKS_SETTLE: '🎯 Pronostics LNH : match réglé', PICKS_VOID: '🎯 Pronostics LNH : match annulé', QUIZ_QUESTION: '🧠 Quiz quotidien : question', GAMES_CASHBACK_CONFIG: '💝 Remise de fidélité : réglages', SPORTS_GOAL_SOUND: '🔊 Son de but modifié', UPLOAD_CREDIT_CONFIG: '🎁 Crédit d\'envoi : réglages', MOJ_REFUND: '🎲 Mise-O-jeu : match remboursé', MOJ_SETTLE: '🎲 Mise-O-jeu : match réglé à la main', SPORTS_CONFIG: '🏒 Score des Canadiens : réglages',
  LOGIN: '🔑 Connexion', LOGIN_FAILED: '❌ Connexion échouée', PASSWORD_CHANGE: '🔐 Mot de passe changé', PASSWORD_RESET: '🔐 Mot de passe réinitialisé',
  TWO_FACTOR_ENABLED: '🛡️ 2FA activée', TWO_FACTOR_DISABLED: '🛡️ 2FA désactivée', RESET_LINK_ISSUED: '🔗 Lien de réinitialisation émis',
};

const META_LABELS: Record<string, string> = {
  targetId: 'Identifiant du compte', target: 'Pseudo', email: 'Courriel', role: 'Rôle', status: 'Statut', memberClass: 'Classe', createdAt: 'Inscrit le', lastSeenAt: 'Dernière visite',
  uploaded: 'Envoyé', downloaded: 'Reçu', ratio: 'Ratio', bonusPoints: 'Points bonus', profiles: 'Profils famille', team: 'Team', counts: 'Activité', torrents: 'Torrents du compte',
  reassigned: 'Contenu conservé', erased: 'Données effacées', reason: 'Motif', torrentId: 'Torrent', name: 'Nom', fields: 'Champs', username: 'Pseudo',
};
const COUNT_LABELS: Record<string, string> = { torrents: 'torrents envoyés', torrentsApproved: 'torrents approuvés', torrentComments: 'commentaires de torrents', forumPosts: 'messages du forum', warnings: 'avertissements', bans: 'bannissements' };
const TABLE_LABELS: Record<string, string> = {
  'Torrent.uploaderId': 'torrents', 'TorrentComment.authorId': 'commentaires de torrents', 'TorrentRequest.requestedById': 'demandes', 'ForumTopic.authorId': 'sujets du forum', 'ForumPost.authorId': 'messages du forum',
  'Announcement.authorId': 'nouvelles', 'AnnouncementComment.authorId': 'commentaires de nouvelles', 'ChatMessage.userId': 'messages du chat public', 'Message.senderId': 'messages de la messagerie', 'PrivateMessage.senderId': 'messages privés envoyés',
  'Report.reporterId': 'signalements', 'InviteCode.createdById': 'codes d\'invitation', 'Peer.userId': 'pairs', 'Snatch.userId': 'téléchargements terminés', 'Warning.userId': 'avertissements', 'Ban.userId': 'bannissements',
  'PrivateMessage.recipientId': 'messages privés reçus', 'RatioSnapshot.userId': 'points de ratio', 'MemberActivity.userId': 'activité',
};
const fmtBytes = (n: number) => (n >= 1024 ** 4 ? `${(n / 1024 ** 4).toFixed(2)} To` : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} Go` : `${(n / 1024 ** 2).toFixed(1)} Mo`);

/** Toutes les informations d'une entrée du journal, lisibles (pour une suppression de membre : profil, activité, torrents, données conservées et effacées). */
function MetaDetails({ meta }: { meta: any }) {
  if (!meta || typeof meta !== 'object') return null;
  const rows: [string, React.ReactNode][] = [];
  for (const [k, v] of Object.entries(meta)) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0)) continue;
    const label = META_LABELS[k] ?? k;
    let shown: React.ReactNode;
    if (k === 'uploaded' || k === 'downloaded') shown = fmtBytes(Number(v));
    else if ((k === 'createdAt' || k === 'lastSeenAt') && typeof v === 'string') shown = new Date(v).toLocaleString('fr-FR');
    else if (k === 'counts') shown = <ul style={{ margin: 0, paddingLeft: 16 }}>{Object.entries(v as Record<string, any>).map(([c, n]) => <li key={c}>{n} {COUNT_LABELS[c] ?? c}</li>)}</ul>;
    else if (k === 'reassigned' || k === 'erased') shown = <ul style={{ margin: 0, paddingLeft: 16 }}>{Object.entries(v as Record<string, number>).map(([t, n]) => <li key={t}>{n} {TABLE_LABELS[t] ?? t}</li>)}</ul>;
    else if (k === 'torrents' && Array.isArray(v)) shown = <ul style={{ margin: 0, paddingLeft: 16, maxHeight: 220, overflowY: 'auto' }}>{(v as any[]).map((t) => <li key={t.id}><a href={`/torrents/${t.id}`}>{t.name}</a> <span className="muted">({t.status})</span></li>)}</ul>;
    else if (Array.isArray(v)) shown = v.join(', ');
    else if (typeof v === 'object') shown = <code>{JSON.stringify(v)}</code>;
    else shown = String(v);
    rows.push([label, shown]);
  }
  if (rows.length === 0) return null;
  return (
    <details style={{ marginTop: 4 }}>
      <summary style={{ cursor: 'pointer' }}>Voir tout</summary>
      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '3px 14px', margin: '6px 0 0', fontSize: 12 }}>
        {rows.map(([l, v]) => <div key={l} style={{ display: 'contents' }}><dt className="muted">{l}</dt><dd style={{ margin: 0 }}>{v}</dd></div>)}
      </dl>
    </details>
  );
}

/** Journal d'audit : qui a fait quoi, quand (administrateurs). */
function AuditAdmin() {
  const [data, setData] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api.get('/admin/audit', { params: { page, action: filter || undefined } })
      .then((r) => setData(r.data))
      .catch((err) => setError(err.response?.data?.message ?? 'Impossible de charger le journal'));
  }, [page, filter]);

  if (error) return <p className="muted">{error}</p>;
  if (!data) return <Loading />;

  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const summary = (meta: any) => {
    if (!meta) return '';
    const parts: string[] = [];
    if (meta.name) parts.push(`« ${meta.name} »`);
    if (meta.title) parts.push(`« ${meta.title} »`);
    if (meta.target) parts.push(meta.target);
    if (meta.reason) parts.push(`motif : ${meta.reason}`);
    if (meta.changes) parts.push(Object.entries(meta.changes).map(([k, v]: any) => `${k}: ${v.from} → ${v.to}`).join(', '));
    if (meta.hours !== undefined) parts.push(meta.hours ? `${meta.hours} h` : 'arrêt');
    if (meta.username) parts.push(meta.username);
    return parts.join(' · ');
  };

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <h3>Journal d'audit ({data.total})</h3>
        <select value={filter} onChange={(e) => { setPage(1); setFilter(e.target.value); }}>
          <option value="">Toutes les actions</option>
          <option value="~TORRENT">Torrents</option>
          <option value="~USER">Membres</option>
          <option value="~FORUM">Forum</option>
          <option value="LOGIN">Connexions</option>
          <option value="LOGIN_FAILED">Connexions échouées</option>
          <option value="~PASSWORD">Mots de passe</option>
          <option value="~TWO_FACTOR">2FA</option>
        </select>
      </div>
      <div style={{ margin: '8px 0' }}><Pager page={page} total={data.total} pageSize={data.pageSize} unit="entrée" onPage={setPage} /></div>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Date</th><th>Qui</th><th>Action</th><th>Détails</th><th>IP</th></tr></thead>
          <tbody>
            {data.items.map((l: any) => (
              <tr key={l.id}>
                <td className="muted" style={{ whiteSpace: 'nowrap' }}>{new Date(l.createdAt).toLocaleString('fr-FR')}</td>
                <td>{l.user ? <a href={`/users/${l.user.id}`}><Nick id={l.user.id} name={l.user.username} /></a> : <span className="muted">{l.meta?.username ?? '—'}</span>}</td>
                <td>{AUDIT_LABELS[l.action] ?? l.action}</td>
                <td className="muted" style={{ fontSize: 12 }}>{summary(l.meta)}<MetaDetails meta={l.meta} /></td>
                <td className="muted">{l.ip ?? ''}</td>
              </tr>
            ))}
            {data.items.length === 0 && <tr><td colSpan={5} className="muted">Aucune entrée.</td></tr>}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}><Pager page={page} total={data.total} pageSize={data.pageSize} unit="entrée" onPage={setPage} scrollTop /></div>
    </div>
  );
}

function formatUptime(seconds: number) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return [d > 0 ? `${d} j` : null, h > 0 || d > 0 ? `${h} h` : null, `${m} min`].filter(Boolean).join(' ');
}

function StatTile({ label, value, tone }: { label: string; value: string | number; tone?: 'ok' | 'bad' }) {
  const color = tone === 'ok' ? 'var(--success)' : tone === 'bad' ? 'var(--danger)' : undefined;
  return (
    <div className="panel">
      <div className="muted">{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color }}>{value}</div>
    </div>
  );
}

function MonitoringAdmin() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    function load() {
      api.get('/admin/monitoring')
        .then((r) => { if (!cancelled) { setData(r.data); setError(''); } })
        .catch((e) => { if (!cancelled) setError(e.response?.data?.message ?? 'Impossible de récupérer les métriques'); });
    }
    load();
    const interval = setInterval(load, 10_000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  if (error) return <p className="muted">{error}</p>;
  if (!data) return <Loading />;

  const { process: proc, database, counts, series, slowest = [], eventLoop } = data;
  const lastHour = series.reduce(
    (acc: any, p: any) => ({ requests: acc.requests + p.requests, errors: acc.errors + p.errors, announces: acc.announces + p.announces }),
    { requests: 0, errors: 0, announces: 0 },
  );

  return (
    <div className="grid">
      <HealthPanel />
      <SiteHistoryPanel />
      <SecurityWatch />
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <StatTile label="Base de données" value={database.ok ? `OK (${database.latencyMs} ms)` : 'INJOIGNABLE'} tone={database.ok ? 'ok' : 'bad'} />
        <StatTile label="Uptime backend" value={formatUptime(proc.uptimeSeconds)} />
        <StatTile label="Mémoire (RSS)" value={`${proc.rssMB} Mo`} />
        <StatTile label="Heap utilisé" value={`${proc.heapUsedMB} / ${proc.heapTotalMB} Mo`} />
        <StatTile label="Node" value={proc.nodeVersion} />
        {eventLoop && <StatTile label="Blocage du serveur (30 min)" value={`${eventLoop.last30MinMs} ms`} tone={eventLoop.last30MinMs > 1000 ? 'bad' : undefined} />}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <StatTile label="Membres" value={counts.users} />
        <StatTile label="Torrents approuvés" value={counts.approvedTorrents} />
        <StatTile label="En attente de modération" value={counts.pendingTorrents} />
        <StatTile label="Seeders / Leechers" value={`${counts.seeders} / ${counts.leechers}`} />
        <StatTile label="Reports ouverts" value={counts.openReports} tone={counts.openReports > 0 ? 'bad' : undefined} />
        <StatTile label="Messages chat (24 h)" value={counts.chatMessages24h} />
      </div>

      <div className="panel">
        <h3>🐌 Routes les plus lentes</h3>
        <p className="muted" style={{ fontSize: 12 }}>
          Durée des requêtes depuis le démarrage du backend (95e centile = 19 requêtes sur 20 vont plus vite que ça). « Blocage du serveur » mesure le plus long moment où le serveur n'a pas pu répondre du tout : au-dessus d'une seconde, tout le site a figé à ce moment-là.
        </p>
        {slowest.length === 0 ? <p className="muted">Pas encore assez de mesures.</p> : (
          <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
            <thead><tr style={{ textAlign: 'left' }}><th>Route</th><th>Appels</th><th>Moyenne</th><th>95e centile</th><th>Maximum</th><th>&gt; 1 s</th></tr></thead>
            <tbody>{slowest.map((r: any) => <tr key={r.route} style={{ borderTop: '1px solid var(--border)' }}><td style={{ wordBreak: 'break-all' }}>{r.route}</td><td>{r.count}</td><td>{r.avgMs} ms</td><td style={{ color: r.p95Ms > 1000 ? 'var(--danger)' : undefined }}>{r.p95Ms} ms</td><td>{r.maxMs} ms</td><td>{r.slow}</td></tr>)}</tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h3>Trafic — dernière heure</h3>
        <p className="muted" style={{ fontSize: 12 }}>
          {lastHour.requests} requêtes · {lastHour.announces} announces BitTorrent ·{' '}
          <span style={{ color: lastHour.errors > 0 ? 'var(--danger)' : undefined }}>{lastHour.errors} erreurs 5xx</span>
          {' '}— compteurs en mémoire, remis à zéro à chaque redémarrage du backend. Rafraîchi toutes les 10 s.
        </p>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={series}>
            <XAxis dataKey="time" stroke="#8fa896" fontSize={11} interval={9} />
            <YAxis stroke="#8fa896" fontSize={11} allowDecimals={false} />
            <Tooltip contentStyle={{ background: '#0c1912', border: '1px solid #1f3d2a' }} />
            <Legend />
            <Bar dataKey="requests" name="Requêtes" fill="#e0b84a" />
            <Bar dataKey="announces" name="Announces" fill="#4caf50" />
            <Bar dataKey="errors" name="Erreurs 5xx" fill="#e05a5a" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function Card({ label, value }: { label: string; value: number }) {
  return <div className="panel"><div className="muted">{label}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{value}</div></div>;
}

function Overview() {
  const [stats, setStats] = useState<any>(null);
  const [pending, setPending] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);

  function refresh() {
    api.get('/admin/stats').then((r) => setStats(r.data));
    api.get('/admin/torrents/pending').then((r) => setPending(r.data));
    api.get('/admin/reports').then((r) => setReports(r.data));
  }
  useEffect(() => { refresh(); }, []);

  async function approve(id: string) { await api.post(`/admin/torrents/${id}/approve`); refresh(); }
  async function reject(id: string) { await api.post(`/admin/torrents/${id}/reject`); refresh(); }
  async function resolveReport(id: string, status: 'RESOLVED' | 'DISMISSED') {
    await api.post(`/admin/reports/${id}/resolve`, { status }); refresh();
  }

  return (
    <div className="grid">
      <AdminOverviewStats />

      <div className="panel">
        <h3>Torrents en attente ({pending.length})</h3>
        <table>
          <tbody>
            {pending.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td>
                <td className="row" style={{ justifyContent: 'flex-end' }}>
                  <button onClick={() => approve(t.id)}>Approuver</button>
                  <button className="danger" onClick={() => reject(t.id)}>Rejeter</button>
                </td>
              </tr>
            ))}
            {pending.length === 0 && <tr><td className="muted">Aucun torrent en attente.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h3>Reports ouverts ({reports.length})</h3>
        <table>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <td>
                  <div>
                    <span className="badge double">{r.targetType}</span>{' '}
                    {r.link ? <a href={r.link} target="_blank" rel="noreferrer">{r.label}</a> : r.label}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>« {r.reason} » — signalé par {r.reporter?.username ?? '?'}</div>
                </td>
                <td className="row" style={{ justifyContent: 'flex-end' }}>
                  <button onClick={() => resolveReport(r.id, 'RESOLVED')}>Résoudre</button>
                  <button className="secondary" onClick={() => resolveReport(r.id, 'DISMISSED')}>Ignorer</button>
                </td>
              </tr>
            ))}
            {reports.length === 0 && <tr><td className="muted">Aucun report ouvert.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Doit correspondre à l'enum Prisma TemplateKind — c'est ce que choisit le
// générateur de description (et sa recherche automatique) selon la catégorie.
const CONTENT_KINDS = [
  { value: '', label: '— Aucun (pas de recherche automatique) —' },
  { value: 'FILM', label: 'Film' },
  { value: 'SERIE', label: 'Série' },
  { value: 'MUSIQUE', label: 'Musique' },
  { value: 'JEU', label: 'Jeu' },
  { value: 'LOGICIEL', label: 'Logiciel' },
  { value: 'LIVRE', label: 'Livre' },
  { value: 'XXX', label: 'XXX' },
  { value: 'DOCUMENT', label: 'Document' },
  { value: 'ARCHIVE', label: 'Archive' },
  { value: 'PERSONNALISE', label: 'Personnalisé' },
];
const CONTENT_KIND_LABEL = Object.fromEntries(CONTENT_KINDS.map((k) => [k.value, k.label]));

function TorrentCategoriesAdmin() {
  return (
    <CategoryManager
      endpoint="/categories"
      title="Catégories & sous-catégories de torrents"
      renderCount={(c) => ` (${c._count?.torrents ?? 0} torrents)`}
      showContentKind
    />
  );
}

/**
 * CRUD complet (créer, éditer nom + parent, supprimer) pour une hiérarchie
 * à deux niveaux de catégories — partagé entre torrents et forum, qui ont
 * exactement la même forme (findMany top-level + `children` imbriqués).
 * `showContentKind` n'a de sens que pour les catégories de torrents : c'est
 * ce que le générateur de description utilise pour savoir quoi rechercher,
 * sans que l'uploader ait à le choisir lui-même.
 */
function CategoryManager({ endpoint, title, renderCount, showContentKind }: { endpoint: string; title: string; renderCount?: (item: any) => string; showContentKind?: boolean }) {
  const [categories, setCategories] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [contentKind, setContentKind] = useState('');
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editParentId, setEditParentId] = useState('');
  const [editContentKind, setEditContentKind] = useState('');
  const [editError, setEditError] = useState('');
  const [editImage, setEditImage] = useState('');
  const [adult, setAdult] = useState(false);
  const [installMsg, setInstallMsg] = useState('');
  const [editAdult, setEditAdult] = useState(false);

  async function uploadImage(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      const { data } = await api.post('/covers/upload', form);
      setEditImage(data.url);
    } catch (err: any) {
      setEditError(err.response?.data?.message ?? "Échec du téléversement de l'image");
    }
  }

  function refresh() { api.get(endpoint, { params: showContentKind ? { includeAdult: 1 } : undefined }).then((r) => setCategories(r.data)); }
  useEffect(() => { refresh(); }, [endpoint]);

  async function create() {
    if (!name.trim()) return;
    await api.post(endpoint, { name, parentId: parentId || undefined, contentKind: contentKind || undefined, ...(showContentKind ? { adult } : {}) });
    setName(''); setParentId(''); setContentKind(''); setAdult(false);
    refresh();
  }

  function startEdit(item: any) {
    setEditingId(item.id);
    setEditName(item.name);
    setEditParentId(item.parentId ?? '');
    setEditContentKind(item.contentKind ?? '');
    setEditImage(item.imageUrl ?? '');
    setEditAdult(!!item.adult);
    setEditError('');
  }

  async function saveEdit(id: string) {
    setEditError('');
    try {
      await api.patch(`${endpoint}/${id}`, { name: editName, parentId: editParentId || null, contentKind: editContentKind || null, ...(showContentKind ? { imageUrl: editImage || null, adult: editAdult } : {}) });
      setEditingId(null);
      refresh();
    } catch (err: any) {
      setEditError(err.response?.data?.message ?? 'Erreur de mise à jour');
    }
  }

  async function remove(id: string) {
    setError('');
    try {
      await api.delete(`${endpoint}/${id}`);
      refresh();
    } catch (err: any) {
      setError(err.response?.data?.message ?? 'Erreur de suppression');
    }
  }

  function renderRow(item: any, isSub: boolean) {
    const isEditing = editingId === item.id;
    return (
      <div key={item.id} className="row" style={{ justifyContent: 'space-between', marginLeft: isSub ? 24 : 0, marginTop: isSub ? 6 : 0, flexWrap: 'wrap' }}>
        {isEditing ? (
          <>
            <input value={editName} onChange={(e) => setEditName(e.target.value)} style={{ width: 180 }} />
            <select value={editParentId} onChange={(e) => setEditParentId(e.target.value)}>
              <option value="">— Catégorie principale —</option>
              {categories.filter((c) => c.id !== item.id).map((c) => (
                <option key={c.id} value={c.id}>Sous-catégorie de : {c.name}</option>
              ))}
            </select>
            {showContentKind && (
              <select value={editContentKind} onChange={(e) => setEditContentKind(e.target.value)}>
                {CONTENT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            )}
            {showContentKind && (
              <label className="row muted" style={{ gap: 6 }} title="Masquée pour les membres qui n'ont pas activé le contenu adulte dans leur compte">
                <input type="checkbox" style={{ width: 'auto' }} checked={editAdult} onChange={(e) => setEditAdult(e.target.checked)} /> 🔞 Contenu adulte
              </label>
            )}
            {showContentKind && (
              <div className="row" style={{ gap: 8 }}>
                {editImage && <img loading="lazy" decoding="async" src={editImage} alt="" style={{ height: 28, maxWidth: 90, objectFit: 'contain' }} />}
                <label className="secondary" style={{ cursor: 'pointer', padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 4, fontSize: 13 }}>
                  🖼️ {editImage ? "Changer l'image" : 'Ajouter une image'}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => uploadImage(e.target.files?.[0])} />
                </label>
                {editImage && <button type="button" className="secondary" onClick={() => setEditImage('')}>Retirer</button>}
              </div>
            )}
            <div className="row">
              <button onClick={() => saveEdit(item.id)}>Enregistrer</button>
              <button className="secondary" onClick={() => setEditingId(null)}>Annuler</button>
            </div>
          </>
        ) : (
          <>
            <span>
              {isSub ? '↳ ' : ''}{showContentKind && item.imageUrl && <img loading="lazy" decoding="async" src={item.imageUrl} alt="" style={{ height: 20, maxWidth: 60, objectFit: 'contain', verticalAlign: 'middle', marginRight: 6 }} />}<strong>{item.name}</strong>{showContentKind && item.adult && <span className="badge" style={{ marginLeft: 6, background: 'rgba(224,90,90,0.2)', color: 'var(--danger)' }}>🔞 Adulte</span>}{renderCount && <span className="muted">{renderCount(item)}</span>}
              {showContentKind && (
                <span className="muted">
                  {' '}— {item.contentKind ? CONTENT_KIND_LABEL[item.contentKind] ?? item.contentKind : (isSub ? 'hérite de la catégorie principale' : 'aucun type de contenu')}
                </span>
              )}
            </span>
            <div className="row">
              <button className="secondary" onClick={() => startEdit(item)}>Éditer</button>
              <button className="danger" onClick={() => remove(item.id)}>Supprimer</button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="panel">
      <h3>{title}</h3>
      {showContentKind && (
        <div className="panel" style={{ marginBottom: 16, background: 'rgba(255,255,255,0.03)' }}>
          <strong>📥 Catégories recommandées (FR / QC)</strong>
          <p className="muted" style={{ margin: '4px 0 8px' }}>
            Ajoute d'un coup l'arborescence calquée sur c411 : Films & Vidéos, Ebook, Audio, Applications, Jeux Vidéo, Émulation, GPS, Nulled, Imprimante 3D et XXX (masqué par défaut).
            Seules les catégories absentes sont créées : rien n'est renommé ni supprimé.
          </p>
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm('Ajouter les catégories recommandées manquantes ?')) return;
              setError('');
              try {
                const { data } = await api.post(`${endpoint}/install-recommended`);
                setInstallMsg(`✓ ${data.created} catégorie(s) créée(s), ${data.skipped} déjà présente(s), ${data.movedTorrents ?? 0} torrent(s) reclassé(s)`);
                refresh();
              } catch (err: any) {
                setError(err.response?.data?.message ?? "Installation impossible");
              }
            }}
          >
            Ajouter les catégories recommandées
          </button>
          {' '}
          <button
            type="button"
            className="secondary"
            title="Supprime toutes les catégories qui ne font pas partie de la liste recommandée (c411)"
            onClick={async () => {
              if (!window.confirm("Supprimer toutes les anciennes catégories et ne garder que l'arborescence recommandée ? Les torrents des anciennes catégories sont déplacés vers la sous-catégorie équivalente (Films → Film, Séries TV → Série TV, etc.). Cette action est définitive.")) return;
              setError('');
              try {
                const { data } = await api.post(`${endpoint}/reset-to-recommended`);
                setInstallMsg(`✓ ${data.created} créée(s), ${data.removed} ancienne(s) supprimée(s), ${data.moved} torrent(s) déplacé(s)${data.kept?.length ? ` — conservées car des torrents y restent : ${data.kept.join(', ')}` : ''}`);
                refresh();
              } catch (err: any) {
                setError(err.response?.data?.message ?? 'Opération impossible');
              }
            }}
          >
            🧹 Nettoyer : ne garder que les catégories recommandées
          </button>
          {installMsg && <span style={{ color: 'var(--success)', marginLeft: 12 }}>{installMsg}</span>}
        </div>
      )}
      <div className="row" style={{ marginBottom: 16 }}>
        <input placeholder="Nom de la catégorie" value={name} onChange={(e) => setName(e.target.value)} />
        <select value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">— Catégorie principale —</option>
          {categories.map((c) => <option key={c.id} value={c.id}>Sous-catégorie de : {c.name}</option>)}
        </select>
        {showContentKind && (
          <label className="row muted" style={{ gap: 6 }} title="Masquée par défaut : chaque membre doit activer le contenu adulte dans son compte">
            <input type="checkbox" style={{ width: 'auto' }} checked={adult} onChange={(e) => setAdult(e.target.checked)} /> 🔞 Contenu adulte
          </label>
        )}
        <button onClick={create}>Ajouter</button>
      </div>
      {error && <div className="muted" style={{ color: 'var(--danger)', marginBottom: 8 }}>{error}</div>}
      {editError && <div className="muted" style={{ color: 'var(--danger)', marginBottom: 8 }}>{editError}</div>}
      {categories.map((c) => (
        <div key={c.id} style={{ marginBottom: 12 }}>
          {renderRow(c, false)}
          {c.children?.map((sub: any) => renderRow(sub, true))}
        </div>
      ))}
    </div>
  );
}

function TorrentsAdmin() {
  const [torrents, setTorrents] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState({ language: '', resolution: '', source: '', categoryId: '' });
  const [bulkMsg, setBulkMsg] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function applyBulk() {
    const changes = Object.fromEntries(Object.entries(bulk).filter(([, v]) => v));
    if (Object.keys(changes).length === 0) { setBulkMsg('Choisis au moins une valeur à appliquer.'); return; }
    if (!confirm('Appliquer ces corrections à ' + sel.size + ' torrent(s) ?')) return;
    setBulkBusy(true); setBulkMsg('');
    try {
      const r = (await api.post('/admin/torrents/bulk-edit', { ids: [...sel], changes })).data;
      setBulkMsg(r.updated + ' torrent(s) corrigé(s)' + (r.failed.length ? ', ' + r.failed.length + ' en échec (' + r.failed[0].error + ')' : '') + '.');
      setSel(new Set()); setBulk({ language: '', resolution: '', source: '', categoryId: '' });
      refresh();
    } catch (e: any) { setBulkMsg(e.response?.data?.message ?? 'Échec'); } finally { setBulkBusy(false); }
  }

  function refresh() {
    api.get('/admin/torrents', { params: { search } }).then((r) => setTorrents(r.data));
    api.get('/categories', { params: { includeAdult: 1 } }).then((r) => {
      const flat = r.data.flatMap((c: any) => (c.children?.length
        ? c.children.map((sub: any) => ({ id: sub.id, name: `${c.name} › ${sub.name}` }))
        : [{ id: c.id, name: c.name }]));
      setCategories(flat);
    });
  }
  useEffect(() => { refresh(); }, [search]);

  async function update(id: string, data: any) {
    await api.patch(`/admin/torrents/${id}`, data);
    refresh();
  }
  async function remove(id: string) {
    if (!confirm('Supprimer définitivement ce torrent ?')) return;
    await api.delete(`/admin/torrents/${id}`);
    refresh();
  }

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3>Tous les torrents ({torrents.length})</h3>
        <input placeholder="Rechercher..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 240 }} />
      </div>
      {sel.size > 0 && (
        <div className="panel" style={{ display: 'grid', gap: 8, margin: '8px 0', background: 'rgba(125,211,252,0.07)' }}>
          <strong>✏️ Édition groupée : {sel.size} torrent(s) sélectionné(s)</strong>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 13 }}>Langue
              <select value={bulk.language} onChange={(e) => setBulk({ ...bulk, language: e.target.value })}><option value="">(inchangée)</option>{Object.keys(LANGUAGE_LABELS).map((l) => <option key={l} value={l}>{l}</option>)}</select>
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 13 }}>Résolution
              <select value={bulk.resolution} onChange={(e) => setBulk({ ...bulk, resolution: e.target.value })}><option value="">(inchangée)</option>{RESOLUTIONS.map((l) => <option key={l} value={l}>{l}</option>)}</select>
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 13 }}>Source
              <select value={bulk.source} onChange={(e) => setBulk({ ...bulk, source: e.target.value })}><option value="">(inchangée)</option>{SOURCES.map((l) => <option key={l} value={l}>{l}</option>)}</select>
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 13 }}>Catégorie
              <select value={bulk.categoryId} onChange={(e) => setBulk({ ...bulk, categoryId: e.target.value })}><option value="">(inchangée)</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </label>
            <button type="button" disabled={bulkBusy} onClick={applyBulk}>Appliquer à la sélection</button>
            <button type="button" className="secondary" onClick={() => { setSel(new Set()); setBulkMsg(''); }}>Tout désélectionner</button>
          </div>
          <span className="muted" style={{ fontSize: 12 }}>Seules les valeurs choisies sont changées ; chaque modification est inscrite au journal de modération.</span>
        </div>
      )}
      {bulkMsg && <p className="muted" style={{ margin: '4px 0' }}>{bulkMsg}</p>}
      <table>
        <thead><tr><th style={{ width: 28 }}><input type="checkbox" style={{ width: 'auto' }} aria-label="Tout sélectionner" checked={torrents.length > 0 && torrents.every((t) => sel.has(t.id))} onChange={(e) => setSel(e.target.checked ? new Set(torrents.map((t) => t.id)) : new Set())} /></th><th>Nom</th><th>Langue</th><th>Résolution</th><th>Catégorie</th><th>Statut</th><th>FL</th><th>2x</th><th></th></tr></thead>
        <tbody>
          {torrents.map((t) => (
            <tr key={t.id}>
              <td><input type="checkbox" style={{ width: 'auto' }} aria-label={'Sélectionner ' + t.name} checked={sel.has(t.id)} onChange={() => toggle(t.id)} /></td>
              <td>{t.name}</td>
              <td>{t.language ?? '—'}</td>
              <td>{t.resolution ?? '—'}</td>
              <td>
                <select value={t.categoryId} onChange={(e) => update(t.id, { categoryId: e.target.value })}>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </td>
              <td>
                <select value={t.status} onChange={(e) => update(t.id, { status: e.target.value })}>
                  <option value="PENDING">PENDING</option>
                  <option value="APPROVED">APPROVED</option>
                  <option value="REJECTED">REJECTED</option>
                  <option value="DEAD">DEAD</option>
                </select>
              </td>
              <td>
                <input type="checkbox" style={{ width: 'auto' }} checked={t.freeleech} onChange={(e) => update(t.id, { freeleech: e.target.checked })} />
              </td>
              <td>
                <input type="checkbox" style={{ width: 'auto' }} checked={t.doubleUpload} onChange={(e) => update(t.id, { doubleUpload: e.target.checked })} />
              </td>
              <td><button className="danger" onClick={() => remove(t.id)}>Supprimer</button></td>
            </tr>
          ))}
          {torrents.length === 0 && <tr><td className="muted">Aucun résultat.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Forums façon phpBB : une « catégorie » regroupe des forums ; un « forum »
 * contient les sujets et peut lui-même avoir des sous-forums (trois niveaux max).
 */
// L'administration du forum (arbre, glisser-déposer, accès par rang...) est dans components/AdminForum.tsx
const ForumAdmin = AdminForum;

const TEMPLATE_KINDS = ['FILM', 'SERIE', 'MUSIQUE', 'JEU', 'LOGICIEL', 'LIVRE', 'XXX', 'DOCUMENT', 'ARCHIVE', 'PERSONNALISE'];

function TemplatesAdmin() {
  const [templates, setTemplates] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('FILM');
  const [content, setContent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');

  function refresh() { api.get('/templates').then((r) => setTemplates(r.data.filter((t: any) => t.isGlobal))); }
  useEffect(() => { refresh(); }, []);

  async function create() {
    if (!name.trim() || !content.trim()) return;
    await api.post('/templates', { name, kind, content, global: true });
    setName(''); setContent('');
    refresh();
  }
  async function saveEdit(id: string) {
    await api.patch(`/templates/${id}`, { content: editContent });
    setEditingId(null);
    refresh();
  }
  async function remove(id: string) {
    if (!confirm('Supprimer ce template ?')) return;
    await api.delete(`/templates/${id}`);
    refresh();
  }

  return (
    <div className="grid">
      <div className="panel">
        <h3>Nouveau template global</h3>
        <div className="grid" style={{ gap: 8 }}>
          <div className="row">
            <input placeholder="Nom" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {TEMPLATE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <textarea placeholder="Contenu BBCode avec {variables}" rows={6} value={content} onChange={(e) => setContent(e.target.value)} style={{ fontFamily: 'monospace', fontSize: 12 }} />
          <button style={{ alignSelf: 'flex-start' }} onClick={create}>Créer</button>
        </div>
      </div>

      {templates.map((t) => (
        <div key={t.id} className="panel">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{t.name} <span className="muted">({t.kind})</span></strong>
            <div className="row">
              {editingId === t.id ? (
                <>
                  <button onClick={() => saveEdit(t.id)}>Enregistrer</button>
                  <button className="secondary" onClick={() => setEditingId(null)}>Annuler</button>
                </>
              ) : (
                <>
                  <button className="secondary" onClick={() => { setEditingId(t.id); setEditContent(t.content); }}>Éditer</button>
                  <button className="danger" onClick={() => remove(t.id)}>Supprimer</button>
                </>
              )}
            </div>
          </div>
          {editingId === t.id ? (
            <textarea rows={6} value={editContent} onChange={(e) => setEditContent(e.target.value)} style={{ fontFamily: 'monospace', fontSize: 12, marginTop: 8, width: '100%' }} />
          ) : (
            <pre className="muted" style={{ marginTop: 8, whiteSpace: 'pre-wrap', fontSize: 12 }}>{t.content}</pre>
          )}
        </div>
      ))}
    </div>
  );
}

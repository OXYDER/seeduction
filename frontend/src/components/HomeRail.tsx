import { useEffect, useState } from 'react';
import Ic, { type IcName } from './Ic';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useEventTheme } from '../store/eventTheme';
import { useMessenger } from '../store/messenger';
import { useMyUploads } from '../store/myUploads';
import { useSupport } from '../store/support';
import { STATUS_COLOR, STATUS_LABEL, type PublicStatus } from '../lib/presence';
import { timeAgo } from '../lib/time';
import Avatar from './Avatar';
import Nick from './Nick';
import TeamLogo from './TeamLogo';
import SectionArt from './SectionArt';

interface Side { abbrev: string; name: string; score: number | null }
interface Game { id: number; startUtc: string; state: 'FUT' | 'PRE' | 'LIVE' | 'FINAL' | 'PPD'; home: Side; away: Side; side: 'home' | 'away'; won: boolean | null; period: string | null; clock: { remaining: string } | null }
interface Canadiens { enabled: boolean; live: Game | null; featured: Game | null; last: Game[]; next: Game[] }

const mine = (g: Game) => (g.side === 'home' ? g.home : g.away);
const other = (g: Game) => (g.side === 'home' ? g.away : g.home);
const when = (iso: string) => new Date(iso).toLocaleString('fr-CA', { weekday: 'long', hour: 'numeric', minute: '2-digit' });

/** Les Canadiens : le match en cours, le dernier résultat ou le prochain match, avec le lien vers le direct. */
function CanadiensCard() {
  const enabled = useEventTheme((s) => s.mtl);
  const [d, setD] = useState<Canadiens | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const load = () => api.get('/sports/canadiens').then((r) => setD(r.data)).catch(() => undefined);
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 60_000);
    return () => clearInterval(t);
  }, [enabled]);
  if (!enabled || !d || d.enabled === false) return null;
  const last = d.last?.[0] ?? null;
  const show = d.live ?? d.featured ?? d.next?.[0] ?? last;
  if (!show) return null;
  const m = mine(show), o = other(show);
  const played = show.state === 'LIVE' || show.state === 'FINAL';
  const lm = last ? mine(last) : null, lo = last ? other(last) : null;
  // « Ce soir » seulement si le match d'aujourd'hui commence à 17 h ou plus tard ; un match en journée dit « Aujourd'hui ».
  const start = new Date(show.startUtc);
  const soon = start.toDateString() !== new Date().toDateString() ? 'PROCHAIN' : start.getHours() >= 17 ? 'CE SOIR' : "AUJOURD'HUI";
  const tag = show.state === 'LIVE' ? { text: 'EN DIRECT', cls: 'live' } : show.state === 'FINAL' ? { text: 'FINAL', cls: '' } : { text: soon, cls: 'live' };
  return (
    <section className="hr-card hr-mtl">
      <SectionArt kind="puck" />
      <h4><span className="hc-ic"><Ic n="trophy" size={16} /></span>Canadiens<span className={`sc-chip ${tag.cls}`}>{tag.cls === 'live' && <i className="sc-dot" />}{tag.text}</span></h4>
      <div className="mtl-row">
        <span className="mtl-team"><TeamLogo abbrev={m.abbrev} name={m.name} size={48} /><small>{m.name}</small></span>
        <span className="mtl-mid"><strong>{played ? `${m.score ?? 0} : ${o.score ?? 0}` : '— : —'}</strong><small>{show.state === 'LIVE' ? `${show.period ?? ''}${show.clock ? ` ${show.clock.remaining}` : ''}` : when(show.startUtc)}</small></span>
        <span className="mtl-team"><TeamLogo abbrev={o.abbrev} name={o.name} size={48} /><small>{o.name}</small></span>
      </div>
      {last && lm && lo && <p className="mtl-last">Dernier match : <b className={last.won ? 'ok' : 'bad'}>{last.won ? 'victoire' : 'défaite'} {lm.score ?? 0} – {lo.score ?? 0}</b></p>}
      <Link to="/canadiens-en-direct" className="sc-btn full">Regarder en direct</Link>
    </section>
  );
}

interface Friend { id: string; username: string; avatarUrl?: string | null; status: PublicStatus }

/** Les amis en ligne (présence en direct du Messenger), avec un bouton pour leur écrire. */
function FriendsCard() {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const onlineMap = useMessenger((s) => s.online);
  const openDirect = useMessenger((s) => s.openDirect);
  useEffect(() => {
    const load = () => api.get('/friends').then((r) => setFriends(r.data.friends ?? [])).catch(() => undefined);
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 120_000);
    return () => clearInterval(t);
  }, []);
  if (friends === null) return null;
  const online = friends.map((f) => ({ ...f, status: (onlineMap[f.id] ?? f.status ?? 'OFFLINE') as PublicStatus })).filter((f) => f.status !== 'OFFLINE').sort((a, b) => a.username.localeCompare(b.username, 'fr', { sensitivity: 'base' }));
  return (
    <section className="hr-card">
      <SectionArt kind="faces" />
      <h4><span className="hc-ic"><Ic n="users" size={16} /></span>Amis en ligne ({online.length})<Link to="/friends">Tous →</Link></h4>
      {online.length === 0 && <p className="hr-empty">{friends.length === 0 ? "Tu n'as pas encore d'amis. " : 'Aucun ami en ligne pour le moment.'}{friends.length === 0 && <Link to="/members">Trouver des membres →</Link>}</p>}
      {online.length > 0 && (
        <div className="faces">
          {online.slice(0, 6).map((f) => (
            <button key={f.id} type="button" className="face" title={`Écrire à ${f.username}`} aria-label={`Écrire à ${f.username}`} onClick={() => { void openDirect({ id: f.id, username: f.username, avatarUrl: f.avatarUrl }); }}>
              <Avatar user={f} size={34} /><i style={{ background: STATUS_COLOR[f.status] }} title={STATUS_LABEL[f.status]} />
            </button>
          ))}
          {online.length > 6 && <Link to="/friends" className="hr-more">+{online.length - 6}</Link>}
        </div>
      )}
    </section>
  );
}

/** Les dernières conversations (non lues d'abord) : un clic ouvre la discussion. */
function ChatCard() {
  const conversations = useMessenger((s) => s.conversations);
  const openWindow = useMessenger((s) => s.openWindow);
  const list = [...conversations].filter((c) => !c.archived && c.last).sort((a, b) => (b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0) || new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()).slice(0, 4);
  if (list.length === 0) return null;
  const name = (c: (typeof list)[number]) => (c.type === 'DIRECT' ? c.other?.username ?? 'Message privé' : c.name ? `#${c.name}` : 'Discussion');
  return (
    <section className="hr-card">
      <SectionArt kind="chat" />
      <h4><span className="hc-ic"><Ic n="msg" size={16} /></span>Dans le chat<Link to="/chat">Ouvrir →</Link></h4>
      {list.map((c) => (
        <button key={c.id} type="button" className="hr-chat" onClick={() => openWindow(c.id)}>
          <span className="hr-chat-av">{c.type === 'DIRECT' && c.other ? <Avatar user={c.other} size={30} /> : <span className="hr-hash" aria-hidden="true">#</span>}</span>
          <span className="hr-chat-mid">
            <span className="hr-chat-top"><b>{name(c)}</b>{c.unread > 0 && <span className="hr-badge">{c.unread}</span>}</span>
            <span className="hr-chat-prev">{c.last?.senderUsername && c.type !== 'DIRECT' ? `${c.last.senderUsername} : ` : ''}{c.last?.preview}</span>
          </span>
          <small>{timeAgo(c.lastMessageAt)}</small>
        </button>
      ))}
      <Link to="/chat" className="hr-compose">Écrire un message… <span aria-hidden="true">🙂</span></Link>
    </section>
  );
}

interface Challenge { id: string; icon: string; title: string; target: number; progress: number; done: boolean; points: number }

/** Le défi de la semaine qui avance le moins loin (ou le premier non terminé), avec sa progression. */
function ChallengeCard() {
  const [ch, setCh] = useState<{ item: Challenge; left: number } | null>(null);
  useEffect(() => {
    api.get('/games/challenges').then((r) => {
      if (!r.data?.enabled) return;
      const weekly: Challenge[] = r.data.weekly ?? [];
      const open = weekly.filter((c) => !c.done);
      if (open.length) setCh({ item: open.sort((a, b) => b.progress / b.target - a.progress / a.target)[0], left: open.length });
    }).catch(() => undefined);
  }, []);
  if (!ch) return null;
  const c = ch.item, pct = Math.round((c.progress / c.target) * 100);
  return (
    <section className="hr-card">
      <SectionArt kind="trophy" />
      <h4><span className="hc-ic"><Ic n="trophy" size={16} /></span>Défi de la semaine<Link to="/jeux/defis">Tous →</Link></h4>
      <div className="hr-ch"><span aria-hidden="true">{c.icon}</span><span><b>{c.title}</b><span className="hr-sub">{c.progress} / {c.target}{c.points > 0 ? ` · +${c.points} pts` : ''}{ch.left > 1 ? ` · ${ch.left - 1} autre${ch.left > 2 ? 's' : ''}` : ''}</span></span></div>
      <div className="hr-bar"><i style={{ width: `${pct}%` }} /></div>
    </section>
  );
}

interface DonationGoal { currency: string; goal: { monthly: number; received: number; percent: number | null } }

/** L'objectif de dons du mois : la même barre que sur la page « Soutenir ». Rien si la page est fermée ou sans objectif. */
function DonationCard() {
  const [d, setD] = useState<DonationGoal | null>(null);
  useEffect(() => {
    api.get('/donations/info').then((r) => { if (r.data?.enabled && r.data.goal?.monthly > 0) setD(r.data); }).catch(() => undefined);
  }, []);
  if (!d) return null;
  const money = (n: number) => `${n.toLocaleString('fr-CA', { maximumFractionDigits: 2 })} ${d.currency}`;
  const pct = d.goal.percent ?? 0;
  return (
    <section className="hr-card">
      <SectionArt kind="heart" />
      <h4><span className="hc-ic"><Ic n="heart" size={16} /></span>Dons<Link to="/soutenir">Soutenir →</Link></h4>
      <b>{money(d.goal.received)} / {money(d.goal.monthly)}</b>
      <div className="don-bar" role="progressbar" aria-label="Objectif de dons du mois" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
      <span className="hr-sub" style={{ marginTop: 6 }}>Objectif du mois · {pct} %</span>
    </section>
  );
}

/** Colonne de droite de l'accueil : à faire, dons, match des Canadiens, amis en ligne, chat, défi de la semaine. Chaque carte disparaît s'il n'y a rien à montrer. */
export default function HomeRail() {
  return (
    <aside className="home-rail" aria-label="Autour de toi">
      <TodoCard />
      <DonationCard />
      <CanadiensCard />
      <FriendsCard />
      <ChatCard />
      <ChallengeCard />
    </aside>
  );
}

// ------------------------------------------------------------------ « À faire » : ce qui demande l'attention du membre

interface Todo { key: string; tone: 'bad' | 'warn' | 'ok'; icon: string; text: string; to: string }

/** Les choses à régler ou à regarder, au même endroit : hit & run, seeds à relancer, envois à corriger, réponses du support, demandes d'ami. Cinq lignes au plus, les plus urgentes d'abord. */
export function TodoCard() {
  const [seeds, setSeeds] = useState<{ hnr: number; idle: number } | null>(null);
  const [friends, setFriends] = useState(0);
  const [dead, setDead] = useState(0);
  const supportMine = useSupport((s) => s.mine);
  const { hold, rejected } = useMyUploads();
  useEffect(() => {
    const load = () => {
      api.get('/bonus/seeds').then((r) => setSeeds({ hnr: r.data.counts?.hnr ?? 0, idle: r.data.counts?.idle ?? 0 })).catch(() => setSeeds({ hnr: 0, idle: 0 }));
      api.get('/friends').then((r) => setFriends(r.data.incoming?.length ?? 0)).catch(() => undefined);
      api.get('/stats/dead/mine-count').then((r) => setDead(r.data.count ?? 0)).catch(() => undefined);
    };
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 120_000);
    return () => clearInterval(t);
  }, []);
  const s = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
  const items: Todo[] = [
    ...(seeds && seeds.hnr > 0 ? [{ key: 'hnr', tone: 'bad' as const, icon: '🔴', text: `${s(seeds.hnr, 'hit & run')} à régulariser : reprends le seed`, to: '/hit-and-run' }] : []),
    ...(hold > 0 ? [{ key: 'hold', tone: 'bad' as const, icon: '✏️', text: `${s(hold, 'envoi')} à corriger : l'équipe te demande une modification`, to: '/upload' }] : []),
    ...(seeds && seeds.idle > 0 ? [{ key: 'idle', tone: 'warn' as const, icon: '🟠', text: `${s(seeds.idle, 'torrent')} ne seede${seeds.idle > 1 ? 'nt' : ''} plus : relance-${seeds.idle > 1 ? 'les' : 'le'} avant la limite`, to: '/seeds' }] : []),
    ...(supportMine > 0 ? [{ key: 'support', tone: 'warn' as const, icon: '🛟', text: `${s(supportMine, 'réponse')} du support à lire`, to: '/support' }] : []),
    ...(rejected > 0 ? [{ key: 'rejected', tone: 'warn' as const, icon: '⛔', text: `${s(rejected, 'envoi')} refusé${rejected > 1 ? 's' : ''} : regarde pourquoi`, to: '/activity' }] : []),
    ...(friends > 0 ? [{ key: 'friends', tone: 'ok' as const, icon: '👫', text: `${s(friends, 'demande')} d'ami en attente`, to: '/friends' }] : []),
    ...(dead > 0 ? [{ key: 'dead', tone: 'ok' as const, icon: '☠️', text: `${s(dead, 'torrent')} sans seeder que tu peux relancer`, to: '/dead' }] : []),
  ].slice(0, 5);
  return (
    <section className="hr-card hr-todo">
      <h4><span className="hc-ic"><Ic n="check" size={16} /></span>À faire</h4>
      {items.length === 0 && <p className="hr-empty">Tout est en ordre : rien à régler ✓</p>}
      {items.map((i) => (
        <Link key={i.key} to={i.to} className={`hr-todo-row ${i.tone}`}><span aria-hidden="true">{i.icon}</span><span>{i.text}</span><span className="hr-go" aria-hidden="true">→</span></Link>
      ))}
    </section>
  );
}

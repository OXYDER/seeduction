import { Link } from 'react-router-dom';
import { playGoalHorn, primeGoalHorn, setGoalSoundUrl } from '../lib/goalHorn';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { getLiveDelay, useLiveDelay } from '../lib/liveSync';
import { useEventTheme } from '../store/eventTheme';
import HeaderPopover from './HeaderPopover';
import TeamLogo from './TeamLogo';

export interface Side { abbrev: string; name: string; score: number | null; sog: number | null }
export interface Game {
  id: number; date: string; startUtc: string; state: 'FUT' | 'PRE' | 'LIVE' | 'FINAL' | 'PPD'; kind: string; home: Side; away: Side; venue: string | null; tv: string[];
  period: string | null; clock: { remaining: string; running: boolean; intermission: boolean } | null; outcome: string | null; won: boolean | null; side: 'home' | 'away';
}
export interface Data { goalSound?: string | null; enabled: boolean; available?: boolean; stale?: boolean; live: Game | null; featured: Game | null; last: Game[]; next: Game[]; updatedAt?: string; clockAt?: string; serverNow?: string }

/** Chrono affiché : le temps restant donné par la LNH, diminué du temps écoulé depuis (les horloges du serveur donnent l'âge exact de la donnée, celle de l'appareil fait avancer les secondes). */
export function clockLeft(g: Game, d: Data, receivedAt: number, now: number, moving: boolean): string {
  const c = g.clock;
  if (!c) return '';
  const m = /^(\d+):(\d{2})$/.exec(c.remaining);
  if (!m || !moving) return c.remaining;
  const age = d.clockAt && d.serverNow ? Math.max(0, (Date.parse(d.serverNow) - Date.parse(d.clockAt)) / 1000) : 0;
  const left = Math.max(0, Number(m[1]) * 60 + Number(m[2]) - Math.floor(age + (now - receivedAt) / 1000));
  return `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
}

export const mine = (g: Game) => (g.side === 'home' ? g.home : g.away);
export const other = (g: Game) => (g.side === 'home' ? g.away : g.home);
const timeFmt = (iso: string) => new Date(iso).toLocaleTimeString('fr-CA', { hour: 'numeric', minute: '2-digit' });
const dayFmt = (iso: string) => new Date(iso).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const KIND: Record<string, string> = { PRESAISON: 'Pré-saison', SERIES: 'Séries', SAISON: '', AUTRE: '' };

const Logo = TeamLogo;

const SHOW_BEFORE = 6 * 3600_000; // la pastille complète apparaît 6 h avant la mise au jeu…
const SHOW_AFTER_START = 6 * 3600_000; // …et le résultat reste jusqu'à environ 3 h après la fin du match

/** Le match mérite-t-il sa place dans la barre ? (en cours, dans les prochaines heures, ou tout juste terminé) */
export function showPill(g: Game, now = Date.now()): boolean {
  if (g.state === 'LIVE') return true;
  const start = Date.parse(g.startUtc);
  if (g.state === 'FINAL') return now - start < SHOW_AFTER_START;
  if (g.state === 'PPD') return false;
  return start - now <= SHOW_BEFORE && now - start < SHOW_AFTER_START;
}

const suffix = (g: Game) => (g.outcome && g.outcome !== 'Final' ? (g.outcome.includes('tirs') ? ' (TB)' : ' (Pr.)') : '');

/** Contenu de la pastille : logos des deux équipes et score (sur téléphone, on ne garde que ça). */
function pillBody(g: Game): { body: JSX.Element; tone: 'live' | 'win' | 'loss' | 'soon' } {
  const m = mine(g), o = other(g);
  if (g.state === 'LIVE' || g.state === 'FINAL') {
    return {
      tone: g.state === 'LIVE' ? 'live' : g.won ? 'win' : 'loss',
      body: <>{g.state === 'FINAL' && <span className="mtl-opt">Final · </span>}<Logo abbrev={m.abbrev} name={m.name} /> <strong className="mtl-num">{m.score ?? 0}</strong>–<strong className="mtl-num">{o.score ?? 0}</strong> <Logo abbrev={o.abbrev} name={o.name} />{g.state === 'FINAL' && suffix(g) && <small>{suffix(g)}</small>}</>,
    };
  }
  const start = new Date(g.startUtc);
  const when = sameDay(start, new Date()) ? timeFmt(g.startUtc) : `${dayFmt(g.startUtc)} ${timeFmt(g.startUtc)}`;
  return { tone: 'soon', body: <><Logo abbrev={m.abbrev} name={m.name} /> <span className="muted">{g.side === 'home' ? 'vs' : '@'}</span> <Logo abbrev={o.abbrev} name={o.name} /> <small className="mtl-when">{when}</small></> };
}

function GameRow({ g }: { g: Game }) {
  const m = mine(g), o = other(g);
  return (
    <div className="mtl-row">
      <span className="muted">{dayFmt(g.startUtc)}</span>
      <span className="mtl-team"><span className="muted">{g.side === 'home' ? 'vs' : '@'}</span> <Logo abbrev={o.abbrev} name={o.name} size={16} /> {o.name}{KIND[g.kind] ? <em className="muted"> · {KIND[g.kind]}</em> : null}</span>
      {g.state === 'FINAL'
        ? <strong className={g.won ? 'mtl-w' : 'mtl-l'}>{g.won ? 'V' : 'D'} {m.score}–{o.score}{suffix(g)}</strong>
        : <span className="muted">{timeFmt(g.startUtc)}{g.tv.length ? ` · ${g.tv.slice(0, 2).join(', ')}` : ''}</span>}
    </div>
  );
}

/** Score des Canadiens de Montréal à chaque match (données de la LNH) : une pastille dans l'en-tête, et au clic le détail, les derniers résultats et les prochains matchs. */
export default function CanadiensPill() {
  const enabled = useEventTheme((s) => s.mtl);
  const sound = useEventTheme((s) => s.mtlSound);
  const setSound = useEventTheme((s) => s.setMtlSound);
  const inferredRef = useRef(false);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const [data, setData] = useState<Data | null>(null);
  // Sur la page « Canadiens en direct », l'image a du retard : on garde les lectures de la LNH et on montre celle d'il y a autant de secondes (score, but, sirène, chrono).
  const delay = useLiveDelay();
  const queue = useRef<{ at: number; d: Data }[]>([]);
  const shownRef = useRef<{ at: number; d: Data } | null>(null);
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState(false);
  const [receivedAt, setReceivedAt] = useState(0);
  const [inferred, setInferred] = useState(false);
  // Page « Direct » : le lien du cadre dit si une diffusion est en cours (chargé à l'ouverture du cadre).
  const [live, setLive] = useState<{ live: boolean; title: string | null } | null>(null);
  useEffect(() => {
    if (!open) return;
    api.get('/live').then((r) => setLive({ live: !!r.data?.live, title: r.data?.title ?? null })).catch(() => setLive(null));
  }, [open]);
  const sample = useRef<{ key: string; secs: number; at: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const prev = useRef<{ id: number; score: number; at: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  /**
   * Montre la lecture de la LNH qui correspond à ce que l'image affiche : la plus récente d'avant « maintenant moins le retard » (la plus récente tout court sans retard).
   * Le but, la sirène et le « BUT ! » partent à ce moment-là, donc en même temps que le but à l'écran. `silent` : on rattrape l'état sans sirène (on quitte la page du direct).
   */
  const showDue = useCallback((silent: boolean) => {
    const q = queue.current;
    if (q.length === 0) return;
    const target = Date.now() - getLiveDelay();
    let idx = -1;
    for (let i = 0; i < q.length; i++) if (q[i].at <= target) idx = i;
    if (idx < 0) { if (!shownRef.current) idx = 0; else return; } // rien d'assez ancien : on attend que l'image rattrape la lecture
    const item = q[idx];
    q.splice(0, idx); // on garde la lecture montrée comme point de départ et les suivantes
    if (shownRef.current === item) return;
    const first = !shownRef.current;
    shownRef.current = item;
    setData(item.d);
    setReceivedAt(item.at);
    const g = item.d.live;
    if (g) {
      const score = mine(g).score ?? 0;
      if (!silent && !first && prev.current && prev.current.id === g.id && score > prev.current.score) { setGoal(true); if (soundRef.current && Date.now() - prev.current.at < 60_000) playGoalHorn(); /* pas de sirène pour un but marqué pendant que l'onglet dormait */ window.setTimeout(() => setGoal(false), 9000); }
      prev.current = { id: g.id, score, at: Date.now() };
    } else prev.current = null;
  }, []);

  /** Interroge le serveur ; renvoie dans combien de temps recommencer (20 s pendant un match ou juste avant, sinon 5 min). */
  const load = useCallback(async (): Promise<number> => {
    try {
      const d = (await api.get('/sports/canadiens')).data as Data;
      setGoalSoundUrl(d.goalSound ?? null); // vrai son de but choisi par l'administration, s'il y en a un
      queue.current.push({ at: Date.now(), d });
      showDue(false);
      // La LNH indique « arrêté » pendant les entractes et parfois en retard : si le chrono a baissé entre deux lectures, c'est qu'il tourne.
      const c = d.live?.clock;
      const t = c && /^(\d+):(\d{2})$/.exec(c.remaining);
      if (d.live && c && t && d.clockAt) {
        const secs = Number(t[1]) * 60 + Number(t[2]), key = `${d.live.id}:${d.live.period}`, p = sample.current;
        if (!p || p.key !== key) setInferred(false);
        else if (p.at !== d.clockAt) setInferred(secs < p.secs ? true : secs === p.secs && !c.running && !c.intermission ? false : inferredRef.current);
        if (!p || p.at !== d.clockAt) sample.current = { key, secs, at: d.clockAt };
      } else { sample.current = null; setInferred(false); }
      const f = d.featured;
      return f && (f.state === 'LIVE' || (f.state !== 'FINAL' && new Date(f.startUtc).getTime() - Date.now() < 3600_000)) ? (f.state === 'LIVE' ? 5_000 : 20_000) : 5 * 60_000;
    } catch { return 60_000; /* la LNH ou le serveur ne répond pas : on garde ce qu'on a et on réessaie */ }
  }, []);

  // Les lectures en attente sont montrées dès que l'image les rattrape (on vérifie chaque seconde tant qu'il y a un retard).
  useEffect(() => {
    if (!delay) return;
    const t = window.setInterval(() => { if (!document.hidden) showDue(false); }, 250);
    return () => { clearInterval(t); showDue(true); /* retard fini (page quittée, image arrêtée) : on rattrape l'état sans sirène */ };
  }, [delay > 0, showDue]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (enabled && sound) primeGoalHorn(); }, [enabled, sound]);

  useEffect(() => {
    if (!enabled) return;
    let timer: number;
    let delay = 5 * 60_000;
    const tick = async () => {
      if (!document.hidden) delay = await load();
      timer = window.setTimeout(tick, delay);
    };
    tick();
    const onVis = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [enabled, load]);

  inferredRef.current = inferred;
  const clk = data?.featured?.clock;
  const moving = !!(clk && (clk.running || clk.intermission || inferred));
  const ticking = enabled && data?.featured?.state === 'LIVE' && moving;
  useEffect(() => {
    if (!ticking) return;
    const t = window.setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 250);
    return () => clearInterval(t);
  }, [ticking]);

  if (!enabled || !data || !data.enabled) return null;
  // Hors de la fenêtre d'un match : une simple icône du Canadien, pour consulter les derniers résultats et les prochains matchs sans encombrer la barre.
  const f = data.featured;
  const near = !!f && showPill(f);
  const nextGame = data.next?.[0] ?? null;
  const g = (near ? f : null) ?? nextGame ?? f ?? data.last?.[0] ?? null;
  const pill = near ? pillBody(f!) : null;
  const tone = pill?.tone ?? 'idle';
  const m = g ? mine(g) : null, o = g ? other(g) : null;

  return (
    <>
      <button ref={btn} type="button" className={`mtl-pill ${tone}${goal ? ' goal' : ''}`} onClick={() => setOpen((v) => !v)} aria-expanded={open} title="Canadiens de Montréal : score et calendrier">
        {tone === 'live' && <i className="mtl-dot" aria-hidden="true" />}
        {goal ? <strong className="mtl-but">BUT !</strong> : null}
        {pill ? pill.body : <Logo abbrev="MTL" name="Canadiens de Montréal" />}
        {f && f.state === 'LIVE' && f.period && <small className="mtl-per">{f.clock?.intermission ? 'Entr.' : f.period.replace(' période', '')} {clockLeft(f, data, receivedAt, now - delay, moving)}</small>}
      </button>
      <HeaderPopover open={open} anchorRef={btn} onClose={close} width={380} label="Canadiens de Montréal">
        <div className="hp-head"><strong>🏒 Canadiens de Montréal</strong>{data.stale && <span className="muted" style={{ fontSize: 11.5 }}>données en attente de la LNH</span>}</div>
        <div style={{ padding: '10px 14px', overflowY: 'auto' }}>
          {!g && <p className="muted" style={{ margin: '0 0 10px' }}>Aucun match à afficher pour l'instant.</p>}
          {g && m && o && <div className="mtl-card">
            <div className="muted" style={{ fontSize: 12 }}>
              {g.state === 'LIVE' ? `En direct · ${g.clock?.intermission ? 'Entracte' : g.period ?? ''} ${clockLeft(g, data, receivedAt, now - delay, moving)}` : g.state === 'FINAL' ? (g.outcome ?? 'Final') : 'À venir'}
              {KIND[g.kind] ? ` · ${KIND[g.kind]}` : ''}
            </div>
            <div className="mtl-score">
              <span className="mtl-team"><Logo abbrev={m.abbrev} name={m.name} size={30} /> {m.name}</span><strong>{g.state === 'FUT' || g.state === 'PRE' ? '–' : m.score ?? 0}</strong>
              <span className="mtl-team"><Logo abbrev={o.abbrev} name={o.name} size={30} /> {o.name}</span><strong>{g.state === 'FUT' || g.state === 'PRE' ? '–' : o.score ?? 0}</strong>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              {g.state === 'FUT' || g.state === 'PRE' ? `${dayFmt(g.startUtc)} à ${timeFmt(g.startUtc)}` : g.state === 'LIVE' && m.sog !== null ? `Tirs au but : ${m.abbrev} ${m.sog} – ${o.sog ?? 0} ${o.abbrev}` : ''}
              {g.venue ? ` · ${g.venue}` : ''}{g.tv.length ? ` · ${g.tv.slice(0, 3).join(', ')}` : ''}
            </div>
          </div>}
          <label className="row" style={{ gap: 8, margin: '2px 0 8px', fontSize: 13, cursor: 'pointer', alignItems: 'center' }}>
            <input type="checkbox" checked={sound} onChange={(e) => { setSound(e.target.checked); if (e.target.checked) { primeGoalHorn(); playGoalHorn(); } }} />
            🚨 Sirène quand le Canadien marque
          </label>
          {(data.last?.length ?? 0) > 0 && <><div className="mtl-sub">Derniers résultats</div>{data.last.map((x) => <GameRow key={x.id} g={x} />)}</>}
          {(data.next?.length ?? 0) > 0 && <><div className="mtl-sub">Prochains matchs</div>{data.next.filter((x) => x.id !== g?.id || g?.state === 'FINAL').map((x) => <GameRow key={x.id} g={x} />)}</>}
          <Link to="/canadiens-en-direct" className={`mtl-play mtl-live${live?.live ? ' on' : ''}`} onClick={close}>{live?.live ? <>🔴 En direct : {live.title} </> : <>📺 Canadiens en direct : la programmation </>}<span aria-hidden="true">→</span></Link>
          <Link to="/jeux/mise-o-jeu" className="mtl-play" onClick={close}>🎲 Parier sur les matchs du Canadien : Mise-O-jeu <span aria-hidden="true">→</span></Link>
          <div className="muted" style={{ fontSize: 11, marginTop: 8 }}>Données : LNH. Le chrono avance en direct ; score mis à jour toutes les 5 secondes pendant un match.</div>
        </div>
      </HeaderPopover>
    </>
  );
}


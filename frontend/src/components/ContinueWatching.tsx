import Emo from './Emo';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { formatClock } from '../lib/format';
import HomeSection from './HomeSection';
import { KIND_ICON, deviceLabel, useDevices, useVodStatus, type Device } from '../lib/vodLive';
import { thumb } from '../lib/thumb';

interface ResumeItem { torrentId: string; title: string; name: string; cover: string | null; fileIndex: number; season: number | null; episode: number | null; positionSeconds: number; durationSeconds: number | null; percent: number | null; playingNow?: boolean }
interface NextItem { torrentId: string; title: string; name: string; cover: string | null; season: number; episode: number; afterEpisode: number }

const ep = (s: number | null, e: number | null) => (s != null && e != null ? `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}` : '');

/** Accueil : « Continuer à regarder » (reprendre là où Seeduction TV s'est arrêté) et « Épisode suivant » des séries dont le dernier épisode est terminé. N'affiche rien s'il n'y a rien à reprendre. */
export default function ContinueWatching({ hideNext }: { hideNext?: boolean } = {}) {
  const [data, setData] = useState<{ resume: ResumeItem[]; next: NextItem[] } | null>(null);
  const [error, setError] = useState('');
  const [hint, setHint] = useState(false);
  // Les appareils où Seeduction TV est ouvert : disent sur lequel ça joue et si c'est en pause (le serveur de reprise, lui, ne voit qu'une lecture « active »)
  const vod = useVodStatus();
  const { items: devices } = useDevices(!!vod?.eligible, 4000);
  const deviceOf = (t: ResumeItem): Device | undefined => (devices ?? []).find((d) => d.online && d.playing?.torrentId === t.torrentId);
  const isPaused = (t: ResumeItem) => !!t.playingNow && !!deviceOf(t)?.playing?.paused;

  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const load = () => api.get('/stream/continue').then((r) => { setData(r.data); setFetchedAt(Date.now()); }).catch(() => setData(null));
  useEffect(() => { void load(); }, []);
  const playing = !!data?.resume.some((t) => t.playingNow);
  const running = !!data?.resume.some((t) => t.playingNow && !isPaused(t)); // le temps n'avance que si rien n'est en pause
  // Mise à jour en direct : on réinterroge le serveur toutes les 4 s pendant une lecture (20 s sinon) tant que l'onglet est visible, et le temps avance chaque seconde entre deux réponses.
  useEffect(() => {
    const poll = window.setInterval(() => { if (!document.hidden) void load(); }, playing ? 4000 : 20000);
    const tick = running ? window.setInterval(() => setNow(Date.now()), 1000) : undefined;
    return () => { window.clearInterval(poll); if (tick) window.clearInterval(tick); };
  }, [playing, running]);
  const live = (t: ResumeItem) => (t.playingNow && !isPaused(t) ? Math.max(0, Math.floor((now - fetchedAt) / 1000)) : 0);

  async function resume(t: ResumeItem) {
    setError(''); setHint(false);
    try {
      const { data: s } = await api.post('/stream/session', { torrentId: t.torrentId, fileIndex: t.fileIndex });
      window.location.href = `seeduction://stream/${s.token}`;
      window.setTimeout(() => { if (!document.hidden) setHint(true); }, 1500); // le lecteur ne s'est pas ouvert : il n'est sans doute pas installé
    } catch (e: any) { setError(e.response?.data?.message ?? 'Impossible de préparer la lecture'); }
  }
  async function forget(t: ResumeItem) {
    try { await api.delete(`/stream/continue/${t.torrentId}`); setData((d) => d && { ...d, resume: d.resume.filter((x) => x.torrentId !== t.torrentId) }); } catch { /* sans effet */ }
  }

  const nextShown = hideNext ? [] : (data?.next ?? []).slice(0, 8);
  if (!data || (data.resume.length === 0 && nextShown.length === 0)) return null;
  return (
    <HomeSection id="continue" label="Continuer à regarder" icon="▶️">
      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <div className="panel-title"><span className="title-icon"><Emo e="▶️" size={16} /></span>Continuer à regarder</div>
        {error && <span style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</span>}
        {hint && <span className="muted" style={{ fontSize: 13 }}>Seeduction TV ne s'est pas ouvert ? <Link to="/application">Découvre l'application</Link>.</span>}
        <div className="cw-rail">
          {data.resume.map((t) => { const dev = deviceOf(t); const paused = isPaused(t); return (
            <div key={t.torrentId} className={t.playingNow ? `cw-card playing${paused ? ' paused' : ''}` : 'cw-card'}>
              {t.playingNow ? (
                <Link to={`/torrents/${t.torrentId}`} className="cw-poster" title={`${paused ? 'Lecture en pause' : 'Lecture en cours'}${dev ? ` sur ${deviceLabel(dev)}` : ' dans Seeduction TV'}`} aria-label={`${t.title} : ${paused ? 'lecture en pause' : 'en cours de lecture'}`}>
                  {t.cover ? <img src={thumb(t.cover, 420)} alt="" loading="lazy" /> : <span className="cw-noimg">🎬</span>}
                  <span className="cw-wave" aria-hidden><i /><i /></span>
                  <span className="cw-live">{paused ? <span aria-hidden>⏸</span> : <span className="cw-eq" aria-hidden><b /><b /><b /><b /></span>}{paused ? 'Lecture en pause' : 'En cours de lecture'}</span>
                  {t.durationSeconds ? <span className="cw-bar"><span style={{ width: `${Math.min(99, Math.round(((t.positionSeconds + live(t)) / t.durationSeconds) * 100))}%` }} /></span> : null}
                </Link>
              ) : (
                <button type="button" className="cw-poster" onClick={() => resume(t)} title="Reprendre dans Seeduction TV" aria-label={`Reprendre ${t.title}`}>
                  {t.cover ? <img src={thumb(t.cover, 420)} alt="" loading="lazy" /> : <span className="cw-noimg">🎬</span>}
                  <span className="cw-play" aria-hidden>▶</span>
                  {t.percent != null && <span className="cw-bar"><span style={{ width: `${t.percent}%` }} /></span>}
                </button>
              )}
              <div className="cw-info">
                <Link to={`/torrents/${t.torrentId}`} title={t.name} className="cw-title">{t.title}</Link>
                {dev && t.playingNow && <small className="cw-dev" title={`Appareil : ${deviceLabel(dev)}`}><span aria-hidden>{KIND_ICON[dev.kind] ?? '📱'}</span> {deviceLabel(dev)}</small>}
                <small className={t.playingNow ? 'cw-now' : 'muted'}>{ep(t.season, t.episode)}{ep(t.season, t.episode) ? ' · ' : ''}{t.playingNow ? (paused ? 'en pause : ' : 'en lecture : ') : 'à '}{formatClock(t.positionSeconds + live(t))}{t.durationSeconds ? ` / ${formatClock(t.durationSeconds)}` : ''}</small>
              </div>
              {!t.playingNow && <button type="button" className="cw-x" onClick={() => forget(t)} title="Retirer de cette liste" aria-label={`Retirer ${t.title}`}>✕</button>}
            </div>
          ); })}
          {nextShown.map((t) => (
            <div key={t.torrentId} className="cw-card">
              <Link to={`/torrents/${t.torrentId}`} className="cw-poster" title={t.name}>
                {t.cover ? <img src={thumb(t.cover, 420)} alt="" loading="lazy" /> : <span className="cw-noimg">🎬</span>}
                <span className="cw-badge">Épisode suivant</span>
              </Link>
              <div className="cw-info">
                <Link to={`/torrents/${t.torrentId}`} title={t.name} className="cw-title">{t.title}</Link>
                <small className="muted">{ep(t.season, t.episode)} disponible</small>
              </div>
            </div>
          ))}
        </div>
      </div>
    </HomeSection>
  );
}

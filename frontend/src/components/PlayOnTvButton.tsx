import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { formatBytes } from '../lib/format';
import { KIND_ICON, backgroundWarning, deviceLabel, useDevices, useVodStatus, type Device } from '../lib/vodLive';
import { sendCommand } from './AppHome';

const VIDEO_EXT = /\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|wmv|flv|mpg|mpeg)$/i;
const MIN_VIDEO = 30 * 1024 * 1024; // en dessous : un « sample » ou une bande-annonce, pas le film
type VideoFile = { index: number; path: string; size: number };
type Step = null | 'info' | 'noapp' | 'offline' | 'file' | 'device' | 'confirm' | 'sent';

/**
 * « Jouer dans Seeduction TV » : lance ce torrent sur un appareil du compte où l'application est ouverte.
 * - un seul appareil en ligne : la lecture y démarre tout de suite ; plusieurs : on choisit lequel ;
 * - une série en saison complète : on choisit d'abord l'épisode (le fichier) ;
 * - application pas encore installée, aucun appareil en ligne, ou pas d'accès : une fenêtre explique ce qu'est Seeduction TV et qui peut en profiter.
 */
export default function PlayOnTvButton({ torrentId, fileList, title, compact, label: shortLabel }: { torrentId: string; fileList: { path: string; size: number }[] | null | undefined; title: string; /** Dans les listes de torrents : un petit ▶ (les appareils ne sont interrogés qu'au clic, pas un sondage par ligne). */ compact?: boolean; /** Bouton compact avec du texte (barre collée des fiches) au lieu du seul ▶. */ label?: string }) {
  const st = useVodStatus();
  const eligible = !!st?.eligible;
  const poll = useDevices(eligible && !compact, 8000);
  const [own, setOwn] = useState<Device[] | null>(null); // liste compacte : appareils demandés au clic
  const items = compact ? own : poll.items;
  const reload = () => { if (compact) void api.get('/vod/devices').then((r) => setOwn(r.data.items)).catch(() => undefined); else poll.reload(); };
  const [step, setStep] = useState<Step>(null);
  const [files, setFiles] = useState<VideoFile[]>([]);
  const [fileIndex, setFileIndex] = useState<number | null>(null);
  const [sentTo, setSentTo] = useState<Device | null>(null);
  const [ask, setAsk] = useState<{ device: Device; index: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!st) return null; // pas connecté, ou service indisponible
  const online = (items ?? []).filter((d) => d.online);
  const close = () => { setStep(null); setError(''); setFileIndex(null); setSentTo(null); };

  async function loadFiles(): Promise<VideoFile[]> {
    let list = fileList ?? null;
    if (!list || list.length === 0) {
      try { list = ((await api.get(`/torrents/${torrentId}`)).data.fileList ?? []) as { path: string; size: number }[]; } catch { list = []; }
    }
    return list.map((f, index) => ({ ...f, index })).filter((f) => VIDEO_EXT.test(f.path) && f.size >= MIN_VIDEO);
  }

  async function launch(device: Device, index: number, confirmed = false) {
    // Application hors écran sur l'appareil : on prévient avant d'envoyer.
    if (!confirmed && backgroundWarning(device)) { setError(''); setAsk({ device, index }); setStep('confirm'); return; }
    setBusy(true); setError('');
    const m = await sendCommand(device.id, { type: 'start', torrentId, fileIndex: index, title });
    setBusy(false);
    if (m) { setError(m); setStep('device'); return; }
    setSentTo(device); setStep('sent'); window.setTimeout(reload, 2500);
  }

  /** Enchaîne les étapes : accès, appareil en ligne, fichier à lire, appareil à choisir. */
  async function proceed(pickedFile?: number, pickedDevice?: Device, fresh?: Device[]) {
    setError('');
    if (!eligible) return setStep('info');
    const list = fresh ?? items;
    if (list === null) return; // la liste des appareils arrive
    const onl = list.filter((d) => d.online);
    if (list.length === 0) return setStep('noapp');
    if (onl.length === 0) return setStep('offline');
    let index = pickedFile ?? fileIndex;
    if (index == null) {
      const list = files.length ? files : await loadFiles();
      setFiles(list);
      if (list.length === 0) { setError('Aucun fichier vidéo lisible dans ce torrent.'); return setStep('device'); }
      if (list.length === 1) index = list[0].index;
      else { setStep('file'); return; }
    }
    setFileIndex(index);
    const device = pickedDevice ?? (onl.length === 1 ? onl[0] : null);
    if (device) await launch(device, index); else setStep('device');
  }

  /** Clic sur le bouton : dans une liste on demande d'abord les appareils du compte (à jour), sur la fiche la liste est déjà suivie. */
  async function start() {
    if (!compact || !eligible) return proceed();
    try { const l = ((await api.get('/vod/devices')).data.items ?? []) as Device[]; setOwn(l); return proceed(undefined, undefined, l); } catch { /* base ou réseau indisponible : rien */ }
  }

  const label = !eligible ? '📺 Jouer dans Seeduction TV' : online.length > 0 ? `📺 Jouer dans Seeduction TV${online.length > 1 ? ` (${online.length} appareils)` : ''}` : '📺 Jouer dans Seeduction TV';
  const title2 = !eligible ? "Découvre Seeduction TV : le service de vidéo à la demande de Seeduction"
    : online.length > 0 ? 'Lance ce titre sur ton appareil où Seeduction TV est ouvert' : "Seeduction TV : aucun appareil en ligne pour l'instant";

  return (
    <>
      {compact
        ? <button type="button" onClick={start} className={shortLabel ? 'secondary' : 'icon-btn icon-btn-sq'} title={eligible ? 'Jouer dans Seeduction TV : choisis l\'appareil' : 'Seeduction TV : en savoir plus'} aria-label="Jouer dans Seeduction TV">{shortLabel ?? '▶'}</button>
        : <button type="button" onClick={start} title={title2} className={eligible && online.length > 0 ? undefined : 'secondary'}>{label}</button>}
      {step && createPortal(
        <div className="trailer-modal" onClick={close}>
          <button type="button" className="secondary trailer-close" onClick={close}>✕ Fermer</button>
          <div className="trailer-modal-inner" onClick={(e) => e.stopPropagation()} style={{ aspectRatio: 'auto', width: 'min(560px, 100%)', padding: 24, maxHeight: '94vh', overflow: 'auto' }}>
            <div className="panel" style={{ background: 'var(--bg-panel)', margin: 0, display: 'grid', gap: 12 }}>
              {(step === 'info' || step === 'noapp') && <About eligible={eligible} installed={false} onClose={close} />}
              {step === 'offline' && (
                <>
                  <h3 style={{ margin: 0 }}>📺 Aucun appareil en ligne</h3>
                  <p className="muted" style={{ margin: 0 }}>Ouvre l'application Seeduction TV sur ton téléphone, ta tablette ou ta télé ({(items ?? []).map((d) => deviceLabel(d)).slice(0, 3).join(', ')}) : avec le réglage « Toujours joignable » (activé d'office), il reste ensuite « en ligne » même l'application fermée. Reviens ensuite ici : la lecture démarrera en quelques secondes.</p>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <Link to="/appareils" className="secondary" onClick={close} style={{ padding: '8px 14px', border: '1px solid var(--border)', borderRadius: 6 }}>🎛️ Mes appareils</Link>
                    <Link to="/application" className="secondary" onClick={close} style={{ padding: '8px 14px', border: '1px solid var(--border)', borderRadius: 6 }}>Installer l'application</Link>
                  </div>
                </>
              )}
              {step === 'file' && (
                <>
                  <h3 style={{ margin: 0 }}>Quel épisode ou fichier lancer ?</h3>
                  <div className="grid" style={{ gap: 8, maxHeight: 'min(60vh, 520px)', overflowY: 'auto', paddingRight: 4 }}>
                    {files.map((f) => (
                      <button key={f.index} type="button" className="secondary" style={{ textAlign: 'left', overflowWrap: 'anywhere' }} disabled={busy} onClick={() => proceed(f.index)}>
                        {f.path} <span className="muted">({formatBytes(f.size)})</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {step === 'device' && (
                <>
                  <h3 style={{ margin: 0 }}>Sur quel appareil jouer ?</h3>
                  {error && <p style={{ color: 'var(--danger)', margin: 0 }}>{error}</p>}
                  {online.length === 0 ? <p className="muted" style={{ margin: 0 }}>Plus aucun appareil en ligne.</p> : (
                    <div className="grid" style={{ gap: 8 }}>
                      {online.map((d) => (
                        <button key={d.id} type="button" className="secondary" disabled={busy || fileIndex == null} onClick={() => fileIndex != null && launch(d, fileIndex)}
                          style={{ textAlign: 'left', display: 'flex', gap: 12, alignItems: 'center', padding: '10px 14px' }}>
                          <span style={{ fontSize: 24 }} aria-hidden="true">{KIND_ICON[d.kind] ?? '📱'}</span>
                          <span style={{ minWidth: 0 }}>
                            <strong>{d.name}</strong>{d.room && <span className="badge" style={{ marginLeft: 8 }}>📍 {d.room}</span>} <span className="live-dot" title="En ligne" />
                            <span className="muted" style={{ display: 'block', fontSize: 12.5, overflowWrap: 'anywhere' }}>{d.playing ? `${d.playing.paused ? '⏸ En pause' : '▶ En lecture'} : ${d.playing.title}` : d.background ? 'En ligne, application en arrière-plan' : 'Connecté, rien en lecture'}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {online.some((d) => d.playing) && <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Choisir un appareil qui lit déjà quelque chose remplace sa lecture en cours.</p>}
                </>
              )}
              {step === 'confirm' && ask && (
                <>
                  <h3 style={{ margin: 0 }}>⚠️ Envoyer quand même ?</h3>
                  <p style={{ margin: 0 }}>{backgroundWarning(ask.device) ?? `« ${deviceLabel(ask.device)} » est prêt.`}</p>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" disabled={busy} onClick={() => launch(ask.device, ask.index, true)}>Envoyer quand même</button>
                    <button type="button" className="secondary" onClick={close}>Annuler</button>
                  </div>
                </>
              )}
              {step === 'sent' && (
                <>
                  <h3 style={{ margin: 0 }}>▶ Lancement sur « {sentTo ? deviceLabel(sentTo) : ''} »…</h3>
                  <p className="muted" style={{ margin: 0 }}>La lecture démarre sur l'appareil dans quelques secondes (jusqu'à 12 s). Tu pourras la piloter (pause, avance, volume) depuis ton appareil ou depuis <Link to="/appareils" onClick={close}>Mon espace Seeduction TV</Link>.</p>
                  <button type="button" onClick={close}>OK</button>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Ce qu'est Seeduction TV et qui peut en profiter : affiché à qui n'y a pas accès ou n'a pas encore installé l'application. */
export function About({ eligible, installed, onClose }: { eligible: boolean; installed: boolean; onClose?: () => void }) {
  return (
    <>
      <h3 style={{ margin: 0 }}>📺 Seeduction TV</h3>
      <p style={{ margin: 0 }}>
        Seeduction TV est le <strong>service de vidéo à la demande (VOD) de Seeduction</strong>, basé sur le protocole <strong>BitTorrent</strong> : les films et les séries du site se lisent directement depuis les membres qui les partagent, sur ton téléphone, ta tablette ou ta télé Android, sans rien attendre ni télécharger à la main.
      </p>
      <ul className="muted" style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 4, fontSize: 13.5 }}>
        <li>Le contrôle se fait <strong>sur l'appareil</strong> et <strong>depuis le site</strong> : on lance un titre d'ici, il démarre sur l'appareil de son choix.</li>
        <li><strong>Aucun ratio à gérer</strong> pour celui qui regarde.</li>
        <li>Réservé aux membres <strong>Donateurs (VIP)</strong>, et <strong>ouvert à tous lors de certains événements</strong>. Les membres fondateurs, les uploaders et l'équipe y ont aussi accès.</li>
      </ul>
      {eligible
        ? <p style={{ margin: 0 }}>Tu y as accès. {installed ? '' : "Il ne reste qu'à installer l'application et à t'y connecter : l'appareil apparaîtra ici dès son ouverture."}</p>
        : <p style={{ margin: 0 }}>Tu n'y as pas accès pour l'instant : un don ({'VIP'}) ouvre l'accès tant qu'il est actif, et pendant les événements où l'équipe l'ouvre à tous, il est offert à tout le monde.</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Link to="/application" className="download-btn" style={{ textDecoration: 'none' }} onClick={onClose}>{eligible ? "Installer l'application" : 'Découvrir Seeduction TV'}</Link>
        {!eligible && <Link to="/soutenir" className="secondary" onClick={onClose} style={{ padding: '8px 14px', border: '1px solid var(--border)', borderRadius: 6, textDecoration: 'none' }}>Soutenir le site</Link>}
      </div>
    </>
  );
}

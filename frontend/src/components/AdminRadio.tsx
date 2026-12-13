import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';

interface Station {
  id: string; manual: boolean; name: string; url: string; logo: string | null; homepage: string | null; countryCode: string | null; province: string | null; city: string | null;
  languages: string[]; genres: string[]; codec: string | null; bitrate: number; band: 'fm' | 'am' | 'web'; frequency: number | null; callSign: string | null;
  hidden: boolean; offline: boolean; locked: string[];
}
interface Status {
  running: { scope: string; step: string; startedAt: string } | null;
  last: { finishedAt: string; scope: string; added: number; updated: number; offline: number; official: boolean; error: string | null } | null;
  total: number; visible: number; hidden: number; offline: number; manual: number; edited: number;
  bands: Record<string, number>; countries: { code: string; count: number }[]; provinces: { code: string; name: string }[]; genres: string[];
}

const BAND = { fm: 'FM', am: 'AM', web: 'Internet' } as const;
const regions = new Intl.DisplayNames(['fr'], { type: 'region' });
const countryName = (code: string) => { try { return regions.of(code) ?? code; } catch { return code; } };
const n = (x: number) => x.toLocaleString('fr-CA');
const when = (iso: string) => new Date(iso).toLocaleString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const errorOf = (e: any) => e.response?.data?.message ?? 'Erreur';

/** Les champs modifiables d'une fiche, tels que saisis. */
const formOf = (s?: Station) => ({
  name: s?.name ?? '', url: s?.url ?? '', logo: s?.logo ?? '', homepage: s?.homepage ?? '', countryCode: s?.countryCode ?? '', province: s?.province ?? '', city: s?.city ?? '',
  band: s?.band ?? 'web', frequency: s?.frequency?.toString() ?? '', callSign: s?.callSign ?? '', languages: s?.languages.join(', ') ?? '', genres: s?.genres ?? [],
  codec: s?.codec ?? '', bitrate: String(s?.bitrate ?? 0), hidden: s?.hidden ?? false,
});
type Form = ReturnType<typeof formOf>;

const FIELDS: [keyof Form, string, string?][] = [
  ['name', 'Nom'], ['url', 'Adresse du flux'], ['logo', 'Logo (adresse https)'], ['homepage', 'Site web'], ['countryCode', 'Pays (2 lettres)', 'CA'], ['province', 'Province ou région', 'QC au Canada'],
  ['city', 'Ville'], ['frequency', 'Fréquence', '96,9 ou 800'], ['callSign', 'Indicatif', 'CKOI-FM'], ['languages', 'Langues', 'fr, en'], ['codec', 'Format', 'MP3'], ['bitrate', 'Débit (kbit/s)'],
];

function Logo({ s }: { s: Station }) {
  const [broken, setBroken] = useState(false);
  const box = { width: 44, height: 44, flex: 'none', borderRadius: 4, background: 'var(--bg-panel-raised)', display: 'grid', placeItems: 'center', fontWeight: 700, objectFit: 'contain' } as const;
  if (s.logo && !broken) return <img src={s.logo} alt="" loading="lazy" referrerPolicy="no-referrer" style={box} onError={() => setBroken(true)} />;
  return <span style={box}>{s.name.slice(0, 2).toUpperCase()}</span>;
}

function Editor({ station, status, onSaved, onClose }: { station?: Station; status: Status; onSaved: (message: string) => void; onClose: () => void }) {
  const [form, setForm] = useState<Form>(() => formOf(station));
  const [err, setErr] = useState('');
  const run = async (fn: () => Promise<unknown>, message: string) => { setErr(''); try { await fn(); onSaved(message); } catch (e: any) { setErr(errorOf(e)); } };
  // Une station existante : on n'envoie que ce qui a changé, pour ne « verrouiller » que ces champs.
  const changed = () => Object.fromEntries(Object.entries(form).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(formOf(station)[k as keyof Form])));
  return (
    <div style={{ display: 'grid', gap: 10, padding: '10px 0', flexBasis: '100%' }}>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
        {FIELDS.map(([key, label, hint]) => (
          <label key={key} style={{ display: 'grid', gap: 3, fontSize: 13 }}>
            <span>{label}{station?.locked.includes(key) && <span className="muted" title="Corrigé à la main : les mises à jour n'y touchent plus"> ✎ corrigé</span>}</span>
            <input value={form[key] as string} placeholder={hint} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
          </label>
        ))}
        <label style={{ display: 'grid', gap: 3, fontSize: 13 }}>Bande
          <select value={form.band} onChange={(e) => setForm({ ...form, band: e.target.value as Form['band'] })}>
            <option value="fm">FM</option><option value="am">AM</option><option value="web">Internet (ou fréquence inconnue)</option>
          </select>
        </label>
      </div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', fontSize: 13 }}>
        <span>Genres (4 au plus) :</span>
        {status.genres.map((g) => (
          <label key={g} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input type="checkbox" checked={form.genres.includes(g)} onChange={(e) => setForm({ ...form, genres: e.target.checked ? [...form.genres, g].slice(-4) : form.genres.filter((x) => x !== g) })} /> {g}
          </label>
        ))}
      </div>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={form.hidden} onChange={(e) => setForm({ ...form, hidden: e.target.checked })} /> Cachée dans Seeduction TV</label>
      {err && <div style={{ color: 'var(--danger)' }}>{err}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => run(() => (station ? api.patch(`/radio/admin/stations/${station.id}`, changed()) : api.post('/radio/admin/stations', form)), station ? '✓ Fiche enregistrée' : '✓ Station ajoutée')}>Enregistrer</button>
        <button type="button" className="secondary" onClick={onClose}>Fermer</button>
        {!!station?.locked.length && !station.manual && <button type="button" className="secondary" onClick={() => run(() => api.post(`/radio/admin/stations/${station.id}/reset`, {}), '✓ Fiche d’origine remise')}>Revenir à la fiche d'origine</button>}
        {station?.manual && <button type="button" className="danger" onClick={() => window.confirm(`Effacer définitivement « ${station.name} » ?`) && run(() => api.delete(`/radio/admin/stations/${station.id}`), '✓ Station effacée')}>Effacer</button>}
      </div>
    </div>
  );
}

/** Admin > Radio : mettre à jour la liste des stations (tout, une section ou une station) et corriger les fiches. */
export default function AdminRadio() {
  const [status, setStatus] = useState<Status | null>(null);
  const [list, setList] = useState<{ items: Station[]; count: number; pageSize: number } | null>(null);
  const [filters, setFilters] = useState({ q: '', country: 'CA', province: 'QC', band: '', genre: '', state: '' });
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<'country' | 'province' | 'genre' | 'frequencies'>('province');
  const [value, setValue] = useState('QC');
  const [open, setOpen] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadStatus = useCallback(() => api.get('/radio/admin/status').then((r) => setStatus(r.data)).catch(() => setErr('Chargement impossible')), []);
  const loadList = useCallback(() => api.get('/radio/admin/stations', { params: { ...filters, page } }).then((r) => setList(r.data)).catch(() => setErr('Chargement impossible')), [filters, page]);
  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => { const t = setTimeout(loadList, 250); return () => clearTimeout(t); }, [loadList]);
  // Pendant une mise à jour, on suit son avancement ; à la fin, la liste est relue.
  const busy = !!status?.running;
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(loadStatus, 3000);
    return () => { clearInterval(t); void loadList(); };
  }, [busy, loadStatus, loadList]);

  const refresh = () => { void loadStatus(); void loadList(); };
  async function sync(body: { kind: string; value?: string }) {
    setMsg(''); setErr('');
    try {
      const r = (await api.post('/radio/admin/sync', body)).data;
      if (r.result) setMsg(r.result.error ? `✗ ${r.result.error}` : r.result.offline ? '✓ La station ne répond plus : elle est mise de côté.' : r.result.updated ? '✓ Station mise à jour' : '✓ Rien n’a changé pour cette station');
      else setMsg('✓ Mise à jour lancée');
      refresh();
    } catch (e: any) { setErr(errorOf(e)); }
  }
  const change = (patch: Partial<typeof filters>) => { setFilters({ ...filters, ...patch }); setPage(1); setOpen(null); };
  const toggle = async (s: Station) => { try { await api.patch(`/radio/admin/stations/${s.id}`, { hidden: !s.hidden }); refresh(); } catch (e: any) { setErr(errorOf(e)); } };

  if (!status) return err ? <p style={{ color: 'var(--danger)' }}>{err}</p> : <p className="muted">Chargement…</p>;
  const choices: [string, string][] = kind === 'country' ? status.countries.map((c) => [c.code, `${countryName(c.code)} (${n(c.count)})`])
    : kind === 'province' ? status.provinces.map((p) => [p.code, p.name])
    : kind === 'genre' ? status.genres.map((g) => [g, g]) : [];
  const chosen = choices.some(([v]) => v === value) ? value : choices[0]?.[0] ?? '';
  const pages = list ? Math.max(1, Math.ceil(list.count / list.pageSize)) : 1;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <h2 style={{ margin: 0 }}>📻 Radios de Seeduction TV</h2>
        <p className="muted" style={{ margin: 0 }}>La liste vient de la base communautaire Radio Browser ; au Canada, les fréquences viennent de la base officielle du gouvernement. Elle se met à jour chaque lundi à 3 h. Ce que tu corriges à la main n'est jamais écrasé.</p>
        {status.total === 0 ? <p style={{ margin: 0, fontWeight: 700 }}>La liste est vide : lance la première mise à jour avec « Tout mettre à jour » (quelques minutes).</p> : (
          <div>{n(status.visible)} stations offertes aux membres · FM {n(status.bands.fm ?? 0)} · AM {n(status.bands.am ?? 0)} · Internet {n(status.bands.web ?? 0)}
            <div className="muted">{n(status.offline)} en panne ou retirées · {n(status.hidden)} cachées · {n(status.edited)} corrigées · {n(status.manual)} ajoutées à la main</div>
          </div>
        )}
        {status.running ? <div style={{ color: 'var(--gold-bright)' }}>⏳ Mise à jour en cours ({status.running.scope}) : {status.running.step}…</div>
          : status.last && <div className="muted">Dernière mise à jour ({status.last.scope}) : {when(status.last.finishedAt)} · {status.last.error
            ? <span style={{ color: 'var(--danger)' }}>✗ {status.last.error}</span>
            : `${n(status.last.added)} ajoutées, ${n(status.last.updated)} modifiées, ${n(status.last.offline)} mises de côté`}</div>}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" disabled={busy} onClick={() => sync({ kind: 'all' })}>Tout mettre à jour</button>
          <span className="muted">ou seulement :</span>
          <select value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); setValue(''); }}>
            <option value="province">Une province</option><option value="country">Un pays</option><option value="genre">Un genre</option><option value="frequencies">Les fréquences officielles</option>
          </select>
          {kind !== 'frequencies' && <select value={chosen} onChange={(e) => setValue(e.target.value)}>{choices.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>}
          <button type="button" className="secondary" disabled={busy || (kind !== 'frequencies' && !chosen)} onClick={() => sync(kind === 'frequencies' ? { kind } : { kind, value: chosen })}>Mettre à jour cette section</button>
        </div>
        {(msg || err) && <div style={{ color: err || msg.startsWith('✗') ? 'var(--danger)' : 'var(--success)' }}>{err || msg}</div>}
      </div>

      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input placeholder="Nom, ville, indicatif, fréquence…" value={filters.q} onChange={(e) => change({ q: e.target.value })} style={{ flex: 1, minWidth: 220 }} />
          <select value={filters.country} onChange={(e) => change({ country: e.target.value, province: '' })}>
            <option value="">Tous les pays</option>
            {status.countries.map((c) => <option key={c.code} value={c.code}>{countryName(c.code)}</option>)}
            {filters.country && !status.countries.some((c) => c.code === filters.country) && <option value={filters.country}>{countryName(filters.country)}</option>}
          </select>
          {filters.country === 'CA' && <select value={filters.province} onChange={(e) => change({ province: e.target.value })}><option value="">Toutes les provinces</option>{status.provinces.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select>}
          <select value={filters.band} onChange={(e) => change({ band: e.target.value })}><option value="">FM, AM et Internet</option><option value="fm">FM</option><option value="am">AM</option><option value="web">Internet</option></select>
          <select value={filters.genre} onChange={(e) => change({ genre: e.target.value })}><option value="">Tous les genres</option>{status.genres.map((g) => <option key={g} value={g}>{g}</option>)}</select>
          <select value={filters.state} onChange={(e) => change({ state: e.target.value })}><option value="">Tous les états</option><option value="offline">En panne</option><option value="hidden">Cachées</option><option value="edited">Corrigées</option><option value="manual">Ajoutées à la main</option></select>
          <button type="button" className="secondary" onClick={() => setOpen(open === 'new' ? null : 'new')}>+ Ajouter une station</button>
        </div>
        {open === 'new' && <Editor status={status} onClose={() => setOpen(null)} onSaved={(m) => { setMsg(m); setOpen(null); refresh(); }} />}
        {list && <div className="muted">{n(list.count)} station{list.count > 1 ? 's' : ''}</div>}
        {list?.items.map((s) => (
          <div key={s.id} className="row" style={{ gap: 10, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 8, opacity: s.hidden || s.offline ? 0.6 : 1 }}>
            <Logo key={s.logo ?? ''} s={s} />
            <div style={{ flex: 1, minWidth: 200 }}>
              <strong>{s.name}</strong>{s.hidden && <span className="muted"> · cachée</span>}{s.offline && <span className="muted"> · en panne</span>}{s.locked.length > 0 && <span className="muted"> · ✎ corrigée</span>}
              <div className="muted">
                {[s.frequency ? `${BAND[s.band]} ${s.frequency.toLocaleString('fr-CA')}` : BAND[s.band], s.callSign, s.city, s.province, s.countryCode && countryName(s.countryCode), s.genres.join(', '), s.bitrate ? `${s.bitrate} kbit/s` : ''].filter(Boolean).join(' · ')}
              </div>
            </div>
            <button type="button" className="secondary" onClick={() => setPlaying(playing === s.id ? null : s.id)}>{playing === s.id ? '■ Arrêter' : '▶ Écouter'}</button>
            <button type="button" className="secondary" onClick={() => setOpen(open === s.id ? null : s.id)}>Modifier</button>
            {!s.manual && <button type="button" className="secondary" disabled={busy} title="Relire cette station dans la base" onClick={() => sync({ kind: 'station', value: s.id })}>↻</button>}
            <button type="button" className="secondary" onClick={() => toggle(s)}>{s.hidden ? 'Montrer' : 'Cacher'}</button>
            {playing === s.id && (s.url.startsWith('https:')
              ? <audio controls autoPlay src={s.url} style={{ flexBasis: '100%' }} />
              : <div className="muted" style={{ flexBasis: '100%' }}>Ce flux est en « http » : le navigateur ne le joue pas sur le site (Seeduction TV, oui). Adresse : {s.url}</div>)}
            {open === s.id && <Editor status={status} station={s} onClose={() => setOpen(null)} onSaved={(m) => { setMsg(m); setOpen(null); refresh(); }} />}
          </div>
        ))}
        {pages > 1 && (
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Précédent</button>
            <span className="muted">Page {page} de {n(pages)}</span>
            <button type="button" className="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Suivant →</button>
          </div>
        )}
      </div>
    </div>
  );
}

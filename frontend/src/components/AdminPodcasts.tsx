import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';

interface Show {
  id: string; piId: number | null; feedUrl: string; title: string; author: string | null; description: string | null; image: string | null; link: string | null; language: string | null;
  categories: string[]; video: boolean; quebec: boolean; quebecWhy: string | null; episodeCount: number; lastEpisodeAt: string | null; trusted: boolean; manual: boolean;
  hidden: boolean; offline: boolean; locked: string[];
}
interface Status {
  configured: boolean; running: { job: string; step: string; startedAt: string } | null; list?: { done: boolean; next: number; total: number };
  last: { finishedAt: string; job: string; added: number; episodes: number; offline: number; checked: number; error: string | null } | null;
  total: number; quebec: number; hidden: number; offline: number; manual: number; guesses: number; waiting: number; episodes: number; categories: string[];
}
interface Found { piId: number; title: string; author: string | null; image: string | null; language: string | null; episodeCount: number }

const WHY: Record<string, string> = { producteur: 'producteur connu', hebergeur: 'hébergé au Québec', indice: 'à confirmer', liste: 'liste d’ici', equipe: 'confirmé par l’équipe' };
const n = (x: number) => x.toLocaleString('fr-CA');
const when = (iso: string) => new Date(iso).toLocaleString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' });
const errorOf = (e: any) => e.response?.data?.message ?? 'Erreur';

function Cover({ src, title }: { src: string | null; title: string }) {
  const [broken, setBroken] = useState(false);
  const box = { width: 52, height: 52, flex: 'none', borderRadius: 4, background: 'var(--bg-panel-raised)', display: 'grid', placeItems: 'center', fontWeight: 700, objectFit: 'cover' } as const;
  if (src && !broken) return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" style={box} onError={() => setBroken(true)} />;
  return <span style={box}>{title.slice(0, 2).toUpperCase()}</span>;
}

/** La clé est saisie ici par la personne qui l'a ; le serveur la garde chiffrée et ne la renvoie jamais. */
function KeyForm({ configured, onSaved }: { configured: boolean; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setBusy(true);
    try { await api.put('/podcasts/admin/key', { key, secret }); setKey(''); setSecret(''); setOpen(false); onSaved(); }
    catch (x: any) { setErr(errorOf(x)); }
    finally { setBusy(false); }
  }
  if (configured && !open) {
    return <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><span style={{ color: 'var(--success)' }}>✓ Clé Podcast Index enregistrée</span><button type="button" className="secondary" onClick={() => setOpen(true)}>Changer la clé</button></div>;
  }
  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
      <strong>Ta clé Podcast Index</strong>
      <span className="muted">La clé et le secret reçus de <a href="https://api.podcastindex.org/" target="_blank" rel="noreferrer">api.podcastindex.org</a>. Ils sont gardés chiffrés sur le serveur et ne sont plus jamais affichés.</span>
      <input type="password" autoComplete="new-password" placeholder="Clé (API Key)" value={key} onChange={(e) => setKey(e.target.value)} />
      <input type="password" autoComplete="new-password" placeholder="Secret (API Secret)" value={secret} onChange={(e) => setSecret(e.target.value)} />
      {err && <div style={{ color: 'var(--danger)' }}>{err}</div>}
      <div className="row" style={{ gap: 8 }}>
        <button type="submit" disabled={busy || !key || !secret}>{busy ? 'Vérification…' : 'Enregistrer'}</button>
        {configured && <button type="button" className="secondary" onClick={() => setOpen(false)}>Annuler</button>}
      </div>
    </form>
  );
}

const formOf = (s: Show) => ({
  title: s.title, author: s.author ?? '', description: s.description ?? '', image: s.image ?? '', link: s.link ?? '', feedUrl: s.feedUrl, language: s.language ?? '',
  categories: s.categories, quebec: s.quebec, trusted: s.trusted, hidden: s.hidden,
});
type Form = ReturnType<typeof formOf>;

const FIELDS: [keyof Form, string][] = [['title', 'Titre'], ['author', 'Producteur'], ['feedUrl', 'Adresse du flux (RSS)'], ['image', 'Pochette (adresse https)'], ['link', 'Site web'], ['language', 'Langue (fr, fr-ca, en…)']];

function Editor({ show, categories, onSaved, onClose }: { show: Show; categories: string[]; onSaved: (message: string) => void; onClose: () => void }) {
  const [form, setForm] = useState<Form>(() => formOf(show));
  const [err, setErr] = useState('');
  const run = async (fn: () => Promise<unknown>, message: string) => { setErr(''); try { await fn(); onSaved(message); } catch (e: any) { setErr(errorOf(e)); } };
  // On n'envoie que ce qui a changé, pour ne « verrouiller » que ces champs ; « d'ici » part toujours : enregistrer la fiche le confirme.
  const changed = () => Object.fromEntries(Object.entries(form).filter(([k, v]) => k === 'quebec' || JSON.stringify(v) !== JSON.stringify(formOf(show)[k as keyof Form])));
  const mark = (k: string) => show.locked.includes(k) && <span className="muted" title="Corrigé à la main : les mises à jour n'y touchent plus"> ✎ corrigé</span>;
  const check = (k: 'quebec' | 'trusted' | 'hidden', label: string) => (
    <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} /> {label}</label>
  );
  return (
    <div style={{ display: 'grid', gap: 10, padding: '10px 0', flexBasis: '100%' }}>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
        {FIELDS.map(([key, label]) => (
          <label key={key} style={{ display: 'grid', gap: 3, fontSize: 13 }}>
            <span>{label}{mark(key)}</span>
            <input value={form[key] as string} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
          </label>
        ))}
      </div>
      <label style={{ display: 'grid', gap: 3, fontSize: 13 }}><span>Description{mark('description')}</span>
        <textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </label>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', fontSize: 13 }}>
        <span>Catégories (4 au plus) :</span>
        {categories.map((c) => (
          <label key={c} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input type="checkbox" checked={form.categories.includes(c)} onChange={(e) => setForm({ ...form, categories: e.target.checked ? [...form.categories, c].slice(-4) : form.categories.filter((x) => x !== c) })} /> {c}
          </label>
        ))}
      </div>
      {check('quebec', 'Balado d’ici (Québec)')}
      {check('trusted', 'Lire son flux directement, même chez un hébergeur inconnu (seulement si tu lui fais confiance)')}
      {check('hidden', 'Caché dans Seeduction TV')}
      {err && <div style={{ color: 'var(--danger)' }}>{err}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => run(() => api.patch(`/podcasts/admin/shows/${show.id}`, changed()), '✓ Fiche enregistrée')}>Enregistrer</button>
        <button type="button" className="secondary" onClick={onClose}>Fermer</button>
        {show.manual && <button type="button" className="danger" onClick={() => window.confirm(`Effacer définitivement « ${show.title} » et ses épisodes ?`) && run(() => api.delete(`/podcasts/admin/shows/${show.id}`), '✓ Balado effacé')}>Effacer</button>}
      </div>
    </div>
  );
}

/** Ajouter un balado : par l'adresse de son flux, ou en le cherchant dans Podcast Index. */
function AddShow({ canSearch, onAdded }: { canSearch: boolean; onAdded: (message: string) => void }) {
  const [feedUrl, setFeedUrl] = useState('');
  const [quebec, setQuebec] = useState(true);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (fn: () => Promise<void>) => { setErr(''); setBusy(true); try { await fn(); } catch (e: any) { setErr(errorOf(e)); } finally { setBusy(false); } };
  const byFeed = () => run(async () => {
    const r = (await api.post('/podcasts/admin/shows', { feedUrl, quebec })).data;
    setFeedUrl(''); onAdded(`✓ « ${r.title} » ajouté (${r.episodes} épisodes)`);
  });
  const search = () => run(async () => setFound((await api.get('/podcasts/admin/find', { params: { q } })).data.items));
  const add = (f: Found) => run(async () => {
    const { id } = (await api.post('/podcasts/admin/open', { piId: f.piId })).data;
    if (quebec) await api.patch(`/podcasts/admin/shows/${id}`, { quebec: true });
    await api.post('/podcasts/admin/sync', { kind: 'one', value: id });
    onAdded(`✓ « ${f.title} » ajouté`);
  });
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input placeholder="Adresse d’un flux RSS" value={feedUrl} onChange={(e) => setFeedUrl(e.target.value)} style={{ flex: 1, minWidth: 240 }} />
        <button type="button" disabled={busy || !feedUrl.trim()} onClick={byFeed}>Ajouter ce flux</button>
        <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={quebec} onChange={(e) => setQuebec(e.target.checked)} /> balado d’ici</label>
      </div>
      {canSearch && (
        <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <input placeholder="Ou chercher par nom dans Podcast Index…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 240 }} />
          <button type="submit" className="secondary" disabled={busy || q.trim().length < 2}>Chercher</button>
          {found && <button type="button" className="secondary" onClick={() => setFound(null)}>Fermer les résultats</button>}
        </form>
      )}
      {err && <div style={{ color: 'var(--danger)' }}>{err}</div>}
      {found && (found.length === 0 ? <div className="muted">Rien trouvé.</div> : (
        <div style={{ display: 'grid', gap: 6, maxHeight: 360, overflowY: 'auto' }}>
          {found.map((f) => (
            <div key={f.piId} className="row" style={{ gap: 10, alignItems: 'center' }}>
              <Cover src={f.image} title={f.title} />
              <div style={{ flex: 1, minWidth: 0 }}><strong>{f.title}</strong><div className="muted">{[f.author, f.language, `${n(f.episodeCount)} épisodes`].filter(Boolean).join(' · ')}</div></div>
              <button type="button" className="secondary" disabled={busy} onClick={() => add(f)}>Ajouter</button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Les noms que le site cherche à coup sûr : le repérage automatique ne devine pas qu'un créateur indépendant est d'ici. */
function CreatorList({ busy, onSaved }: { busy: boolean; onSaved: (message: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { api.get('/podcasts/admin/list').then((r) => { setText(r.data.text); setSaved(r.data.text); }).catch(() => setErr('Chargement impossible')); }, []);
  async function save() {
    setErr('');
    try {
      const r = (await api.put('/podcasts/admin/list', { text })).data;
      setSaved(text ?? '');
      onSaved(r.running ? `✓ Liste enregistrée, recherche des ${n(r.entries)} noms lancée` : '✓ Liste enregistrée ; elle sera cherchée après la mise à jour en cours');
    } catch (e: any) { setErr(errorOf(e)); }
  }
  return (
    <details>
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Créateurs et balados d’ici</summary>
      <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
        <span className="muted">Un nom par ligne : un créateur (« Victoria Charlton ») ou un balado avec son créateur (« Détours | CANADALAND »). Le site les cherche dans Podcast Index et chez Apple, les ajoute et les marque « d’ici ». Les lignes qui commencent par # sont des notes.</span>
        {text == null ? <span className="muted">{err || 'Chargement…'}</span> : <textarea rows={16} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />}
        {text != null && err && <div style={{ color: 'var(--danger)' }}>{err}</div>}
        <div className="row" style={{ gap: 8 }}>
          <button type="button" disabled={busy || text == null || text === saved} onClick={save}>Enregistrer et chercher</button>
        </div>
      </div>
    </details>
  );
}

/** Admin > Balados : la clé, les mises à jour et les fiches du répertoire. */
export default function AdminPodcasts() {
  const [status, setStatus] = useState<Status | null>(null);
  const [list, setList] = useState<{ items: Show[]; count: number; pageSize: number } | null>(null);
  const [filters, setFilters] = useState({ q: '', view: 'qc', state: '', category: '', kind: '' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadStatus = useCallback(() => api.get('/podcasts/admin/status').then((r) => setStatus(r.data)).catch(() => setErr('Chargement impossible')), []);
  const loadList = useCallback(() => api.get('/podcasts/admin/shows', { params: { ...filters, page } }).then((r) => setList(r.data)).catch(() => setErr('Chargement impossible')), [filters, page]);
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
  const done = (message: string) => { setErr(''); setMsg(message); setOpen(null); refresh(); };
  async function sync(body: { kind: string; value?: string }) {
    setMsg(''); setErr('');
    try {
      const r = (await api.post('/podcasts/admin/sync', body)).data;
      if (r.result) setMsg(r.result.error ? `✗ ${r.result.error}` : r.result.episodes ? `✓ ${n(r.result.episodes)} nouveaux épisodes` : '✓ Balado vérifié, rien de neuf');
      else setMsg('✓ Mise à jour lancée');
      refresh();
    } catch (e: any) { setErr(errorOf(e)); }
  }
  const change = (patch: Partial<typeof filters>) => { setFilters({ ...filters, ...patch }); setPage(1); setOpen(null); };
  const patch = async (s: Show, body: Record<string, unknown>) => { try { await api.patch(`/podcasts/admin/shows/${s.id}`, body); refresh(); } catch (e: any) { setErr(errorOf(e)); } };

  if (!status) return err ? <p style={{ color: 'var(--danger)' }}>{err}</p> : <p className="muted">Chargement…</p>;
  const pages = list ? Math.max(1, Math.ceil(list.count / list.pageSize)) : 1;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <h2 style={{ margin: 0 }}>🎙️ Balados de Seeduction TV</h2>
        <p className="muted" style={{ margin: 0 }}>Le répertoire garde les balados d’ici, les favoris des membres et ce que tu ajoutes. Les nouveaux épisodes et les liens sont vérifiés chaque nuit à 3 h 30 ; le lundi, on cherche aussi de nouveaux balados québécois dans Podcast Index, dans le répertoire d’Apple et chez BaladoQuébec, et les palmarès (Apple par pays et genre, tendances en français de Podcast Index) sont relus. Ce que tu corriges à la main n’est jamais écrasé.</p>
        <KeyForm configured={status.configured} onSaved={() => done('✓ Clé enregistrée')} />
        {status.total === 0 ? <p style={{ margin: 0, fontWeight: 700 }}>Le répertoire est vide : {status.configured ? 'lance « Chercher de nouveaux balados québécois » (cela peut être long la première fois).' : 'saisis d’abord ta clé.'}</p> : (
          <div>{n(status.total)} balados, dont {n(status.quebec)} d’ici · {n(status.episodes)} épisodes
            <div className="muted">{n(status.guesses)} « d’ici » à confirmer · {n(status.offline)} dont le lien ne répond plus · {n(status.waiting)} sans épisodes · {n(status.hidden)} cachés · {n(status.manual)} ajoutés par leur adresse</div>
          </div>
        )}
        {status.running ? <div style={{ color: 'var(--gold-bright)' }}>⏳ Mise à jour en cours ({status.running.job}) : {status.running.step}…</div>
          : status.last && <div className="muted">Dernière mise à jour ({status.last.job}) : {when(status.last.finishedAt)} · {status.last.error
            ? <span style={{ color: 'var(--danger)' }}>✗ {status.last.error}</span>
            : `${n(status.last.added)} balados ajoutés, ${n(status.last.episodes)} nouveaux épisodes, ${n(status.last.offline)} mis de côté`}</div>}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" disabled={busy || !status.configured} onClick={() => sync({ kind: 'discover' })}>Chercher de nouveaux balados québécois</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => sync({ kind: 'list' })}>
            {status.list && !status.list.done && status.list.next > 0 ? `Reprendre la liste d’ici (ligne ${n(status.list.next + 1)} sur ${n(status.list.total)})` : 'Chercher la liste d’ici'}
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={() => sync({ kind: 'baladoquebec' })}>Importer depuis BaladoQuébec</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => sync({ kind: 'charts' })}>Relire les palmarès</button>
          <button type="button" className="secondary" disabled={busy || !status.total} onClick={() => sync({ kind: 'refresh' })}>Vérifier tous les épisodes et les liens</button>
        </div>
        {(msg || err) && <div style={{ color: err || msg.startsWith('✗') ? 'var(--danger)' : 'var(--success)' }}>{err || msg}</div>}
      </div>

      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <h3 style={{ margin: 0 }}>Ajouter un balado</h3>
        <AddShow canSearch={status.configured} onAdded={done} />
        <CreatorList busy={busy} onSaved={done} />
      </div>

      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input placeholder="Titre, producteur, catégorie…" value={filters.q} onChange={(e) => change({ q: e.target.value })} style={{ flex: 1, minWidth: 220 }} />
          <select value={filters.view} onChange={(e) => change({ view: e.target.value })}><option value="qc">D’ici</option><option value="">Tout le répertoire</option></select>
          <select value={filters.category} onChange={(e) => change({ category: e.target.value })}><option value="">Toutes les catégories</option>{status.categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <select value={filters.kind} onChange={(e) => change({ kind: e.target.value })}><option value="">Audio et vidéo</option><option value="audio">Audio</option><option value="video">Vidéo</option></select>
          <select value={filters.state} onChange={(e) => change({ state: e.target.value, view: e.target.value === 'other' ? '' : filters.view })}><option value="">Tous les états</option><option value="guess">« D’ici » à confirmer</option><option value="other">Pas d’ici</option><option value="offline">Lien mort</option><option value="empty">Sans épisodes (à approuver)</option><option value="hidden">Cachés</option><option value="manual">Ajoutés par leur adresse</option></select>
        </div>
        {list && <div className="muted">{n(list.count)} balado{list.count > 1 ? 's' : ''}</div>}
        {list?.items.map((s) => (
          <div key={s.id} className="row" style={{ gap: 10, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 8, opacity: s.hidden || s.offline ? 0.6 : 1 }}>
            <Cover key={s.image ?? ''} src={s.image} title={s.title} />
            <div style={{ flex: 1, minWidth: 200 }}>
              <strong>{s.title}</strong>{s.hidden && <span className="muted"> · caché</span>}{s.offline && <span className="muted"> · lien mort</span>}{s.locked.length > 0 && <span className="muted"> · ✎ corrigé</span>}
              <div className="muted">
                {[s.author, s.quebec ? `d’ici (${WHY[s.quebecWhy ?? ''] ?? 'oui'})` : '', s.language, s.video ? 'vidéo' : '', s.categories.join(', '), `${n(s.episodeCount)} épisodes`, s.lastEpisodeAt ? `dernier le ${day(s.lastEpisodeAt)}` : ''].filter(Boolean).join(' · ')}
              </div>
            </div>
            {s.quebecWhy === 'indice' && <button type="button" className="secondary" onClick={() => patch(s, { quebec: true })}>✓ D’ici</button>}
            {s.quebecWhy === 'indice' && <button type="button" className="secondary" onClick={() => patch(s, { quebec: false })}>Pas d’ici</button>}
            <button type="button" className="secondary" onClick={() => setOpen(open === s.id ? null : s.id)}>Modifier</button>
            <button type="button" className="secondary" disabled={busy} title="Relire ce balado maintenant" onClick={() => sync({ kind: 'one', value: s.id })}>↻</button>
            <button type="button" className="secondary" onClick={() => patch(s, { hidden: !s.hidden })}>{s.hidden ? 'Montrer' : 'Cacher'}</button>
            {open === s.id && <Editor categories={status.categories} show={s} onClose={() => setOpen(null)} onSaved={done} />}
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

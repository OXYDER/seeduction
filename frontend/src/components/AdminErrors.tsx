import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { timeAgo } from '../lib/time';
import Loading from './Loading';

type Category = 'api' | 'sql' | 'serveur' | 'tache' | 'site';
interface Row {
  fingerprint: string; category: Category; level: 'error' | 'warn'; message: string; context: string | null; route: string | null; method: string | null;
  status: number | null; code: string | null; count: number; firstAt: string; lastAt: string; resolved: boolean;
  stack?: string | null; userId?: string | null; userAgent?: string | null;
}
interface Result { items: Row[]; summary: Record<Category, { kinds: number; total: number }>; degraded: boolean; hours: number }

const CATS: { key: Category; label: string; hint: string; color: string }[] = [
  { key: 'api', label: 'API', hint: 'Une route a répondu une erreur serveur (5xx)', color: '#ff7a59' },
  { key: 'sql', label: 'Base de données', hint: 'Erreurs Prisma / PostgreSQL : connexions épuisées, requête refusée, base injoignable', color: '#b388ff' },
  { key: 'serveur', label: 'Serveur', hint: 'Erreurs et avertissements écrits par les services, arrêts brutaux', color: '#ffb84d' },
  { key: 'tache', label: 'Tâches', hint: 'Une tâche planifiée a échoué', color: '#4dd0e1' },
  { key: 'site', label: 'Site', hint: 'Erreur JavaScript dans le navigateur d\'un visiteur', color: '#6fdc8c' },
];
const catOf = (k: Category) => CATS.find((c) => c.key === k)!;

/** Texte à coller dans une conversation pour faire corriger l'erreur : tout le contexte utile, rien de secret. */
function report(r: Row): string {
  return [
    `Erreur ${catOf(r.category).label}${r.level === 'warn' ? ' (avertissement)' : ''} — vue ${r.count} fois`,
    `Message : ${r.message}`,
    r.context ? `Contexte : ${r.context}` : '',
    r.route ? `Route : ${r.method ?? ''} ${r.route}${r.status ? ` → ${r.status}` : ''}`.replace('  ', ' ') : '',
    r.code ? `Code : ${r.code}` : '',
    `Première fois : ${new Date(r.firstAt).toLocaleString('fr-CA')} · dernière : ${new Date(r.lastAt).toLocaleString('fr-CA')}`,
    r.userAgent ? `Navigateur : ${r.userAgent}` : '',
    r.stack ? `\nPile d'appels :\n${r.stack}` : '',
  ].filter(Boolean).join('\n');
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* repli ci-dessous */ }
  try {
    const t = document.createElement('textarea');
    t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  } catch { return false; }
}

/** Admin > Erreurs : toutes les erreurs du site au même endroit, regroupées, avec leur compteur et de quoi les corriger. */
export default function AdminErrors() {
  const [data, setData] = useState<Result | null>(null);
  const [category, setCategory] = useState<'' | Category>('');
  const [level, setLevel] = useState('');
  const [resolved, setResolved] = useState<'no' | 'yes' | 'all'>('no');
  const [hours, setHours] = useState(24);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => api.get('/admin/errors', { params: { category: category || undefined, level: level || undefined, resolved, hours, q: query || undefined } })
    .then((r) => { setData(r.data); setError(''); })
    .catch((e) => setError(e.response?.data?.message ?? 'Chargement impossible')), [category, level, resolved, hours, query]);

  useEffect(() => { void load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 400); return () => clearTimeout(t); }, [q]);

  const fail = (e: any) => { setMessage(''); setError(e.response?.data?.message ?? 'Erreur'); };
  const ok = (m: string) => { setError(''); setMessage(m); };

  async function toggle(r: Row) {
    if (open === r.fingerprint) { setOpen(null); setDetail(null); return; }
    setOpen(r.fingerprint); setDetail(null);
    try { setDetail((await api.get(`/admin/errors/${r.fingerprint}`)).data); } catch (e) { fail(e); }
  }
  async function resolve(r: Row, value: boolean) {
    try { await api.post(`/admin/errors/${r.fingerprint}/resolve`, { resolved: value }); ok(value ? 'Marquée comme réglée (elle revient si elle se reproduit)' : 'Remise dans les erreurs actives'); setOpen(null); void load(); } catch (e) { fail(e); }
  }
  async function resolveAll() {
    if (!window.confirm(category ? `Marquer toutes les erreurs « ${catOf(category).label} » comme réglées ?` : 'Marquer toutes les erreurs comme réglées ?')) return;
    try { const r = await api.post('/admin/errors/resolve-all', { category: category || undefined }); ok(`${r.data.count} erreur(s) marquée(s) comme réglée(s)`); void load(); } catch (e) { fail(e); }
  }
  async function purge() {
    if (!window.confirm('Supprimer définitivement les erreurs déjà réglées ?')) return;
    try { const r = await api.delete('/admin/errors/resolved'); ok(`${r.data.count} erreur(s) supprimée(s)`); void load(); } catch (e) { fail(e); }
  }
  async function test() {
    try { await api.post('/admin/errors/test'); ok('Erreur de test créée : elle apparaît ici dans quelques secondes'); setTimeout(load, 11_000); } catch (e) { fail(e); }
  }
  async function copy(r: Row) { ok((await copyText(report(r))) ? 'Rapport copié : colle-le dans la conversation' : 'Copie impossible : sélectionne le texte à la main'); }

  if (!data && !error) return <Loading />;
  const total = data ? CATS.reduce((s, c) => s + data.summary[c.key].total, 0) : 0;

  return (
    <div className="grid" style={{ gap: 12 }}>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ margin: 0 }}>🚨 Erreurs du site</h3>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12.5, maxWidth: 680 }}>
              Les erreurs identiques sont regroupées : une ligne par problème, avec le nombre de fois où il s'est produit. Une erreur marquée « réglée » revient toute seule si elle se reproduit. Conservées 30 jours.
            </p>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="secondary" onClick={test} title="Crée une fausse erreur pour vérifier que tout fonctionne">Erreur de test</button>
            <button type="button" className="secondary" onClick={resolveAll}>Tout marquer réglé</button>
            <button type="button" className="secondary" onClick={purge}>Supprimer les réglées</button>
          </div>
        </div>

        {data?.degraded && (
          <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: 'rgba(245,197,66,0.14)', fontSize: 13 }}>
            ⚠ La base de données ne répond pas : ce tableau vient de la mémoire du serveur (depuis son dernier démarrage). Les erreurs seront enregistrées dès que la base répondra.
          </div>
        )}

        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
          <button type="button" className={category === '' ? '' : 'secondary'} onClick={() => setCategory('')}>Tout{data ? ` (${total})` : ''}</button>
          {CATS.map((c) => (
            <button key={c.key} type="button" className={category === c.key ? '' : 'secondary'} title={c.hint} onClick={() => setCategory(c.key)}>
              <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: c.color, marginRight: 6 }} />
              {c.label}{data ? ` (${data.summary[c.key].total})` : ''}
            </button>
          ))}
        </div>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un message, une route, un code…" style={{ flex: '1 1 220px', minWidth: 0 }} />
          <select value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label="Période">
            <option value={1}>Dernière heure</option><option value={24}>24 heures</option><option value={168}>7 jours</option><option value={720}>30 jours</option>
          </select>
          <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Gravité">
            <option value="">Erreurs et avertissements</option><option value="error">Erreurs seulement</option><option value="warn">Avertissements seulement</option>
          </select>
          <select value={resolved} onChange={(e) => setResolved(e.target.value as any)} aria-label="État">
            <option value="no">Non réglées</option><option value="yes">Réglées</option><option value="all">Toutes</option>
          </select>
        </div>
        {message && <p style={{ color: 'var(--ok, #6fdc8c)', margin: '10px 0 0', fontSize: 13 }}>{message}</p>}
        {error && <p style={{ color: 'var(--danger)', margin: '10px 0 0', fontSize: 13 }}>{error}</p>}
      </div>

      <div className="panel" style={{ padding: 0 }}>
        {data && data.items.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>Aucune erreur sur cette période avec ces filtres. 🎉</p>}
        {data?.items.map((r) => {
          const cat = catOf(r.category);
          const isOpen = open === r.fingerprint;
          return (
            <div key={r.fingerprint} style={{ borderTop: '1px solid var(--line, rgba(255,255,255,0.08))', opacity: r.resolved ? 0.6 : 1 }}>
              <button type="button" onClick={() => toggle(r)} aria-expanded={isOpen}
                style={{ all: 'unset', boxSizing: 'border-box', display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr) auto', gap: 10, alignItems: 'center', width: '100%', padding: '10px 14px', cursor: 'pointer' }}>
                <span className="badge" style={{ background: `${cat.color}33`, color: cat.color, whiteSpace: 'nowrap' }}>{r.level === 'warn' ? '⚠ ' : ''}{cat.label}</span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 14 }}>{r.message}</span>
                  <span className="muted" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 }}>
                    {[r.route ? `${r.method ?? ''} ${r.route}`.trim() : null, r.context, r.code, r.resolved ? 'réglée' : null].filter(Boolean).join(' · ') || '—'}
                  </span>
                </span>
                <span style={{ textAlign: 'right', whiteSpace: 'nowrap', fontSize: 12.5 }}>
                  <strong style={{ fontSize: 15 }}>×{r.count}</strong>
                  <span className="muted" style={{ display: 'block' }}>{timeAgo(r.lastAt)}</span>
                </span>
              </button>
              {isOpen && (
                <div style={{ padding: '0 14px 14px', display: 'grid', gap: 8 }}>
                  {!detail ? <Loading /> : (
                    <>
                      <div className="muted" style={{ fontSize: 12.5 }}>
                        Première fois : {new Date(detail.firstAt).toLocaleString('fr-CA')} · dernière : {new Date(detail.lastAt).toLocaleString('fr-CA')}
                        {detail.status ? ` · statut ${detail.status}` : ''}{detail.userId ? ` · membre ${detail.userId}` : ''}
                      </div>
                      {detail.userAgent && <div className="muted" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>Navigateur : {detail.userAgent}</div>}
                      <pre style={{ margin: 0, padding: 10, borderRadius: 8, background: 'rgba(0,0,0,0.35)', fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 320, overflow: 'auto' }}>
                        {detail.message}{detail.stack ? `\n\n${detail.stack}` : '\n\n(pas de pile d\'appels)'}
                      </pre>
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" onClick={() => copy(detail)}>📋 Copier le rapport</button>
                        <button type="button" className="secondary" onClick={() => resolve(r, !r.resolved)}>{r.resolved ? 'Remettre dans les actives' : '✓ Marquer comme réglée'}</button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

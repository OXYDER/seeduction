import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { PAGES } from '../lib/usage';
import Loading from './Loading';

interface Row { key: string; count: number }
interface Report {
  days: number; since: string;
  totals: { torrentSearches: number; torrentMisses: number; helpSearches: number; helpMisses: number };
  torrentSearches: Row[]; torrentMisses: Row[]; helpSearches: Row[]; helpMisses: Row[];
  articles: { slug: string; title: string; views: number; helpful: number; unhelpful: number }[];
  questions: Row[];
  support: Record<string, number>;
  pages: Row[]; devices: Row[]; prefs: Row[];
  slow: { key: string; count: number; avgMs: number }[];
}

const SUPPORT_LABEL: Record<string, string> = { ANSWER: 'réponses données', RESOLVED: 'problèmes réglés', NOT_SOLVED: '« ça ne marche toujours pas »', OFFER: 'aide de l\'équipe proposée', HANDOFF: 'passées à l\'équipe', TICKET: 'billets ouverts', HUMAN: 'réponses de l\'équipe' };
const pageName = new Map(PAGES);
const num = (n: number) => n.toLocaleString('fr-CA');
const WORDS: Record<string, string> = { dark: 'sombre', light: 'clair', auto: 'auto', left: 'à gauche', right: 'à droite', top: 'en haut', bottom: 'en bas', sm: 'petites', md: 'moyennes', lg: 'grandes' };
/** « bulles:left-md » → « Bulles : à gauche, moyennes ». */
function prefName(key: string): string {
  const [name, value = ''] = key.split(':');
  if (name === 'mode') return `Affichage ${WORDS[value] ?? value}`;
  if (name === 'bulles') return `Bulles : ${value.split('-').map((v) => WORDS[v] ?? v).join(', ')}`;
  return name === 'ambiance' ? `Ambiance ${value}` : key;
}

function Table({ rows, head, label = (k: string) => k, empty, max = 15 }: { rows: Row[]; head: string; label?: (k: string) => string; empty: string; max?: number }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return <p className="muted">{empty}</p>;
  const top = rows[0].count;
  return (
    <>
      <table className="usage-table">
        <thead><tr><th>{head}</th><th className="n">Fois</th></tr></thead>
        <tbody>
          {(all ? rows : rows.slice(0, max)).map((r) => (
            <tr key={r.key}><td><span className="usage-bar" style={{ width: `${Math.round((r.count / top) * 100)}%` }} />{label(r.key)}</td><td className="n">{num(r.count)}</td></tr>
          ))}
        </tbody>
      </table>
      {rows.length > max && <button type="button" className="secondary" onClick={() => setAll((v) => !v)}>{all ? 'Voir moins' : `Tout voir (${rows.length})`}</button>}
    </>
  );
}

/** Admin > Tendances : ce que les membres cherchent sans trouver, utilisent ou ignorent, et ce qui est lent. Des totaux, sans pseudo. */
export default function AdminUsage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(null); setError('');
    api.get('/admin/usage', { params: { days } }).then((r) => setData(r.data)).catch((e) => setError(e.response?.data?.message ?? 'Chargement impossible'));
  }, [days]);

  function download() {
    if (!data) return;
    const never = PAGES.filter(([p]) => !data.pages.some((r) => r.key === p)).map(([, name]) => name);
    const file = { ...data, pages: data.pages.map((r) => ({ ...r, name: pageName.get(r.key) ?? r.key })), neverOpened: never };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    a.download = `seeduction-tendances-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const never = data ? PAGES.filter(([p]) => !data.pages.some((r) => r.key === p)).map(([, name]) => name) : [];

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="panel">
        <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <strong>Période</strong>
          {[7, 30, 90, 365].map((d) => <button key={d} type="button" className={days === d ? '' : 'secondary'} onClick={() => setDays(d)}>{d === 365 ? '1 an' : `${d} jours`}</button>)}
          <button type="button" className="secondary" style={{ marginLeft: 'auto' }} disabled={!data} onClick={download}>⬇ Exporter</button>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>Des totaux depuis {data?.since ?? '...'} : aucun pseudo, aucune adresse IP, rien des messages privés. Les compteurs arrivent avec quelques minutes de retard. Les recherches faites dans Seeduction TV n'y sont pas.</p>
      </div>

      {error && <div className="panel"><p className="muted">{error}</p></div>}
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="usage-grid">
            <div className="panel">
              <h3>🔎 Torrents cherchés sans résultat</h3>
              <p className="muted">{num(data.totals.torrentMisses)} sur {num(data.totals.torrentSearches)} recherches</p>
              <Table rows={data.torrentMisses} head="Recherche" empty="Aucune pour le moment." />
            </div>
            <div className="panel">
              <h3>❓ Aide cherchée sans réponse</h3>
              <p className="muted">{num(data.totals.helpMisses)} sur {num(data.totals.helpSearches)} recherches</p>
              <Table rows={data.helpMisses} head="Recherche" empty="Aucune pour le moment." />
            </div>
            <div className="panel">
              <h3>🤖 Questions que l'assistant n'a pas réglées</h3>
              <p className="muted">{Object.entries(data.support).map(([k, n]) => `${num(n)} ${SUPPORT_LABEL[k] ?? k}`).join(' · ') || 'Aucune activité sur la période.'}</p>
              <Table rows={data.questions} head="Question" empty="Aucune pour le moment." />
            </div>
            <div className="panel">
              <h3>📖 Articles d'aide ouverts</h3>
              {data.articles.length === 0 ? <p className="muted">Aucun pour le moment.</p> : (
                <table className="usage-table">
                  <thead><tr><th>Article</th><th className="n">Vues</th><th className="n">👍</th><th className="n">👎</th></tr></thead>
                  <tbody>{data.articles.slice(0, 20).map((a) => <tr key={a.slug}><td><Link to={`/wiki/${a.slug}`}>{a.title}</Link></td><td className="n">{num(a.views)}</td><td className="n">{a.helpful || ''}</td><td className="n">{a.unhelpful || ''}</td></tr>)}</tbody>
                </table>
              )}
            </div>
            <div className="panel">
              <h3>🧭 Pages ouvertes</h3>
              <Table rows={data.pages} head="Page" label={(k) => pageName.get(k) ?? k} empty="Aucune pour le moment." />
              {never.length > 0 && data.pages.length > 0 && <details><summary>Jamais ouvertes sur la période ({never.length})</summary><p className="muted">{never.join(', ')}.</p></details>}
            </div>
            <div className="panel">
              <h3>📱 Appareils et réglages</h3>
              <p className="muted">Comptés une fois par jour et par navigateur.</p>
              <Table rows={data.devices} head="Appareil" empty="Aucun pour le moment." />
              <Table rows={data.prefs} head="Réglage" label={prefName} empty="Aucun pour le moment." />
            </div>
            <div className="panel">
              <h3>🔥 Ce que les membres cherchent le plus</h3>
              <Table rows={data.torrentSearches} head="Torrents" empty="Aucune pour le moment." />
              <Table rows={data.helpSearches} head="Aide" empty="Aucune pour le moment." />
            </div>
            <div className="panel">
              <h3>🐢 Actions lentes (plus de 1,5 s)</h3>
              {data.slow.length === 0 ? <p className="muted">Aucune : tant mieux.</p> : (
                <table className="usage-table">
                  <thead><tr><th>Action</th><th className="n">Fois</th><th className="n">Moyenne</th></tr></thead>
                  <tbody>{data.slow.map((r) => <tr key={r.key}><td>{r.key}</td><td className="n">{num(r.count)}</td><td className="n">{(r.avgMs / 1000).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} s</td></tr>)}</tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

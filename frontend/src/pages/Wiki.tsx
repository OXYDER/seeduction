import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { plainText, readingMinutes, splitWiki, type WikiSection } from '../lib/wikiSections';
import { wikiBodyHtml } from '../lib/wikiFormat';
import { useCrumbTitle } from '../store/crumbs';
import { flushUsage, track } from '../lib/usage';
import Loading from '../components/Loading';

/** Les guides écrivent {SITE} là où va l'adresse du site : remplacée ici par celle de la barre d'adresse. */
const withSite = (s: string) => s.replace(/\{SITE\}/g, window.location.origin);

interface Article { id: string; categoryId: string; title: string; slug: string; isFaq: boolean; summary: string | null; group: string | null }
interface Theme { id: string; name: string; slug: string; icon: string | null; hint: string | null; articles: Article[] }
interface Popular { slug: string; question: string; answer: string }
interface Hit { slug: string; title: string; summary: string | null; excerpt: string; category?: { name: string; icon: string | null } }

/** Les articles d'un thème, par groupe (dans l'ordre du plan ; les articles ajoutés par l'équipe sont sous « Autres »). */
function grouped(theme: Theme): [string, Article[]][] {
  const out = new Map<string, Article[]>();
  for (const a of theme.articles) {
    const g = a.group ?? (theme.hint ? 'Autres' : '');
    out.set(g, [...(out.get(g) ?? []), a]);
  }
  return [...out];
}

/** Centre d'aide : une recherche qui comprend les questions, des thèmes selon ce qu'on veut faire, des réponses courtes, puis le détail. */
export default function Wiki() {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const [themes, setThemes] = useState<Theme[] | null>(null);
  const [popular, setPopular] = useState<Popular[]>([]);
  const [failed, setFailed] = useState(false);
  const query = params.get('q') ?? '';
  const theme = themes?.find((t) => t.slug === params.get('theme'));
  const searching = query.trim().length >= 2;

  useEffect(() => {
    api.get('/wiki').then((r) => setThemes((r.data as Theme[]).filter((t) => t.articles.length > 0))).catch(() => setFailed(true));
    api.get('/wiki/popular').then((r) => setPopular(r.data)).catch(() => undefined);
  }, []);

  const setQuery = (q: string) => setParams((p) => { const n = new URLSearchParams(p); if (q) n.set('q', q); else n.delete('q'); return n; }, { replace: true });

  if (failed) return <div className="panel"><p className="muted">L'aide ne s'est pas chargée. Recharge la page.</p></div>;
  if (!themes) return <Loading />;

  const home = !slug && !theme;
  return (
    <div className="help">
      <div className={home ? 'panel ornate help-hero' : 'help-top'}>
        {home
          ? <h1>Comment peut-on t'aider ?</h1>
          : <nav className="help-path" aria-label="Fil de l'aide"><Link to="/wiki">📖 Aide</Link>{theme && <> › <span>{theme.icon} {theme.name}</span></>}</nav>}
        <SearchBox value={query} onChange={setQuery} autoFocus={home && window.matchMedia('(pointer: fine)').matches} />
        {home && !searching && <p className="muted help-new">Nouveau ici ? <Link to="/wiki/guide-premiers-pas">De l'inscription à ton premier torrent, en 6 étapes</Link></p>}
      </div>

      {searching ? (
        <Results query={query.trim()} />
      ) : slug ? (
        <ArticleView slug={slug} themes={themes} />
      ) : theme ? (
        <ThemeView theme={theme} themes={themes} />
      ) : (
        <Home themes={themes} popular={popular} />
      )}
    </div>
  );
}

function SearchBox({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  // « / » met le curseur dans la recherche, comme sur la plupart des documentations.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(el.tagName) && !el.isContentEditable) { e.preventDefault(); ref.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="help-search">
      <span aria-hidden>🔎</span>
      <input ref={ref} autoFocus={autoFocus} placeholder="Écris ta question : « pourquoi mon ratio baisse »" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Rechercher dans l'aide" />
      {value && <button type="button" onClick={() => onChange('')} aria-label="Effacer la recherche">×</button>}
    </div>
  );
}

function Results({ query }: { query: string }) {
  const [found, setFound] = useState<{ q: string; rows: Hit[] } | null>(null);
  const hits = found?.rows ?? null;
  // Statistiques : la question comptée quand on a fini de taper.
  useEffect(() => {
    if (!found || found.q !== query) return;
    const t = setTimeout(() => { track('help-search', found.q); if (found.rows.length === 0) track('help-miss', found.q); }, 2000);
    return () => clearTimeout(t);
  }, [found, query]);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api.get('/wiki/search', { params: { q: query } }).then((r) => { if (alive) setFound({ q: query, rows: r.data }); }).catch(() => { if (alive) setFound({ q: '', rows: [] }); });
    }, 220);
    return () => { alive = false; clearTimeout(t); };
  }, [query]);

  if (!hits) return <div className="panel"><p className="muted">Recherche...</p></div>;
  return (
    <div className="panel help-list">
      {hits.length === 0 && <p className="muted">Aucune réponse trouvée. Essaie avec d'autres mots, ou demande directement à l'équipe.</p>}
      {hits.map((h) => (
        <Link key={h.slug} to={`/wiki/${h.slug}?s=${encodeURIComponent(query)}`} className="help-row">
          <strong>{h.title}</strong>
          {h.category && <span className="help-tag">{h.category.icon} {h.category.name}</span>}
          {h.summary && <span className="help-summary">{h.summary}</span>}
          <span className="muted help-excerpt">{h.excerpt}</span>
        </Link>
      ))}
      <p className="muted help-foot">Tu n'as pas trouvé ? <Link to="/support">Écris au Support</Link>.</p>
    </div>
  );
}

function Home({ themes, popular }: { themes: Theme[]; popular: Popular[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <div className="help-tiles">
        {themes.map((t) => (
          <Link key={t.id} to={`/wiki?theme=${t.slug}`} className="panel help-tile">
            <span className="help-icon" aria-hidden>{t.icon}</span>
            <strong>{t.name}</strong>
            <span className="muted">{t.hint ?? `${t.articles.length} article${t.articles.length > 1 ? 's' : ''}`}</span>
          </Link>
        ))}
      </div>

      {popular.length > 0 && (
        <div className="panel">
          <h2 className="help-h2">Les plus demandées</h2>
          {popular.map((p) => {
            const isOpen = open === p.slug;
            return (
              <div key={p.slug} className="help-faq">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.slug)}><span>{p.question}</span><span aria-hidden>{isOpen ? '▾' : '▸'}</span></button>
                {isOpen && <p>{p.answer} <Link to={`/wiki/${p.slug}`}>Tout le détail →</Link></p>}
              </div>
            );
          })}
        </div>
      )}
      <p className="muted help-foot">Tu n'as pas trouvé ? <Link to="/support">Écris au Support</Link> : chat en direct ou billet.</p>
    </>
  );
}

function ThemeView({ theme, themes }: { theme: Theme; themes: Theme[] }) {
  useCrumbTitle(theme.name);
  return (
    <>
      <div className="help-chips">
        {themes.map((t) => <Link key={t.id} to={`/wiki?theme=${t.slug}`} className={t.slug === theme.slug ? 'help-chip on' : 'help-chip'}>{t.icon} {t.name}</Link>)}
      </div>
      {grouped(theme).map(([group, articles]) => (
        <div key={group} className="panel help-list">
          {group && <h2 className="help-h2">{group}</h2>}
          {articles.map((a) => (
            <Link key={a.id} to={`/wiki/${a.slug}`} className="help-row">
              <strong>{a.title}</strong>
              {a.summary && <span className="help-summary">{a.summary}</span>}
            </Link>
          ))}
        </div>
      ))}
    </>
  );
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** La section qui répond le mieux aux mots cherchés (le titre compte triple), pour l'ouvrir directement. */
function bestSection(sections: WikiSection[], query: string): string | null {
  const words = [...new Set(fold(query).split(/[^a-z0-9]+/).filter((w) => w.length >= 3))];
  let best: string | null = null;
  let score = 0;
  for (const s of sections) {
    const title = fold(plainText(s.title));
    const body = fold(plainText(s.body));
    const n = words.reduce((sum, w) => sum + (title.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0), 0);
    if (n > score) { best = s.id; score = n; }
  }
  return best;
}

function useWide(query: string): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const change = () => setWide(m.matches);
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [query]);
  return wide;
}

function ArticleView({ slug, themes }: { slug: string; themes: Theme[] }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const asked = params.get('s') ?? '';
  const [article, setArticle] = useState<any>(null);
  useCrumbTitle(article?.title);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [sideOpen, setSideOpen] = useState(false);
  const wide = useWide('(min-width: 1500px)');

  useEffect(() => {
    setArticle(null); setError(''); setSideOpen(false);
    api.get(`/wiki/articles/${slug}`)
      .then((r) => {
        // Ancienne adresse (article réuni à un autre) : on affiche la bonne.
        if (r.data.slug !== slug) navigate(`/wiki/${r.data.slug}${window.location.search}`, { replace: true });
        else setArticle(r.data);
      })
      .catch((err) => setError(err.response?.data?.message ?? 'Article introuvable'));
  }, [slug, navigate]);

  const parts = useMemo(() => {
    if (!article) return { intro: '', sections: [] as WikiSection[] };
    const p = splitWiki(article.content);
    // Une introduction longue ou en liste n'est pas un « chapeau » : elle devient la première section.
    if (p.intro && (p.intro.length > 450 || /(^|\n)• /.test(p.intro))) {
      return { intro: '', sections: [{ id: 's0', title: 'En bref', body: p.intro }, ...p.sections] };
    }
    return p;
  }, [article]);

  // Court : tout est ouvert. Long : la section cherchée (ou demandée dans l'adresse), sinon la première.
  useEffect(() => {
    if (!article) return;
    const ids = parts.sections.map((s) => s.id);
    const hash = window.location.hash.replace('#', '');
    const wanted = (hash && ids.includes(hash) ? hash : null) ?? (asked ? bestSection(parts.sections, asked) : null);
    setOpen(new Set(parts.sections.length > 4 ? [wanted ?? ids[0]].filter(Boolean) : ids));
    window.scrollTo({ top: 0 });
    if (wanted) setTimeout(() => document.getElementById(wanted)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }, [article, parts, asked]);

  if (error) return <div className="panel"><p className="muted">{error}</p><Link to="/wiki">← Retour à l'aide</Link></div>;
  if (!article) return <Loading />;

  const theme = themes.find((t) => t.id === article.categoryId);
  const inOrder = theme?.articles ?? [];
  const at = inOrder.findIndex((a) => a.slug === slug);
  const prev = at > 0 ? inOrder[at - 1] : null;
  const next = at >= 0 && at < inOrder.length - 1 ? inOrder[at + 1] : null;
  const summary = inOrder[at]?.summary;
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const jump = (id: string) => {
    setOpen((s) => new Set(s).add(id));
    history.replaceState(null, '', `#${id}`);
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };
  const allOpen = parts.sections.length > 0 && open.size === parts.sections.length;
  // Titres déjà numérotés (« 1. Lire la fiche ») : la liste n'ajoute pas ses propres numéros.
  const numbered = parts.sections.some((s) => /^\d+[.)]/.test(plainText(s.title)));
  const toc = parts.sections.length > 1 && (
    <nav className="wiki-toc" aria-label="Sur cette page">
      <div className="wiki-toc-head">
        <strong>Sur cette page</strong>
        <button type="button" className="secondary" onClick={() => setOpen(allOpen ? new Set() : new Set(parts.sections.map((s) => s.id)))}>{allOpen ? 'Tout replier' : 'Tout déplier'}</button>
      </div>
      <ol className={numbered ? 'plain' : undefined}>
        {parts.sections.map((s) => <li key={s.id}><button type="button" onClick={() => jump(s.id)}>{plainText(s.title)}</button></li>)}
      </ol>
    </nav>
  );
  // Grand écran : le sommaire a sa colonne à droite et reste visible pendant la lecture.
  const aside = wide && !!theme && parts.sections.length > 1;

  return (
    <div className={aside ? 'help-article has-toc' : 'help-article'}>
      {theme && (
        <aside className={`panel help-side${sideOpen ? ' open' : ''}`}>
          <Link to={`/wiki?theme=${theme.slug}`} className="help-side-title">{theme.icon} {theme.name}</Link>
          <button type="button" className="secondary help-side-toggle" aria-expanded={sideOpen} onClick={() => setSideOpen((v) => !v)}>{sideOpen ? 'Fermer' : '☰ Articles'}</button>
          <nav>
            {grouped(theme).map(([group, articles]) => (
              <div key={group}>
                {group && <div className="help-side-group">{group}</div>}
                {articles.map((a) => <Link key={a.id} to={`/wiki/${a.slug}`} className={a.slug === slug ? 'on' : ''}>{a.title}</Link>)}
              </div>
            ))}
          </nav>
        </aside>
      )}

      <div className="help-body">
        <div className="panel ornate">
          <h1 className="help-title">{article.title}</h1>
          {summary && <p className="wiki-lead">{summary}</p>}
          <div className="wiki-meta">
            <span>⏱️ ≈ {readingMinutes(article.content)} min de lecture</span>
            <Link to="/wiki">Autre question ?</Link>
          </div>
          {parts.intro && <div className="bbcode-content" dangerouslySetInnerHTML={{ __html: wikiBodyHtml(withSite(parts.intro)) }} />}

          {!aside && toc}
        </div>

        {parts.sections.map((s) => {
          const isOpen = open.has(s.id);
          return (
            <section key={s.id} id={s.id} className={`panel wiki-section${isOpen ? ' open' : ''}`}>
              <button type="button" className="wiki-section-head" aria-expanded={isOpen} onClick={() => toggle(s.id)}>
                <span className="wiki-chevron" aria-hidden>{isOpen ? '▾' : '▸'}</span>
                <h2>{plainText(s.title)}</h2>
              </button>
              {isOpen && s.body && <div className="bbcode-content wiki-body" dangerouslySetInnerHTML={{ __html: wikiBodyHtml(withSite(s.body)) }} />}
            </section>
          );
        })}

        {parts.sections.length === 0 && !parts.intro && <div className="panel"><p className="muted">Cet article est vide.</p></div>}

        {(prev || next) && (
          <div className="wiki-prevnext">
            {prev ? <Link to={`/wiki/${prev.slug}`} className="panel"><span className="muted">← Précédent</span><strong>{prev.title}</strong></Link> : <span />}
            {next ? <Link to={`/wiki/${next.slug}`} className="panel" style={{ textAlign: 'right' }}><span className="muted">Suivant →</span><strong>{next.title}</strong></Link> : <span />}
          </div>
        )}
        <Feedback key={article.slug} slug={article.slug} />
      </div>
      {aside && <aside className="panel help-toc">{toc}</aside>}
    </div>
  );
}

/** « Est-ce que ça t'a aidé ? » : compte par article (sans nom), pour savoir lesquels récrire. */
function Feedback({ slug }: { slug: string }) {
  const stored = `sd-aide-${slug}`;
  const [vote, setVote] = useState<string | null>(() => { try { return sessionStorage.getItem(stored); } catch { return null; } });
  const say = (v: 'helpful' | 'unhelpful') => {
    track(v, slug);
    flushUsage();
    setVote(v);
    try { sessionStorage.setItem(stored, v); } catch { /* le vote reste compté */ }
  };
  return (
    <div className="panel help-feedback">
      {!vote ? (
        <>
          <strong>Est-ce que ça t'a aidé ?</strong>
          <button type="button" className="secondary" onClick={() => say('helpful')}>👍 Oui</button>
          <button type="button" className="secondary" onClick={() => say('unhelpful')}>👎 Non</button>
        </>
      ) : vote === 'helpful' ? <span>Merci !</span> : <span>Merci. Dis-nous ce qui manque : <Link to="/support">écris au Support</Link>.</span>}
    </div>
  );
}

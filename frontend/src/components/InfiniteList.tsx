import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BATCH_SIZES, useListPrefs, type ListPrefs } from '../lib/listMode';

/** Réglage « défilement continu / pages » + taille des lots, à mettre dans la barre d'outils d'une liste de torrents. */
export function ListModeBar({ prefs, onChange, manual }: { prefs: ListPrefs; onChange: (p: Partial<ListPrefs>) => void; /** Sans pages numérotées (ex. Découvrir) : le second choix est « Sur demande », avec un bouton pour la suite. */ manual?: boolean }) {
  return (
    <div className="lm-bar">
      <div className="view-toggle" role="group" aria-label="Façon de parcourir la liste">
        <button type="button" className={prefs.infinite ? 'on' : ''} aria-pressed={prefs.infinite} onClick={() => onChange({ infinite: true })} title="La suite de la liste se charge toute seule en descendant dans la page">
          <span aria-hidden="true">∞</span><span className="view-toggle-label">Défilement continu</span>
        </button>
        <button type="button" className={!prefs.infinite ? 'on' : ''} aria-pressed={!prefs.infinite} onClick={() => onChange({ infinite: false })} title={manual ? 'La suite se charge avec un bouton' : 'Pages numérotées'}>
          <span aria-hidden="true">{manual ? '⇣' : '①'}</span><span className="view-toggle-label">{manual ? 'Sur demande' : 'Pages'}</span>
        </button>
      </div>
      {prefs.infinite && (
        <label className="muted lm-size" title="Nombre de torrents chargés à chaque fois">
          Par lot
          <select value={prefs.size} onChange={(e) => onChange({ size: Number(e.target.value) })}>
            {BATCH_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

/**
 * Indicateur de page du défilement continu, façon lecteur de PDF : « Page 3 / 12 » (une page = un lot chargé), qui suit la lecture pendant qu'on descend,
 * avec des flèches pour passer au début de la page précédente ou suivante déjà chargée. Discret quand on ne bouge pas. Chaque élément de la liste porte
 * l'attribut data-tv-item (voir TorrentView) : la page est celle de l'élément qui touche le haut de l'écran.
 */
function PageIndicator({ total }: { total: number }) {
  const [prefs] = useListPrefs();
  const size = prefs.size;
  const pages = Math.max(1, Math.ceil(total / size));
  const [cur, setCur] = useState<{ page: number; loaded: number } | null>(null);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (pages < 2) { setCur(null); return; }
    let raf = 0;
    let idle = 0;
    const TOP = 110; // sous la barre du haut
    const measure = () => {
      raf = 0;
      const els = document.querySelectorAll<HTMLElement>('[data-tv-item]');
      const n = els.length;
      if (!n) { setCur(null); return; }
      if (els[0].getBoundingClientRect().top > window.innerHeight || els[n - 1].getBoundingClientRect().bottom < TOP) { setCur(null); return; } // la liste n'est pas à l'écran
      let lo = 0, hi = n - 1; // premier élément dont le bas passe sous le haut de l'écran (les éléments se suivent de haut en bas)
      while (lo < hi) { const mid = (lo + hi) >> 1; if (els[mid].getBoundingClientRect().bottom > TOP) hi = mid; else lo = mid + 1; }
      const page = Math.min(pages, Math.floor(lo / size) + 1);
      setCur((c) => (c && c.page === page && c.loaded === n ? c : { page, loaded: n }));
    };
    const onScroll = () => {
      setMoving(true); window.clearTimeout(idle); idle = window.setTimeout(() => setMoving(false), 1800);
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); window.clearTimeout(idle); if (raf) cancelAnimationFrame(raf); };
  }, [pages, size, total]);
  if (!cur || pages < 2) return null;
  const go = (page: number) => { document.querySelectorAll<HTMLElement>('[data-tv-item]')[(page - 1) * size]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const from = (cur.page - 1) * size + 1;
  const to = Math.min(cur.page * size, total);
  return createPortal( // dans <body> : un cadre « verre » parent (filtre flou) deviendrait le repère de la position fixe
    <div className={`lm-page${moving ? ' on' : ''}`} role="group" aria-label="Page de la liste">
      <button type="button" aria-label="Page précédente" disabled={cur.page <= 1} onClick={() => go(cur.page - 1)}>‹</button>
      <span className="lm-page-txt"><b>Page {cur.page}</b> / {pages}<span className="lm-page-sub">{from}–{to} sur {total}</span></span>
      <button type="button" aria-label="Page suivante" disabled={cur.page >= pages || cur.loaded < cur.page * size + 1} onClick={() => go(cur.page + 1)}>›</button>
    </div>,
    document.body,
  );
}

/**
 * Pied d'une liste à défilement continu : charge la suite dès que l'on approche du bas de la page (un bouton reste
 * disponible au cas où), indique où l'on en est, et propose de remonter.
 */
export function InfiniteFooter({ shown, total, loading, onMore, unit = 'résultat' }: { shown: number; total: number; loading: boolean; onMore: () => void; unit?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const more = shown < total;
  const cb = useRef(onMore);
  cb.current = onMore;
  // Un nouveau lot est demandé quand le repère (juste sous la liste) arrive à ~800 px de l'écran ; chaque lot rechargé
  // recrée l'observation, donc un écran encore vide après un lot en redemande un autre.
  useEffect(() => {
    const el = ref.current;
    if (!el || !more || loading || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) cb.current(); }, { rootMargin: '0px 0px 800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [more, loading, shown]);
  return (
    <div className="lm-foot" ref={ref}>
      <PageIndicator total={total} />
      {loading && more && <span className="lm-spin" role="status" aria-label="Chargement" />}
      <span className="muted">{shown} sur {total} {unit}{total > 1 ? 's' : ''}{more ? '' : ' · c’est tout'}</span>
      {more && !loading && <button type="button" className="secondary" onClick={onMore}>Charger la suite</button>}
      {shown > 24 && <button type="button" className="secondary lm-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>↑ Haut de la page</button>}
    </div>
  );
}

/**
 * Liste déjà chargée en entier (favoris, collection...) : n'en affiche qu'un lot à la fois et révèle la suite en descendant,
 * avec le même réglage « défilement continu / lots de 25-50-75-100 » que Parcourir. Les courtes listes restent telles quelles.
 */
export function ClientLots<T>({ items, children }: { items: T[]; children: (shown: T[]) => ReactNode }) {
  const [prefs, setPrefs] = useListPrefs();
  const [n, setN] = useState(prefs.size);
  useEffect(() => { setN(prefs.size); }, [prefs.size]);
  const long = items.length > prefs.size;
  const shown = prefs.infinite ? items.slice(0, n) : items;
  return (
    <>
      {long && <div style={{ marginBottom: 10 }}><ListModeBar prefs={prefs} onChange={setPrefs} manual /></div>}
      {children(shown)}
      {long && prefs.infinite && <InfiniteFooter shown={shown.length} total={items.length} loading={false} onMore={() => setN((v) => v + prefs.size)} />}
    </>
  );
}

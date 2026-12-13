import { track } from '../lib/usage';
import { recallList, rememberList } from '../lib/snapshot';
import Pager from '../components/Pager';
import { facetsFromParams } from '../lib/facets';
import { useEffect, useMemo, useRef, useState } from 'react';
import SearchBox from '../components/SearchBox';
import { Link, useSearchParams } from 'react-router-dom';
import SaveSearchButton from '../components/SaveSearchButton';
import { api } from '../api/client';
import { CATEGORY_STYLE } from '../components/Layout';
import { useAuthStore } from '../store/auth';
import { useTheme, applyCategoryAccent } from '../lib/theme';
import { useViewMode } from '../lib/viewMode';
import { useListPrefs } from '../lib/listMode';
import CatalogTabs from '../components/CatalogTabs';
import { InfiniteFooter, ListModeBar } from '../components/InfiniteList';
import TorrentView, { ViewSwitcher } from '../components/TorrentView';
import Recommended from '../components/Recommended';
import { parseNaturalQuery, ORIGINS, RESOLUTIONS, LANGUAGES, SOURCES, CODECS, AUDIO_FORMATS, CONTAINERS } from '../lib/searchParser';

const SORTS = [
  { value: 'date', label: 'Date' },
  { value: 'nom', label: 'Nom' },
  { value: 'taille', label: 'Taille' },
  { value: 'seeders', label: 'Seeders' },
  { value: 'leechers', label: 'Leechers' },
  { value: 'popularite', label: 'Popularité' },
  { value: 'activite', label: 'Activité' },
];

// Sens par défaut au premier clic (comme côté serveur) : texte A→Z, chiffres du plus grand au plus petit.
const DEFAULT_DIR: Record<string, 'asc' | 'desc'> = {
  date: 'desc', nom: 'asc', taille: 'desc', seeders: 'desc', leechers: 'desc', popularite: 'desc', activite: 'desc', categorie: 'asc', uploader: 'asc',
};
const PAGE_SIZES = [25, 50, 75, 100];

export default function Browse() {
  const [params, setParams] = useSearchParams();
  const rawSearch = params.get('search') ?? '';
  const categoryId = params.get('categoryId') ?? '';
  const uploaderId = params.get('uploaderId') ?? '';
  const page = parseInt(params.get('page') ?? '1', 10);
  const pageSize = PAGE_SIZES.includes(parseInt(params.get('pageSize') ?? '', 10)) ? parseInt(params.get('pageSize')!, 10) : 25;
  const sort = params.get('sort') ?? 'date';
  const order: 'asc' | 'desc' = params.get('order') === 'asc' ? 'asc' : params.get('order') === 'desc' ? 'desc' : (DEFAULT_DIR[sort] ?? 'desc');

  // Recherche en langage naturel : "Dune 2024 4K HDR VOSTFR" devient
  // automatiquement { name: "Dune", year: 2024, resolution: "4K/2160p",
  // hdr: true, language: "VOSTFR" }. Un filtre déjà réglé explicitement
  // dans le panneau (paramètre d'URL présent) garde toujours la priorité.
  const parsed = useMemo(() => parseNaturalQuery(rawSearch), [rawSearch]);
  const year = params.get('year') ?? (parsed.year ? String(parsed.year) : '');
  const resolution = params.get('resolution') ?? parsed.resolution ?? '';
  const language = params.get('language') ?? parsed.language ?? '';
  const source = params.get('source') ?? parsed.source ?? '';
  const codec = params.get('codec') ?? parsed.codec ?? '';
  const audio = params.get('audio') ?? parsed.audio ?? '';
  const containerFormat = params.get('containerFormat') ?? parsed.containerFormat ?? '';
  const origin = params.get('origin') ?? '';
  // Section « Québec Only » : les productions d'ici. Le doublage québécois est un filtre à part.
  const quebec = ['all', 'prod'].includes(params.get('quebec') ?? '') ? 'all' : '';
  const doublage = params.get('doublage') === 'qc' ? 'qc' : '';
  const genre = params.get('genre') ?? '';
  const studio = params.get('studio') ?? ''; // catégories adultes seulement
  const hdr = params.get('hdr') === 'true' || (!!parsed.hdr && params.get('hdr') !== 'false');
  const minSizeGo = params.get('minSize') ?? '';
  const maxSizeGo = params.get('maxSize') ?? '';
  const minSeeders = params.get('minSeeders') ?? '';
  const maxSeeders = params.get('maxSeeders') ?? '';
  const state = params.get('state') === 'dead' ? 'dead' : params.get('state') === 'noseeders' ? 'noseeders' : '';
  const period = params.get('period') === 'day' || params.get('period') === 'week' || params.get('period') === 'month' ? params.get('period')! : '';

  // Filtres propres à la catégorie : `f.formatMusique=FLAC|MP3` dans l'adresse (OU entre valeurs, ET entre filtres).
  const attrSel = useMemo(() => facetsFromParams(params), [params]);
  const attrKey = JSON.stringify(attrSel);
  const attrParams = useMemo(() => Object.fromEntries(Object.entries(attrSel).map(([k, v]) => [`f.${k}`, v.join('|')])), [attrKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [openFacets, setOpenFacets] = useState<Set<string>>(new Set());

  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [totalTorrents, setTotalTorrents] = useState(0);
  const [totalSize, setTotalSize] = useState<number | null>(null);
  const [catalog, setCatalog] = useState<{ count: number; size: number } | null>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const theme = useTheme();
  const authUser = useAuthStore((s) => s.user);
  const currentUserId = authUser?.id;
  const [view, setView] = useViewMode('browse');
  // Défilement continu (par défaut) : la suite se charge en descendant ; sinon pages numérotées.
  const [listPrefs, setListPrefs] = useListPrefs();
  const infinite = listPrefs.infinite;
  const effSize = infinite ? listPrefs.size : pageSize;
  const [loadingList, setLoadingList] = useState(false);
  const userId = useAuthStore((s) => s.user?.id);
  const listSeq = useRef(0);
  // la recherche à laquelle la liste affichée répond (pour les statistiques : pas de « sans résultat » sur une requête en échec)
  const answeredFor = useRef<string | null>(null);
  const [scroll, setScroll] = useState({ key: '', page: 1 });
  // Les filtres sont ouverts par défaut sur ordinateur, fermés sur téléphone (ils prendraient tout l'écran avant la liste) ; le choix du membre est ensuite retenu.
  // Fermés à la première visite : le membre trouve le bouton « Filtres » s'il en veut ; ensuite, son dernier choix est retenu.
  const [showFilters, setShowFilters] = useState(() => { try { return localStorage.getItem('browse-filters') === 'open'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('browse-filters', showFilters ? 'open' : 'closed'); } catch { /* navigation privée */ } }, [showFilters]);
  const [showSort, setShowSort] = useState(false);
  const [closedCatId, setClosedCatId] = useState<string | null>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  /**
   * Choix dans les onglets de catégorie. Le bouton cliqué perd le focus : sans ça, le menu déroulant (ouvert aussi par
   * :focus-within) restait affiché après le clic, même souris partie, tant qu'on ne cliquait pas ailleurs.
   */
  function pickCategory(e: React.MouseEvent<HTMLButtonElement>, id: string, parentId: string) {
    e.currentTarget.blur();
    updateParam('categoryId', id);
    setClosedCatId(parentId);
  }

  // Clé des filtres : en défilement continu, un changement de filtre ou de tri repart du premier lot.
  const filterKey = JSON.stringify([view, parsed.name, categoryId, uploaderId, sort, order, year, resolution, language, source, codec, audio, containerFormat, origin, quebec, doublage, genre, studio, hdr, minSizeGo, maxSizeGo, minSeeders, maxSeeders, state, period, attrKey, effSize]);
  const effPage = infinite ? (scroll.key === filterKey ? scroll.page : 1) : page;
  useEffect(() => { setScroll((cur) => (cur.key === filterKey ? cur : { key: filterKey, page: 1 })); }, [filterKey]);

  useEffect(() => {
    const id = ++listSeq.current;
    setLoadingList(true);
    const show = (data: any) => {
      setItems((cur) => (infinite && effPage > 1 ? [...cur, ...data.items.filter((n: any) => !cur.some((o) => o.id === n.id))] : data.items));
      setTotal(data.total);
      setTotalTorrents(data.totalTorrents ?? data.total);
      setTotalSize(typeof data.totalSize === 'number' ? data.totalSize : null);
      setCatalog(data.catalog ?? null);
    };
    // liste déjà vue : affichée tout de suite, puis remplacée par la réponse du serveur
    const memoKey = `${filterKey}|${effPage}|${effSize}`;
    const known = infinite && effPage > 1 ? null : recallList<any>('browse', memoKey, userId);
    if (known) show(known);
    api.get('/torrents', {
      params: {
        search: parsed.name, categoryId, uploaderId, page: effPage, pageSize: effSize, sort, order,
        grouped: view === 'grouped' ? 1 : undefined, // vue « Groupé » : des contenus (séries, films) avec TOUTES leurs releases
        year: year || undefined, resolution: resolution || undefined, language: language || undefined,
        source: source || undefined, codec: codec || undefined, audio: audio || undefined,
        containerFormat: containerFormat || undefined, origin: origin || undefined, quebec: quebec || undefined, doublage: doublage || undefined, genre: genre || undefined, studio: studio || undefined, hdr: hdr || undefined,
        minSize: minSizeGo ? Number(minSizeGo) * 1e9 : undefined,
        maxSize: maxSizeGo ? Number(maxSizeGo) * 1e9 : undefined,
        minSeeders: minSeeders || undefined,
        maxSeeders: maxSeeders || undefined,
        state: state || undefined,
        period: period || undefined,
        ...attrParams,
      },
    }).then((r) => {
      if (id !== listSeq.current) return; // réponse d'une requête déjà dépassée
      answeredFor.current = parsed.name ?? '';
      show(r.data);
      if (!(infinite && effPage > 1)) rememberList('browse', memoKey, userId, r.data);
    }).catch(() => undefined).finally(() => { if (id === listSeq.current) setLoadingList(false); });
  }, [view, parsed.name, categoryId, uploaderId, effPage, effSize, infinite, sort, order, year, resolution, language, source, codec, audio, containerFormat, origin, quebec, doublage, genre, studio, hdr, minSizeGo, maxSizeGo, minSeeders, maxSeeders, state, period, attrKey]);

  // Valeurs de filtres réellement disponibles pour la liste affichée (avec nombre de torrents).
  const [facets, setFacets] = useState<Record<string, any>>({});
  useEffect(() => {
    api.get('/torrents/facets', {
      params: {
        search: parsed.name, categoryId, uploaderId,
        year: year || undefined, resolution: resolution || undefined, language: language || undefined,
        source: source || undefined, codec: codec || undefined, audio: audio || undefined,
        containerFormat: containerFormat || undefined, origin: origin || undefined, quebec: quebec || undefined, doublage: doublage || undefined, genre: genre || undefined, studio: studio || undefined, hdr: hdr || undefined,
        minSize: minSizeGo ? Number(minSizeGo) * 1e9 : undefined,
        maxSize: maxSizeGo ? Number(maxSizeGo) * 1e9 : undefined,
        minSeeders: minSeeders || undefined,
        maxSeeders: maxSeeders || undefined,
        state: state || undefined,
        period: period || undefined,
        ...attrParams,
      },
    }).then((r) => setFacets(r.data)).catch(() => {});
  }, [parsed.name, categoryId, uploaderId, year, resolution, language, source, codec, audio, containerFormat, origin, quebec, doublage, genre, studio, hdr, minSizeGo, maxSizeGo, minSeeders, maxSeeders, state, period, attrKey]);


  useEffect(() => {
    api.get('/categories').then((r) => setCategories(r.data));
  }, []);

  useEffect(() => {
    if (!showSort) return;
    const close = (e: MouseEvent) => {
      if (!sortMenuRef.current?.contains(e.target as Node)) setShowSort(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [showSort]);

  // Retrouve la catégorie active (parente ou sous-catégorie) pour afficher
  // ses sous-catégories comme filtres supplémentaires.
  const activeParent = categories.find((c) => c.id === categoryId)
    ?? categories.find((c) => c.children?.some((sub: any) => sub.id === categoryId));

  // « L'accent suit la catégorie » (option cochable, voir ThemeSwitcher) : sans effet si elle est désactivée
  // (applyCategoryAccent le revérifie lui-même). Toujours nettoyé en quittant la page.
  useEffect(() => {
    applyCategoryAccent(activeParent?.slug ? CATEGORY_STYLE[activeParent.slug]?.color ?? null : null);
    return () => applyCategoryAccent(null);
  }, [activeParent?.slug]);

  function updateParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key === 'categoryId') next.delete('studio'); // les studios d'une catégorie ne sont pas ceux d'une autre
    next.delete('page');
    setParams(next);
  }

  function goToPage(p: number) {
    const next = new URLSearchParams(params);
    next.set('page', String(p));
    setParams(next);
  }

  function changePageSize(size: number) {
    const next = new URLSearchParams(params);
    next.set('pageSize', String(size));
    next.set('page', '1'); // la page courante n'a plus forcément de sens avec une autre taille de page
    setParams(next);
  }

  /** Pagination (numéros de pages, précédent / suivant, nombre par page), affichée en haut et en bas de la liste. */
  const pager = (bottom: boolean) => (
    <Pager
      page={page} total={total} pageSize={effSize} pageSizes={PAGE_SIZES} unit={view === 'grouped' ? 'contenu' : 'résultat'}
      onPage={goToPage} onSize={changePageSize} scrollTop={bottom}
      hrefFor={(p) => { const n = new URLSearchParams(params); n.set('page', String(p)); return `?${n.toString()}`; }}
    />
  );

  function resetFilters() {
    const next = new URLSearchParams();
    if (rawSearch) next.set('search', rawSearch);
    if (categoryId) next.set('categoryId', categoryId);
    if (quebec) next.set('quebec', quebec); // la section n'est pas un filtre : on y reste
    if (params.get('sort')) next.set('sort', params.get('sort')!);
    if (params.get('order')) next.set('order', params.get('order')!);
    if (params.get('pageSize')) next.set('pageSize', params.get('pageSize')!);
    setParams(next);
  }

  function setSort(field: string, dir?: 'asc' | 'desc') {
    const next = new URLSearchParams(params);
    next.set('sort', field);
    next.set('order', dir ?? DEFAULT_DIR[field] ?? 'desc');
    next.delete('page');
    setParams(next);
  }

  // Cliquer sur un titre de colonne : tri par cette colonne, puis inverse le sens à chaque clic.
  function clickColumn(field: string) {
    setSort(field, sort === field ? (order === 'asc' ? 'desc' : 'asc') : undefined);
  }


  const activeFilters = ([
    period && { key: 'period', label: period === 'day' ? 'Ajoutés : 24 heures' : period === 'week' ? 'Ajoutés : cette semaine' : 'Ajoutés : ce mois' },
    year && { key: 'year', label: `Année ${year}` },
    genre && { key: 'genre', label: `Genre : ${genre}` },
    studio && { key: 'studio', label: `Studio : ${studio}` },
    resolution && { key: 'resolution', label: resolution },
    language && { key: 'language', label: language },
    source && { key: 'source', label: source },
    codec && { key: 'codec', label: codec },
    audio && { key: 'audio', label: audio },
    containerFormat && { key: 'containerFormat', label: containerFormat },
    origin && { key: 'origin', label: `Origine : ${origin}` },
    doublage && { key: 'doublage', label: 'Doublage québécois' },
    hdr && { key: 'hdr', label: 'HDR' },
    minSizeGo && { key: 'minSize', label: `≥ ${minSizeGo} Go` },
    maxSizeGo && { key: 'maxSize', label: `≤ ${maxSizeGo} Go` },
    minSeeders && { key: 'minSeeders', label: `≥ ${minSeeders} seeders` },
    maxSeeders && { key: 'maxSeeders', label: `≤ ${maxSeeders} seeders` },
    state && { key: 'state', label: state === 'dead' ? '☠️ Torrents morts' : '🔁 Sans seeder' },
    ...Object.entries(attrSel).map(([k, v]) => ({ key: `f.${k}`, label: `${(facets.attrs as any[] | undefined)?.find((f) => f.key === k)?.label ?? k} : ${v.join(', ')}` })),
  ] as (false | '' | { key: string; label: string })[]).filter(Boolean) as { key: string; label: string }[];
  const hasAdvancedFilters = activeFilters.length > 0;

  // Statistiques : une recherche comptée quand on a fini de taper ; « sans résultat » seulement sans filtre qui l'expliquerait.
  const searched = (parsed.name ?? '').trim();
  const countedSearch = useRef('');
  useEffect(() => {
    if (searched.length < 2 || loadingList || answeredFor.current !== (parsed.name ?? '') || countedSearch.current === searched) return;
    const t = window.setTimeout(() => {
      countedSearch.current = searched;
      track('torrent-search', searched);
      if (total === 0 && !hasAdvancedFilters && !categoryId && !uploaderId) track('torrent-miss', searched);
    }, 2000);
    return () => window.clearTimeout(t);
  }, [searched, loadingList, total, hasAdvancedFilters, categoryId, uploaderId, parsed.name]);
  const currentSortLabel = SORTS.find((s) => s.value === sort)?.label ?? 'Date';


  const field = (label: string, control: React.ReactNode) => (
    <div>
      <div className="muted" style={{ marginBottom: 4 }}>{label}</div>
      {control}
    </div>
  );
  const full = { width: '100%' };

  // ------------------------------------------------------------------ filtres : une seule carte, en sections
  type AttrFacet = { key: string; label: string; values: { value: string; count: number }[] };
  const attrFacets: AttrFacet[] = Array.isArray(facets.attrs) ? facets.attrs : [];

  /** Ligne de pastilles d'un filtre « simple » (une seule valeur) : qualité, source, langue... avec le nombre de résultats. */
  const classicRow = (key: string, label: string, current: string, order: string[], show: (v: string) => string, withHdr = false) => {
    const available: { value: string; count: number }[] = facets[key] ?? [];
    const rank = (v: string) => { const i = order.findIndex((o) => o.toLowerCase() === v.toLowerCase()); return i === -1 ? 999 : i; };
    const values = [...available].sort((x, y) => rank(x.value) - rank(y.value) || y.count - x.count);
    if (current && !values.some((v) => v.value.toLowerCase() === current.toLowerCase())) values.unshift({ value: current, count: 0 });
    const showHdr = withHdr && ((facets.hdr?.length ?? 0) > 0 || hdr) && !attrFacets.some((a) => a.key === 'hdrFormat');
    if (values.length === 0 && !showHdr) return null;
    return (
      <div className="facet-row" key={key}>
        <span className="facet-label">{label}</span>
        <button type="button" className={!current ? 'on' : ''} onClick={() => updateParam(key, '')}>Toutes</button>
        {values.map((v) => (
          <button key={v.value} type="button" className={current.toLowerCase() === v.value.toLowerCase() ? 'on' : ''} onClick={() => updateParam(key, current.toLowerCase() === v.value.toLowerCase() ? '' : v.value)}>
            {show(v.value)} <span style={{ opacity: 0.6, fontSize: 11 }}>{v.count}</span>
          </button>
        ))}
        {showHdr && (
          <button type="button" className={hdr ? 'on' : ''} onClick={() => updateParam('hdr', hdr ? 'false' : 'true')}>
            HDR <span style={{ opacity: 0.6, fontSize: 11 }}>{facets.hdr?.[0]?.count ?? ''}</span>
          </button>
        )}
      </div>
    );
  };

  /** Ligne de pastilles d'un filtre de catégorie : plusieurs valeurs cochables (OU). */
  const attrRow = (key: string) => {
    const f = attrFacets.find((a) => a.key === key);
    if (!f) return null;
    const selected = attrSel[f.key] ?? [];
    const expanded = openFacets.has(f.key);
    const LIMIT = 14;
    // Les valeurs choisies restent toujours visibles, même si la liste est repliée.
    const shown = expanded || f.values.length <= LIMIT ? f.values : f.values.filter((v, i) => i < LIMIT || selected.includes(v.value));
    const toggle = (value: string) => {
      const next = selected.includes(value) ? selected.filter((x) => x !== value) : [...selected, value];
      updateParam(`f.${f.key}`, next.join('|'));
    };
    return (
      <div className="facet-row" key={f.key}>
        <span className="facet-label">{f.label}</span>
        <button type="button" className={selected.length === 0 ? 'on' : ''} onClick={() => updateParam(`f.${f.key}`, '')}>Toutes</button>
        {shown.map((v) => (
          <button key={v.value} type="button" className={selected.includes(v.value) ? 'on' : ''} onClick={() => toggle(v.value)}>
            {v.value} <span style={{ opacity: 0.6, fontSize: 11 }}>{v.count}</span>
          </button>
        ))}
        {f.values.length > LIMIT && (
          <button type="button" className="secondary" onClick={() => setOpenFacets((cur) => { const n = new Set(cur); if (n.has(f.key)) n.delete(f.key); else n.add(f.key); return n; })}>
            {expanded ? 'Moins' : `+ ${f.values.length - shown.length} autres`}
          </button>
        )}
      </div>
    );
  };

  // « Doublage québécois » : version VFQ d'une œuvre d'ailleurs (les productions d'ici ont leur section).
  const dubCount: number = facets.doublage?.[0]?.count ?? 0;
  const dubRow = dubCount > 0 || doublage ? (
    <div className="facet-row" key="doublage">
      <span className="facet-label">Doublage</span>
      <button type="button" className={!doublage ? 'on' : ''} onClick={() => updateParam('doublage', '')}>Tous</button>
      <button type="button" className={doublage ? 'on' : ''} onClick={() => updateParam('doublage', doublage ? '' : 'qc')}>
        Doublage québécois <span style={{ opacity: 0.6, fontSize: 11 }}>{dubCount}</span>
      </button>
    </div>
  ) : null;

  // « Studio » : proposé seulement dans une catégorie adulte (le site ne renvoie la liste que là).
  const studios: { value: string; count: number }[] = facets.studio ?? [];
  const studioRow = studios.length > 0 || studio ? (
    <div className="facet-row" key="studio">
      <span className="facet-label">Studio</span>
      <select value={studio} onChange={(e) => updateParam('studio', e.target.value)} aria-label="Studio" style={{ maxWidth: 320 }}>
        <option value="">Tous les studios</option>
        {studio && !studios.some((s) => s.value === studio) && <option value={studio}>{studio}</option>}
        {studios.map((s) => <option key={s.value} value={s.value}>{s.value} ({s.count})</option>)}
      </select>
    </div>
  ) : null;

  const periodRow = (
    <div className="facet-row" key="period">
      <span className="facet-label">Ajoutés</span>
      <button type="button" className={!period ? 'on' : ''} onClick={() => updateParam('period', '')}>Toujours</button>
      <button type="button" className={period === 'day' ? 'on' : ''} onClick={() => updateParam('period', 'day')}>24 heures</button>
      <button type="button" className={period === 'week' ? 'on' : ''} onClick={() => updateParam('period', 'week')}>Cette semaine</button>
      <button type="button" className={period === 'month' ? 'on' : ''} onClick={() => updateParam('period', 'month')}>Ce mois</button>
    </div>
  );

  // Les filtres propres à une catégorie sont rangés par thème ; seuls ceux que portent les résultats affichés apparaissent.
  const SPECIFIC_GROUPS: [string, string[]][] = [
    ['Musique et audio', ['formatMusique', 'qualiteMusique', 'typeMusique', 'genreMusique', 'formatSamples', 'genreSamples', 'formatPodcast', 'genrePodcast', 'formatAudio', 'typeAudio']],
    ['Ebooks', ['formatFichier', 'langueEbook', 'genreEbook', 'genreAudioEbook', 'styleLitteraire', 'demographique']],
    ['Jeux', ['genreJeux', 'consoleMicrosoft', 'consoleNintendo', 'consoleSony']],
    ['Applications et mobile', ['systemeMobile', 'genreApplications']],
    ['Autres', ['gpsMarque', 'nulledType', 'cms', 'format3d', 'techno3d']],
  ];
  const sections: { title: string; hint?: string; nodes: React.ReactNode[] }[] = [
    { title: 'Période', nodes: [periodRow] },
    {
      title: 'Qualité vidéo',
      nodes: [
        classicRow('resolution', 'Qualité', resolution, RESOLUTIONS, (v) => (v === '4K/2160p' ? '4K UHD' : v === '480p' ? 'SD' : v), true),
        classicRow('source', 'Source', source, SOURCES, (v) => v),
        classicRow('codec', 'Codec', codec, CODECS, (v) => v),
        classicRow('containerFormat', 'Format', containerFormat, CONTAINERS, (v) => v),
        attrRow('hdrFormat'),
      ],
    },
    { title: 'Audio', nodes: [classicRow('audio', 'Audio', audio, AUDIO_FORMATS, (v) => v), attrRow('channels'), attrRow('audioQuality')] },
    { title: 'Langue et origine', nodes: [classicRow('language', 'Langue', language, LANGUAGES, (v) => v), dubRow, classicRow('origin', 'Origine', origin, ORIGINS, (v) => v)] },
    { title: 'Contenu', nodes: [studioRow, classicRow('genre', 'Genre', genre, [], (v) => v), attrRow('serieType')] },
    ...SPECIFIC_GROUPS.map(([title, keys]) => ({ title, nodes: keys.map(attrRow) })),
  ];
  const visibleSections = sections.map((s) => ({ ...s, nodes: s.nodes.filter(Boolean) })).filter((s) => s.nodes.length > 0);

  return (
    <div className="grid">
      {!uploaderId && !quebec && <CatalogTabs active="catalogue" />}
      {quebec && (
        <div className="panel muted" style={{ fontSize: 13 }}>
          Les productions d'ici : films, séries et émissions du Québec, repérés automatiquement d'après le champ Origine et la fiche (production canadienne
          tournée à l'origine en français). Pour les œuvres d'ailleurs doublées au Québec, utilise le filtre <Link to="/browse?doublage=qc">Doublage québécois</Link>.
        </div>
      )}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <h1>{quebec ? '⚜️ Québec Only' : uploaderId ? (uploaderId === currentUserId ? 'Mes uploads' : 'Torrents de ce membre') : 'Catalogue complet'}</h1>
        <div className="list-toolbar">
          <div style={{ width: 320, maxWidth: '100%' }}>
            <SearchBox
              placeholder="Rechercher... (ex: Dune 2024 4K HDR VOSTFR)"
              value={rawSearch}
              onChange={(v) => updateParam('search', v)}
              scopes={['torrents', 'categories']}
              inputStyle={{ width: '100%' }}
            />
          </div>
          <ViewSwitcher value={view} onChange={setView} />
          <ListModeBar prefs={listPrefs} onChange={setListPrefs} />
          {!uploaderId && !state && (
            <SaveSearchButton query={{ search: parsed.name, categoryId, year, resolution, language, source, codec, audio, containerFormat, origin, genre, hdr: hdr ? 'true' : '', minSize: minSizeGo, maxSize: maxSizeGo, ...attrParams }} />
          )}
          <button
            type="button"
            className={`icon-btn${state === 'dead' ? ' active' : ''}`}
            onClick={() => updateParam('state', state === 'dead' ? '' : 'dead')}
            title="Torrents retirés des listes après une longue période sans seeder"
          >
            <span>☠️</span> Morts
          </button>
          <button type="button" className={`icon-btn${showFilters ? ' active' : ''}`} onClick={() => setShowFilters((v) => !v)} title={showFilters ? 'Masquer les filtres' : 'Afficher les filtres'}>
            <span>🔎</span> Filtres {hasAdvancedFilters && <span className="count filters-badge" title={`${activeFilters.length} filtre${activeFilters.length > 1 ? 's' : ''} appliqué${activeFilters.length > 1 ? 's' : ''}`}>{activeFilters.length}</span>} {showFilters ? '▴' : '▾'}
          </button>
          {hasAdvancedFilters && (
            <button type="button" className="icon-btn reset-filters-btn" onClick={resetFilters} title="Retirer tous les filtres d'un clic">
              <span>✕</span> Réinitialiser
            </button>
          )}
          <div style={{ position: 'relative' }} ref={sortMenuRef}>
            <button type="button" className={`icon-btn${showSort ? ' active' : ''}`} onClick={() => setShowSort((v) => !v)} title="Trier">
              <span>⇅</span> {currentSortLabel} {order === 'asc' ? '▲' : '▼'}
            </button>
            {showSort && (
              <div className="sort-menu">
                {SORTS.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    className={sort === s.value ? 'on' : ''}
                    onClick={() => { clickColumn(s.value); setShowSort(false); }}
                  >
                    <span>{s.label}</span>
                    {sort === s.value && <span>{order === 'asc' ? '▲ croissant' : '▼ décroissant'}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {theme === 'prestige' && categories.length > 0 && !uploaderId && (
        <nav className="tabs cat-tabs" aria-label="Catégories">
          <button type="button" className={!categoryId ? 'on' : ''} onClick={() => updateParam('categoryId', '')}>Tout</button>
          {categories.map((c: any) => {
            const isActive = categoryId === c.id || !!c.children?.some((sub: any) => sub.id === categoryId);
            const total = (c._count?.torrents ?? 0) + (c.children?.reduce((sum: number, sub: any) => sum + (sub._count?.torrents ?? 0), 0) ?? 0);
            const hasChildren = c.children?.length > 0;
            // Le menu déroulant se montre au survol (CSS) : cliquer un sous-lien ne fait pas bouger la souris, donc
            // il resterait ouvert tant qu'on ne bouge pas ailleurs. `closedCatId` le force fermé juste après un clic,
            // et se réinitialise dès que la souris quitte vraiment cette catégorie (prêt à se rouvrir normalement).
            const forceClosed = closedCatId === c.id;
            return (
              <div key={c.id} className={`cat-tab-wrap${forceClosed ? ' force-closed' : ''}`} onMouseLeave={() => setClosedCatId(null)}>
                <button type="button" className={isActive ? 'on' : ''} onClick={(e) => pickCategory(e, c.id, c.id)}>
                  {c.name}
                  <span className="cat-tab-count">{total}</span>
                </button>
                {hasChildren && (
                  <div className="cat-tab-dropdown">
                    <button type="button" className={categoryId === c.id ? 'on' : ''} onClick={(e) => pickCategory(e, c.id, c.id)}>Tout {c.name}</button>
                    {c.children.map((sub: any) => (
                      <button key={sub.id} type="button" className={categoryId === sub.id ? 'on' : ''} onClick={(e) => pickCategory(e, sub.id, c.id)}>
                        {sub.name} <span className="cat-tab-count">{sub._count?.torrents ?? 0}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      )}

      {uploaderId && (
        <button className="secondary" style={{ alignSelf: 'flex-start' }} onClick={() => updateParam('uploaderId', '')}>
          ← Voir tous les torrents
        </button>
      )}
      {activeParent && activeParent.children?.length > 0 && (
        <div className="category-chips" style={{ marginTop: 0 }}>
          <a
            onClick={() => updateParam('categoryId', activeParent.id)}
            style={{ cursor: 'pointer', borderColor: categoryId === activeParent.id ? 'var(--gold)' : undefined }}
          >
            Tout {activeParent.name}
          </a>
          {activeParent.children.map((sub: any) => (
            <a
              key={sub.id}
              onClick={() => updateParam('categoryId', sub.id)}
              style={{ cursor: 'pointer', borderColor: categoryId === sub.id ? 'var(--gold)' : undefined }}
            >
              {sub.name}
            </a>
          ))}
        </div>
      )}

      {/* Une seule carte de filtres : pastilles en sections (avec le nombre de résultats), puis les critères précis. */}
      {showFilters ? (
        <div className="panel ornate filters-card">
          <div className="filters-head">
            <strong>🔎 Filtres</strong>
            <span className="muted">Clique sur une pastille pour filtrer ; le nombre indique les résultats. Seules les valeurs présentes dans la liste sont proposées.</span>
            {hasAdvancedFilters && <button type="button" className="secondary" style={{ padding: '3px 12px', fontSize: 12, marginLeft: 'auto' }} onClick={resetFilters}>Tout effacer</button>}
          </div>
          {hasAdvancedFilters && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <span className="muted" style={{ fontSize: 12 }}>Actifs :</span>
              {activeFilters.map((f) => (
                <span key={f.key} className="filter-chip" onClick={() => updateParam(f.key, '')} title="Retirer ce filtre">{f.label} ✕</span>
              ))}
            </div>
          )}
          {visibleSections.map((s) => (
            <div className="facet-section" key={s.title}>
              <div className="facet-section-title">{s.title}</div>
              <div className="facet-rows">{s.nodes}</div>
            </div>
          ))}
          <div className="facet-section">
            <div className="facet-section-title">Critères précis</div>
            <div className="filter-grid">
              {field('Année', <input type="number" placeholder="2024" value={year} onChange={(e) => updateParam('year', e.target.value)} style={full} />)}
              {field('Taille min (Go)', <input type="number" value={minSizeGo} onChange={(e) => updateParam('minSize', e.target.value)} style={full} />)}
              {field('Taille max (Go)', <input type="number" value={maxSizeGo} onChange={(e) => updateParam('maxSize', e.target.value)} style={full} />)}
              {field('Seeders minimum', <input type="number" value={minSeeders} onChange={(e) => updateParam('minSeeders', e.target.value)} style={full} />)}
              {field('Seeders maximum', <input type="number" value={maxSeeders} onChange={(e) => updateParam('maxSeeders', e.target.value)} style={full} />)}
              {field('État', (
                <select value={state} onChange={(e) => updateParam('state', e.target.value)} style={full}>
                  <option value="">Torrents actifs</option>
                  <option value="noseeders">🔁 Sans seeder (à reseeder)</option>
                  <option value="dead">☠️ Morts (retirés des listes)</option>
                </select>
              ))}
            </div>
          </div>
        </div>
      ) : (
        hasAdvancedFilters && (
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {activeFilters.map((f) => (
              <span key={f.key} className="filter-chip" onClick={() => updateParam(f.key, '')} title="Retirer ce filtre">{f.label} ✕</span>
            ))}
            <button type="button" className="secondary" style={{ padding: '2px 10px', fontSize: 12 }} onClick={resetFilters}>Tout effacer</button>
          </div>
        )
      )}

      <div className="panel">
        <div className="muted" style={{ marginBottom: 8 }}>{view === 'grouped' ? `${total} contenu(s) · ${totalTorrents} torrent(s)` : `${total} résultat(s)`}</div>
        {!infinite && <div style={{ marginBottom: 10 }}>{pager(false)}</div>}
        <TorrentView items={items} view={view} sort={sort} order={order} onSort={clickColumn} allResults={totalSize === null ? null : { count: totalTorrents, size: totalSize }} catalog={catalog} />
        {infinite
          ? <InfiniteFooter shown={items.length} total={total} loading={loadingList} unit={view === 'grouped' ? 'contenu' : 'résultat'} onMore={() => setScroll({ key: filterKey, page: effPage + 1 })} />
          : <div style={{ marginTop: 12 }}>{pager(true)}</div>}
      </div>

      {items.length === 0 && !uploaderId && <Recommended title="🔎 Rien trouvé ? Tu pourrais aimer" subtitle="Selon ton historique" />}

    </div>
  );
}

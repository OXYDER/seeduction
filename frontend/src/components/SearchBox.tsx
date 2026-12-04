import Nick from './Nick';
import MetaChips from './MetaChips';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import Avatar from './Avatar';
import { CATEGORY_STYLE } from './Layout';
import { TYPE_LABEL } from '../lib/entityLabels';
import { displayRank } from '../lib/memberClass';
import { ROLE_LABEL } from './StaffUserPanel';
import { clearSearchHistory, readSearchHistory, removeSearch } from '../lib/searchHistory';
import { thumb } from '../lib/thumb';

export type EntityGroup = 'actors' | 'directors' | 'producers' | 'genres' | 'creators';
export type SuggestScope = 'torrents' | 'users' | 'categories' | 'entities' | 'topics' | EntityGroup;
const ENTITY_GROUPS: EntityGroup[] = ['actors', 'directors', 'producers', 'genres', 'creators'];

const GROUP_LABEL: Record<SuggestScope, string> = {
  torrents: 'Torrents', users: 'Membres', categories: 'Catégories', entities: 'Acteurs, studios, artistes...', topics: 'Sujets du forum',
  actors: 'Acteurs', directors: 'Réalisateurs', producers: 'Producteurs et studios', genres: 'Genres', creators: 'Artistes et auteurs',
};

const ROLE_NAME: Record<string, string> = {
  ACTOR: 'Acteur', DIRECTOR: 'Réalisateur', PRODUCER: 'Producteur', WRITER: 'Scénariste', CREATOR: 'Créateur', ARTIST: 'Artiste', AUTHOR: 'Auteur',
  STUDIO: 'Studio', NETWORK: 'Chaîne', LABEL: 'Label', PUBLISHER: 'Éditeur', DEVELOPER: 'Développeur', GENRE: 'Genre', PLATFORM: 'Plateforme',
};

interface Entry { key: string; scope: SuggestScope; data: any }

/**
 * Champ de recherche avec pré-résultats : au fil de la frappe, propose des torrents (avec leur
 * pochette), des membres (avec leur avatar), des catégories, etc. Flèches + Entrée au clavier.
 */
export default function SearchBox({
  value, onChange, scopes = ['torrents', 'users', 'categories'], placeholder, onSubmit, onPickUser, autoFocus, inputStyle, history, trailing,
}: {
  value: string;
  onChange: (v: string) => void;
  scopes?: SuggestScope[];
  placeholder?: string;
  /** Appelé sur Entrée quand aucune suggestion n'est sélectionnée, ou via la dernière ligne « Rechercher ». */
  onSubmit?: (query?: string) => void;
  /** Au clic dans le champ vide, propose l'historique des dernières recherches (moteur du site). */
  history?: boolean;
  /** Si fourni, choisir un membre appelle cette fonction (auto-remplissage) au lieu d'ouvrir son profil. */
  onPickUser?: (user: { id: string; username: string }) => void;
  autoFocus?: boolean;
  inputStyle?: React.CSSProperties;
  /** Boutons placés dans la case, à droite (Ctrl K, Rechercher). */
  trailing?: React.ReactNode;
}) {
  const navigate = useNavigate();
  const [data, setData] = useState<Record<string, any[]>>({});
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [focused, setFocused] = useState(false);
  const [hist, setHist] = useState<string[]>([]);
  const [hActive, setHActive] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const requestId = useRef(0);
  // « entities » est le raccourci de tous les groupes de fiches : acteurs, réalisateurs, producteurs, genres...
  const shown = useMemo(() => (scopes as SuggestScope[]).flatMap((s) => (s === 'entities' ? ENTITY_GROUPS : [s])), [scopes]);
  const scopeKey = shown.join(',');
  // Après avoir choisi une suggestion, le texte est rempli sans rouvrir la liste.
  const suppress = useRef(false);

  useEffect(() => {
    if (suppress.current) { suppress.current = false; return; }
    const q = value.trim();
    if (q.length < 2) { setData({}); setOpen(false); return; }
    const id = ++requestId.current;
    const timer = window.setTimeout(() => {
      api.get('/search/suggest', { params: { q, scopes: scopeKey } })
        .then((r) => { if (id === requestId.current) { setData(r.data); setActive(-1); setOpen(true); } })
        .catch(() => { if (id === requestId.current) setData({}); });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [value, scopeKey]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) { setOpen(false); setFocused(false); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const entries: Entry[] = useMemo(
    () => shown.flatMap((scope) => (data[scope] ?? []).map((d: any) => ({ key: `${scope}:${d.id}`, scope, data: d }))),
    [data, shown],
  );
  const hasSubmitRow = !!onSubmit && value.trim().length >= 2;
  const total = entries.length + (hasSubmitRow ? 1 : 0);

  function pick(entry: Entry) {
    setOpen(false);
    const d = entry.data;
    switch (entry.scope) {
      case 'torrents': navigate(`/torrents/${d.id}`); break;
      case 'users':
        if (onPickUser) { suppress.current = true; onChange(d.username); onPickUser(d); } else navigate(`/users/${d.id}`);
        break;
      case 'categories': navigate(`/browse?categoryId=${d.id}`); break;
      case 'actors': case 'directors': case 'producers': case 'genres': case 'creators': case 'entities': navigate(`/entities/${d.id}`); break;
      case 'topics': navigate(`/forum/topics/${d.id}`); break;
    }
  }

  function submit() {
    setOpen(false);
    setFocused(false);
    onSubmit?.();
  }

  // Champ vide (moins de 2 lettres) : l'historique des recherches remplace les suggestions.
  const showHistory = !!history && focused && value.trim().length < 2 && hist.length > 0;
  function pickHistory(q: string) {
    setFocused(false);
    suppress.current = true;
    onChange(q);
    onSubmit?.(q);
  }
  function dropHistory(q: string) { setHist(removeSearch(q)); setHActive(-1); }
  function wipeHistory() { clearSearchHistory(); setHist([]); setHActive(-1); }

  function onKeyDown(e: React.KeyboardEvent) {
    if (showHistory) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setHActive((a) => (a + 1) % hist.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setHActive((a) => (a <= 0 ? hist.length - 1 : a - 1)); return; }
      if (e.key === 'Escape') { setFocused(false); return; }
      if (e.key === 'Enter' && hActive >= 0) { e.preventDefault(); pickHistory(hist[hActive]); return; }
    }
    if (e.key === 'ArrowDown' && total > 0) { e.preventDefault(); setOpen(true); setActive((a) => (a + 1) % total); }
    else if (e.key === 'ArrowUp' && total > 0) { e.preventDefault(); setActive((a) => (a <= 0 ? total - 1 : a - 1)); }
    else if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'Enter') {
      if (open && active >= 0) {
        e.preventDefault();
        if (active < entries.length) pick(entries[active]); else submit();
      } else if (onSubmit) {
        e.preventDefault();
        submit();
      }
    }
  }

  const renderEntry = (entry: Entry) => {
    const d = entry.data;
    switch (entry.scope) {
      case 'torrents':
        return (
          <>
            {d.coverImage ? <img loading="lazy" decoding="async" src={thumb(d.coverImage, 160)} alt="" className="sb-thumb" /> : <span className="sb-thumb sb-icon">🎬</span>}
            <span className="sb-text">
              <span className="sb-title">{d.name}</span>
              <span className="sb-sub">{[d.matchedTitle ? `aussi : ${d.matchedTitle}` : '', d.category?.name, `${d.seeders} seeder${d.seeders > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</span>
              <MetaChips t={d} limit={7} className="sb-chips" />
            </span>
          </>
        );
      case 'users':
        return (
          <>
            <Avatar user={d} size={30} />
            <span className="sb-text">
              <span className="sb-title"><Nick id={d.id} name={d.username} /></span>
              <span className="sb-sub">{displayRank(d, ROLE_LABEL)}</span>
            </span>
          </>
        );
      case 'categories': {
        const style = CATEGORY_STYLE[d.slug];
        return (
          <>
            {d.imageUrl ? <img loading="lazy" decoding="async" src={thumb(d.imageUrl, 160)} alt="" className="sb-thumb sb-wide" /> : <span className="sb-thumb sb-icon">{style?.icon ?? '📁'}</span>}
            <span className="sb-text">
              <span className="sb-title">{d.name}</span>
              <span className="sb-sub">{d.parent ? `Sous-catégorie de ${d.parent.name}` : 'Catégorie'}</span>
            </span>
          </>
        );
      }
      case 'actors': case 'directors': case 'producers': case 'genres': case 'creators': case 'entities':
        return (
          <>
            {d.imageUrl ? <img loading="lazy" decoding="async" src={thumb(d.imageUrl, 160)} alt="" className="sb-thumb" /> : <span className="sb-thumb sb-icon">{entry.scope === 'genres' ? '🏷️' : d.name.slice(0, 1).toUpperCase()}</span>}
            <span className="sb-text">
              <span className="sb-title">{d.name}</span>
              <span className="sb-sub">{[ROLE_NAME[d.role] ?? TYPE_LABEL[d.type] ?? d.type, d.torrentCount != null ? `${d.torrentCount} torrent${d.torrentCount > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</span>
            </span>
          </>
        );
      case 'topics':
        return (
          <>
            <span className="sb-thumb sb-icon">💬</span>
            <span className="sb-text">
              <span className="sb-title">{d.title}</span>
              <span className="sb-sub">dans {d.category?.name}</span>
            </span>
          </>
        );
    }
  };

  let index = -1;
  return (
    <div className="sb-wrap" ref={wrapRef}>
      <input
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        style={inputStyle}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => {
          if (history) { setHist(readSearchHistory()); setHActive(-1); setFocused(true); }
          if (entries.length > 0) setOpen(true);
        }}
        onBlur={(e) => { if (!wrapRef.current?.contains(e.relatedTarget as Node | null)) setFocused(false); }}
      />
      {trailing && <div className="sb-trailing">{trailing}</div>}
      {showHistory && (
        <div className="sb-menu" role="listbox" aria-label="Recherches récentes">
          <div className="sb-group sb-hist-head">
            <span>🕘 Recherches récentes</span>
            <button type="button" className="sb-hist-clear" onMouseDown={(e) => { e.preventDefault(); wipeHistory(); }}>Effacer</button>
          </div>
          {hist.map((q, i) => (
            <div key={q} role="option" aria-selected={hActive === i} className={`sb-item sb-hist${hActive === i ? ' active' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); pickHistory(q); }} onMouseEnter={() => setHActive(i)}>
              <span className="sb-thumb sb-icon">🔍</span>
              <span className="sb-text"><span className="sb-title">{q}</span></span>
              <button type="button" className="sb-hist-x" title="Retirer de l'historique" aria-label={`Retirer « ${q} » de l'historique`}
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); dropHistory(q); }}>✕</button>
            </div>
          ))}
        </div>
      )}
      {open && total > 0 && (
        <div className="sb-menu" role="listbox">
          {shown.map((scope) => {
            const items = entries.filter((e) => e.scope === scope);
            if (items.length === 0) return null;
            return (
              <div key={scope}>
                <div className="sb-group">{GROUP_LABEL[scope]}</div>
                {items.map((entry) => {
                  index++;
                  const i = index;
                  return (
                    <div
                      key={entry.key}
                      role="option"
                      aria-selected={active === i}
                      className={`sb-item${active === i ? ' active' : ''}`}
                      onMouseDown={(e) => { e.preventDefault(); pick(entry); }}
                      onMouseEnter={() => setActive(i)}
                    >
                      {renderEntry(entry)}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {hasSubmitRow && (
            <div
              className={`sb-item sb-submit${active === entries.length ? ' active' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); submit(); }}
              onMouseEnter={() => setActive(entries.length)}
            >
              🔍 Voir tous les résultats pour « {value.trim()} »
            </div>
          )}
        </div>
      )}
    </div>
  );
}

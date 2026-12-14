import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { timeAgo } from '../lib/time';
import { FavoriteStar } from './TorrentBits';
import EmptyState from './EmptyState';

/** Les favoris gardés depuis Seeduction TV : épisodes de séries, radios, balados et leurs épisodes. */
export interface Media { episodes: any[]; radios: any[]; podcasts: any[]; podcastEpisodes: any[] }
export type MediaTab = keyof Media;

const TYPE: Record<MediaTab, string> = { episodes: 'episode', radios: 'radio', podcasts: 'podcast', podcastEpisodes: 'podcast-episode' };
const EMPTY: Record<MediaTab, [string, string, string]> = {
  episodes: ['📺', 'Aucun épisode gardé', 'Dans Seeduction TV, fais un appui long sur un épisode d’une série, puis « Ajouter aux épisodes favoris ».'],
  radios: ['📻', 'Aucune station gardée', 'Cherche une station ci-dessus, ou fais un appui long sur une station dans Seeduction TV.'],
  podcasts: ['🎙', 'Aucun balado gardé', 'Cherche un balado ci-dessus, ou fais un appui long sur un balado dans Seeduction TV.'],
  podcastEpisodes: ['🎧', 'Aucun épisode de balado gardé', 'Dans Seeduction TV, touche ☆ à côté d’un épisode.'],
};

const place = (s: any) => [s.frequency ? `${s.band === 'am' ? 'AM' : 'FM'} ${String(s.frequency).replace('.', ',')}` : null, s.city ?? (s.province === 'QC' ? 'Québec' : s.province)].filter(Boolean).join(' · ');
const code = (n: number) => String(n).padStart(2, '0');

function row(tab: MediaTab, it: any): { image: string | null; title: React.ReactNode; line: string } {
  if (tab === 'episodes') {
    const number = it.season != null && it.episode != null ? `S${code(it.season)}E${code(it.episode)}` : 'Épisode';
    return { image: it.cover, title: it.torrentId ? <Link to={`/torrents/${it.torrentId}`}>{it.title}</Link> : it.title, line: number };
  }
  if (tab === 'radios') return { image: it.logo, title: it.name, line: place(it) };
  if (tab === 'podcasts') return { image: it.image, title: it.title, line: it.author ?? '' };
  return { image: it.image, title: it.title, line: it.show };
}

/** Chercher une station ou un balado et le garder, sans passer par l'application. */
function AddSearch({ kind, kept, onAdded }: { kind: 'radios' | 'podcasts'; kept: Set<string>; onAdded: () => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<any[] | null>(null);
  const [error, setError] = useState('');

  async function search(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (q.trim().length < 2) return;
    try {
      const r = await api.get(kind === 'radios' ? '/vod/radio/stations' : '/vod/podcasts/list', { params: { q: q.trim() } });
      setFound(r.data.items.slice(0, 12));
    } catch (err: any) { setError(err.response?.data?.message ?? 'La recherche ne répond pas.'); }
  }

  async function add(id: string) {
    try {
      await api.put(`/vod/${kind === 'radios' ? 'radio' : 'podcasts'}/favorites/${encodeURIComponent(id)}`);
      onAdded();
    } catch (err: any) { setError(err.response?.data?.message ?? 'Impossible d’ajouter.'); }
  }

  return (
    <div style={{ marginBottom: 14 }}>
      <form className="row" onSubmit={search} style={{ gap: 8, flexWrap: 'wrap' }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'radios' ? 'Ajouter une station : nom, ville, indicatif…' : 'Ajouter un balado : titre, producteur…'} style={{ flex: 1, minWidth: 220 }} />
        <button type="submit" className="secondary">Chercher</button>
      </form>
      {error && <p className="error">{error}</p>}
      {found && found.length === 0 && <p className="muted">Rien trouvé.</p>}
      {found && found.map((it) => (
        <div key={it.id} className="row" style={{ gap: 10, alignItems: 'center', padding: '6px 0' }}>
          <FavoriteStar active={kept.has(it.id)} onToggle={() => { if (!kept.has(it.id)) void add(it.id); }} />
          <span style={{ minWidth: 0 }}>{kind === 'radios' ? it.name : it.title} <span className="muted">{kind === 'radios' ? place(it) : it.author}</span></span>
        </div>
      ))}
    </div>
  );
}

export default function FavoriteMedia({ tab, media, onChange }: { tab: MediaTab; media: Media; onChange: () => void }) {
  const items = media[tab];
  const [error, setError] = useState('');

  async function remove(ref: string) {
    setError('');
    try { await api.delete(`/favorites/media/${TYPE[tab]}`, { params: { ref } }); onChange(); }
    catch (err: any) { setError(err.response?.data?.message ?? 'Impossible de retirer.'); }
  }

  const [icon, title, hint] = EMPTY[tab];
  return (
    <div className="panel">
      {(tab === 'radios' || tab === 'podcasts') && <AddSearch key={tab} kind={tab} kept={new Set(items.map((i) => i.ref))} onAdded={onChange} />}
      {error && <p className="error">{error}</p>}
      {items.length === 0 && <EmptyState icon={icon} title={title}>{hint}</EmptyState>}
      {items.map((it) => {
        const r = row(tab, it);
        return (
          <div key={it.ref} className="row" style={{ gap: 12, alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--border)' }}>
            <FavoriteStar active onToggle={() => void remove(it.ref)} />
            {r.image && <img src={r.image} alt="" width={44} height={44} style={{ borderRadius: 6, objectFit: 'cover' }} loading="lazy" referrerPolicy="no-referrer" />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div>{r.title}</div>
              <div className="muted" style={{ fontSize: 12 }}>{r.line}</div>
            </div>
            <span className="muted" style={{ fontSize: 12 }}>{it.addedAt ? timeAgo(it.addedAt) : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

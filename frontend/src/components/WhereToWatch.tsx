import { useEffect, useState } from 'react';
import { api } from '../api/client';

interface Place { name: string; logo: string | null; url: string; link: 'direct' | 'search' | 'home' | 'all' }
interface Watch {
  official: { url: string; host: string } | null;
  origin: { name: string; logo: string | null; country: string | null; url: string | null }[];
  offers: { kind: string; providers: Place[] }[];
  allUrl: string | null;
}

const KINDS: Record<string, string> = { flatrate: 'Abonnement', free: 'Gratuit', ads: 'Gratuit avec publicité', rent: 'Location', buy: 'Achat' };
const HINTS: Record<Place['link'], string> = { direct: 'page du titre', search: 'recherche du titre', home: 'accueil du service', all: 'toutes les offres' };

const country = (code: string) => {
  try { return new Intl.DisplayNames(['fr-CA'], { type: 'region' }).of(code) ?? code; } catch { return code; }
};

/** Un lien vers l'extérieur : « noreferrer » pour que la plateforme ne sache pas d'où vient le membre. */
function Chip({ name, logo, url, hint }: { name: string; logo: string | null; url: string | null; hint?: string }) {
  const body = (
    <>
      {logo && <img src={logo} alt="" style={{ width: 34, height: 34, objectFit: 'contain', borderRadius: 6, background: '#fff', flexShrink: 0 }} />}
      <span style={{ display: 'grid', textAlign: 'left' }}>
        <strong>{name}</strong>
        {hint && <span className="muted" style={{ fontSize: 11 }}>{hint}</span>}
      </span>
    </>
  );
  const style: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 6, color: 'inherit', textDecoration: 'none' };
  return url ? <a href={url} target="_blank" rel="noopener noreferrer" style={style}>{body}</a> : <span style={style}>{body}</span>;
}

/** « Où regarder » : la chaîne d'origine, le site officiel et les offres au Canada. Rien ne s'affiche quand on ne sait rien. */
export default function WhereToWatch({ torrentId }: { torrentId: string }) {
  const [watch, setWatch] = useState<Watch | null>(null);
  useEffect(() => {
    let current = true;
    setWatch(null);
    api.get(`/torrents/${torrentId}/watch`).then((r) => { if (current) setWatch(r.data?.watch ?? null); }).catch(() => undefined);
    return () => { current = false; };
  }, [torrentId]);

  if (!watch || (!watch.origin.length && !watch.offers.length && !watch.official)) return null;
  const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' };
  return (
    <div className="panel grid" style={{ gap: 12 }}>
      <h2 style={{ margin: 0 }}>Où regarder</h2>
      {watch.origin.length > 0 && (
        <div>
          <div className="muted" style={{ marginBottom: 6 }}>Chaîne ou plateforme d'origine</div>
          <div style={row}>
            {watch.origin.map((o) => <Chip key={o.name} name={o.name} logo={o.logo} url={o.url} hint={o.country ? country(o.country) : undefined} />)}
          </div>
        </div>
      )}
      {watch.official && (
        <div>
          Site officiel : <a href={watch.official.url} target="_blank" rel="noopener noreferrer">{watch.official.host} ↗</a>
        </div>
      )}
      {watch.offers.length > 0 ? watch.offers.map((o) => (
        <div key={o.kind}>
          <div className="muted" style={{ marginBottom: 6 }}>{KINDS[o.kind] ?? o.kind}</div>
          <div style={row}>
            {o.providers.map((p) => <Chip key={p.name} name={p.name} logo={p.logo} url={p.url} hint={HINTS[p.link]} />)}
          </div>
        </div>
      )) : <div className="muted">Aucune offre connue au Canada pour le moment.</div>}
      {watch.allUrl && <div><a href={watch.allUrl} target="_blank" rel="noopener noreferrer">Toutes les offres avec les liens directs ↗</a></div>}
      {watch.offers.length > 0 && <div className="muted" style={{ fontSize: 11 }}>Offres au Canada : JustWatch, par TMDB. Elles changent avec le temps.</div>}
    </div>
  );
}

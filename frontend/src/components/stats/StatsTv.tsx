import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { formatNumber } from '../../lib/format';
import { Bars, ChartCard, Donut, Section, Tile, gridStyle } from './StatsBits';
import Loading from '../Loading';

export interface TvStats {
  now: { devicesOnline: number; watching: number; playing: number; paused: number; seeding: number; leeching: number };
  users: { total: number; last24h: number; last7d: number; last30d: number };
  devices: { total: number; byKind: Record<string, number>; versions: { version: string; count: number }[] };
  watch: { hours24h: number; hours7d: number; hours30d: number; titles7d: number };
  top: { title: string; kind: string; hours: number }[];
  catalogue: { movies: number; series: number; fresh: number } | null;
}

const KIND_LABEL: Record<string, string> = { phone: 'Téléphones', tablet: 'Tablettes', tv: 'Télés et box' };
const h = (n: number) => `${formatNumber(n)} h`;

/** Chargement des statistiques de Seeduction TV, rafraîchies toutes les 20 s (en ce moment : qui regarde, appareils en ligne...). */
export function useTvStats(everyMs = 20_000) {
  const [data, setData] = useState<TvStats | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let off = false;
    const load = () => api.get('/vod/stats/global').then((r) => { if (!off) { setData(r.data); setError(false); } }).catch(() => { if (!off) setError(true); });
    void load();
    const t = window.setInterval(() => { if (!document.hidden) void load(); }, everyMs);
    return () => { off = true; window.clearInterval(t); };
  }, [everyMs]);
  return { data, error };
}

/** Les tuiles « Seeduction TV », réutilisées par la page Statistiques et par la vue d'ensemble de l'administration. */
export function TvTiles({ s }: { s: TvStats }) {
  return (
    <>
      <Section title="📺 Seeduction TV en ce moment" hint="Mis à jour toutes les 20 secondes.">
        <div className="grid" style={gridStyle(170)}>
          <Tile label="Personnes qui regardent" value={formatNumber(s.now.watching)} tone={s.now.watching ? 'good' : undefined} hint="Lecture active à l'instant" />
          <Tile label="Lectures en cours" value={formatNumber(s.now.playing)} />
          <Tile label="Lectures en pause" value={formatNumber(s.now.paused)} />
          <Tile label="Appareils connectés" value={formatNumber(s.now.devicesOnline)} hint="Application ouverte" />
          <Tile label="Partage en cours" value={formatNumber(s.now.seeding)} hint="Titres partagés par l'application" />
          <Tile label="Téléchargements en cours" value={formatNumber(s.now.leeching)} />
        </div>
      </Section>
      <Section title="Qui utilise Seeduction TV">
        <div className="grid" style={gridStyle(170)}>
          <Tile label="Membres qui l'utilisent" value={formatNumber(s.users.total)} hint="Ont connecté au moins un appareil" />
          <Tile label="Actifs (24 h)" value={formatNumber(s.users.last24h)} />
          <Tile label="Actifs (7 j)" value={formatNumber(s.users.last7d)} />
          <Tile label="Actifs (30 j)" value={formatNumber(s.users.last30d)} />
          <Tile label="Appareils connectés au compte" value={formatNumber(s.devices.total)} />
        </div>
      </Section>
      <Section title="Temps regardé">
        <div className="grid" style={gridStyle(170)}>
          <Tile label="Heures regardées (24 h)" value={h(s.watch.hours24h)} />
          <Tile label="Heures regardées (7 j)" value={h(s.watch.hours7d)} />
          <Tile label="Heures regardées (30 j)" value={h(s.watch.hours30d)} />
          <Tile label="Titres différents (7 j)" value={formatNumber(s.watch.titles7d)} />
          {s.catalogue && <Tile label="Films au catalogue" value={formatNumber(s.catalogue.movies)} />}
          {s.catalogue && <Tile label="Séries au catalogue" value={formatNumber(s.catalogue.series)} />}
          {s.catalogue && <Tile label="Nouveautés (7 j)" value={formatNumber(s.catalogue.fresh)} />}
        </div>
      </Section>
      <div className="grid" style={gridStyle(340)}>
        {Object.keys(s.devices.byKind).length > 0 && (
          <ChartCard title="Appareils par type">
            <Donut data={Object.entries(s.devices.byKind).map(([k, count]) => ({ name: KIND_LABEL[k] ?? k, count }))} />
          </ChartCard>
        )}
        {s.devices.versions.length > 0 && (
          <ChartCard title="Versions de l'application" hint="Appareils par version installée.">
            <Bars data={s.devices.versions.map((v) => ({ name: v.version, count: v.count }))} label="Appareils" height={210} />
          </ChartCard>
        )}
      </div>
      {s.top.length > 0 && (
        <ChartCard title="Les plus regardés cette semaine" hint="Par heures regardées dans l'application.">
          <ol style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 4 }}>
            {s.top.map((t) => <li key={t.title + t.kind}><strong>{t.title}</strong> <span className="muted">· {t.kind === 'serie' ? 'Série' : 'Film'} · {h(t.hours)}</span></li>)}
          </ol>
        </ChartCard>
      )}
    </>
  );
}

/** Onglet « Seeduction TV » de la page Statistiques. */
export default function StatsTv() {
  const { data, error } = useTvStats();
  if (error && !data) return <p className="muted">Statistiques de Seeduction TV indisponibles.</p>;
  if (!data) return <Loading />;
  return <div className="grid" style={{ gap: 18 }}><TvTiles s={data} /></div>;
}

import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { formatBytes, formatNumber } from '../lib/format';
import { Section, Tile, gridStyle } from './stats/StatsBits';
import { TvTiles, useTvStats } from './stats/StatsTv';

interface Full {
  members: { total: number; active24h: number; active7d: number; active30d: number; new7d: number; new30d: number; donors: number; founders: number; staff: number; banned: number };
  torrents: { approved: number; pending: number; dead: number; noSeeders: number; new24h: number; new7d: number; size: string | number; completed: number };
  network: { seeders: number; leechers: number; peers: number; snatches: number; uploaded: string | number; downloaded: string | number };
  activity: { chat24h: number; posts24h: number; comments24h: number; ticketsOpen: number; reportsOpen: number };
}
const n = (v: number) => formatNumber(v);
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)} % des membres` : undefined);

/** « Vue d'ensemble » de l'administration : le maximum de chiffres du site, par thème, avec Seeduction TV. Rafraîchi toutes les 20 s. */
export default function AdminOverviewStats() {
  const [d, setD] = useState<Full | null>(null);
  const { data: tv } = useTvStats();
  useEffect(() => {
    let off = false;
    const load = () => api.get('/admin/stats/full').then((r) => { if (!off) setD(r.data); }).catch(() => undefined);
    void load();
    const t = window.setInterval(() => { if (!document.hidden) void load(); }, 20_000);
    return () => { off = true; window.clearInterval(t); };
  }, []);
  if (!d) return <p className="muted">Chargement des statistiques…</p>;
  const { members: m, torrents: t, network: w, activity: a } = d;
  return (
    <div className="grid" style={{ gap: 18 }}>
      <Section title="👥 Membres">
        <div className="grid" style={gridStyle(170)}>
          <Tile label="Membres" value={n(m.total)} />
          <Tile label="Actifs (24 h)" value={n(m.active24h)} hint={pct(m.active24h, m.total)} />
          <Tile label="Actifs (7 j)" value={n(m.active7d)} hint={pct(m.active7d, m.total)} />
          <Tile label="Actifs (30 j)" value={n(m.active30d)} hint={pct(m.active30d, m.total)} />
          <Tile label="Nouveaux (7 j)" value={n(m.new7d)} />
          <Tile label="Nouveaux (30 j)" value={n(m.new30d)} />
          <Tile label="Donateurs actifs" value={n(m.donors)} />
          <Tile label="Fondateurs" value={n(m.founders)} />
          <Tile label="Équipe" value={n(m.staff)} />
          <Tile label="Bannis" value={n(m.banned)} tone={m.banned ? 'warn' : undefined} />
        </div>
      </Section>
      <Section title="🎞️ Torrents">
        <div className="grid" style={gridStyle(170)}>
          <Tile label="Torrents" value={n(t.approved)} />
          <Tile label="Taille totale" value={formatBytes(t.size)} />
          <Tile label="Ajoutés (24 h)" value={n(t.new24h)} />
          <Tile label="Ajoutés (7 j)" value={n(t.new7d)} />
          <Tile label="Téléchargements complétés" value={n(t.completed)} />
          <Tile label="En attente de modération" value={n(t.pending)} tone={t.pending ? 'warn' : 'good'} />
          <Tile label="Sans seeder" value={n(t.noSeeders)} tone={t.noSeeders ? 'warn' : 'good'} hint="À réanimer" />
          <Tile label="Morts" value={n(t.dead)} />
        </div>
      </Section>
      <Section title="🌐 Réseau">
        <div className="grid" style={gridStyle(170)}>
          <Tile label="Seeders" value={n(w.seeders)} tone="good" />
          <Tile label="Leechers" value={n(w.leechers)} />
          <Tile label="Peers actifs" value={n(w.peers)} />
          <Tile label="Téléchargements (total)" value={n(w.snatches)} />
          <Tile label="Envoyé (membres)" value={formatBytes(w.uploaded)} />
          <Tile label="Téléchargé (membres)" value={formatBytes(w.downloaded)} />
        </div>
      </Section>
      <Section title="💬 Activité (24 h)">
        <div className="grid" style={gridStyle(170)}>
          <Tile label="Messages du chat" value={n(a.chat24h)} />
          <Tile label="Messages du forum" value={n(a.posts24h)} />
          <Tile label="Commentaires de torrents" value={n(a.comments24h)} />
          <Tile label="Billets de support ouverts" value={n(a.ticketsOpen)} tone={a.ticketsOpen ? 'warn' : undefined} />
          <Tile label="Reports ouverts" value={n(a.reportsOpen)} tone={a.reportsOpen ? 'bad' : 'good'} />
        </div>
      </Section>
      {tv && <TvTiles s={tv} />}
    </div>
  );
}

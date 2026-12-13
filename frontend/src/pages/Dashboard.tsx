import { useSnapshot } from '../lib/snapshot';
import Emo from '../components/Emo';
import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api } from '../api/client';
import Nick from '../components/Nick';
import UserLink from '../components/UserLink';
import { useAuthStore } from '../store/auth';
import { formatBytes, formatNumber } from '../lib/format';
import { timeAgo } from '../lib/time';
import NewsPanel from '../components/NewsPanel';
import TelegramCard from '../components/TelegramCard';
import ModerationRail from '../components/ModerationRail';
import HomeStreaming from '../components/HomeStreaming';
import ContinueWatching from '../components/ContinueWatching';
import HolidayRows from '../components/HolidayRows';
import { useTheme } from '../lib/theme';
import TorrentLink from '../components/TorrentLink';
import { getRankInfo } from '../lib/rank';
import { CATEGORY_STYLE, type LayoutContext } from '../components/Layout';
import FlTag from '../components/FlTag';

interface Announcement {
  id: string;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: string;
}

interface TopUploader {
  id: string;
  username: string;
  uploaded: string;
}

interface GlobalStats {
  totalUsers: number;
  totalTorrents: number;
  totalSeeders: number;
  totalLeechers: number;
  totalPeers: number;
  totalTraffic: string;
  /** Membres en ligne (envoyé par le serveur). */
  online?: number;
}

function ClassicDashboard() {
  const { profile } = useOutletContext<LayoutContext>();
  const user = useAuthStore((s) => s.user);
  const [torrents, setTorrents] = useSnapshot<any[]>('dash.torrents', []);
  const [topUploaders, setTopUploaders] = useSnapshot<TopUploader[]>('dash.uploaders', []);
  const [stats, setStats] = useSnapshot<GlobalStats | null>('dash.stats', null);

  useEffect(() => {
    api.get('/torrents', { params: { pageSize: 20 } }).then((r) => {
      const sorted = [...r.data.items].sort((a, b) => b.seeders - a.seeders);
      setTorrents(sorted.slice(0, 5));
    });
    api.get('/users/leaderboard', { params: { limit: 5 } }).then((r) => setTopUploaders(r.data)).catch(() => {});
    api.get('/stats/global').then((r) => setStats(r.data)).catch(() => {});
  }, []);

  const rank = profile ? getRankInfo(profile.uploaded) : null;

  return (
    <div className="grid">
      <ModerationRail />
      <ContinueWatching />
      <HolidayRows />
      <div className="hero ornate-frame">
        <div className="hero-top">
          <div className="hero-content">
            <div className="hero-eyebrow">REJOIGNEZ</div>
            <h2>LA LÉGENDE</h2>
            <div className="ornate-divider" style={{ maxWidth: 260 }} />
            <p>Le tracker privé le plus élite jamais créé.</p>
            <Link to={user ? '/browse' : '/register'}>
              <button className="hero-cta">{user ? 'Parcourir les torrents' : 'Devenir légendaire'}</button>
            </Link>
          </div>
          <div className="hero-logo"><img loading="lazy" decoding="async" src="/logo-full.png" alt="Seeduction" /></div>
        </div>
        <div className="hero-features">
          <div className="hero-feature"><span className="hero-feature-icon">👥</span><div><strong>Communauté d'élite</strong>Membres triés sur le volet</div></div>
          <div className="hero-feature"><span className="hero-feature-icon">⚡</span><div><strong>Rapide &amp; sécurisé</strong>Haute vitesse &amp; chiffrement</div></div>
          <div className="hero-feature"><span className="hero-feature-icon">🎬</span><div><strong>Contenu exclusif</strong>Ce que les autres n'ont pas</div></div>
          <div className="hero-feature"><span className="hero-feature-icon">🛡️</span><div><strong>Tolérance zéro</strong>Pour leechers &amp; tricheurs</div></div>
        </div>
      </div>

      <div className="dashboard-grid">
        <div className="grid col-left">
          {profile && rank && (
            <div className="panel ornate">
              <div className="row" style={{ gap: 14 }}>
                <div className="avatar-ring">
                  <div style={{
                    width: 44, height: 44, borderRadius: 4,
                    background: 'var(--bg-panel)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 18, fontWeight: 700, color: 'var(--gold-bright)',
                  }}>
                    {profile.username[0]?.toUpperCase()}
                  </div>
                </div>
                <div>
                  <strong><Nick id={profile.id} name={profile.username} /></strong>{' '}
                  {['ADMIN', 'OWNER', 'MODERATOR', 'SUPER_MODERATOR'].includes(profile.role) && '👑'}
                  <div className="muted">{rank.title}</div>
                </div>
              </div>

              <div className="ornate-divider" />

              <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <span className="stat-trend up">▲</span>
                  <div className="muted">RATIO</div>
                  <strong style={{ color: 'var(--gold-bright)' }}>{profile.ratio != null ? profile.ratio.toFixed(2) : '∞'}</strong>
                </div>
                <div>
                  <span className="stat-trend up">▲</span>
                  <div className="muted">POINTS</div>
                  <strong style={{ color: 'var(--gold-bright)' }}>{formatNumber(Math.round(profile.bonusPoints))}</strong>
                </div>
                <div>
                  <span className="stat-trend up">▲</span>
                  <div className="muted">UPLOAD</div>
                  <strong style={{ color: 'var(--gold-bright)' }}>{formatBytes(profile.uploaded)}</strong>
                </div>
                <div>
                  <span className="stat-trend down">▼</span>
                  <div className="muted">TÉLÉCHARGÉ</div>
                  <strong style={{ color: 'var(--gold-bright)' }}>{formatBytes(profile.downloaded)}</strong>
                </div>
              </div>

              {rank.next && (
                <>
                  <div className="ornate-divider" />
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="muted">Prochain rang : {rank.next}</span>
                    <span style={{ color: 'var(--gold-bright)', fontWeight: 700 }}>{rank.progressPercent}%</span>
                  </div>
                  <div className="rank-progress">
                    <div className="rank-progress-fill" style={{ width: `${rank.progressPercent}%` }} />
                  </div>
                </>
              )}
            </div>
          )}

          <div className="panel">
            <div className="panel-title">Menu principal</div>
            <div className="sidebar-menu">
              <Link to="/"><span className="icon">🏠</span><span className="label">Tableau de bord</span></Link>
              <Link to="/browse"><span className="icon">📦</span><span className="label">Torrents</span></Link>
              <Link to="/news"><span className="icon">📰</span><span className="label">Nouvelles</span></Link>
              <Link to="/requests"><span className="icon">💬</span><span className="label">Demandes</span></Link>
              <Link to="/forum"><span className="icon">👥</span><span className="label">Forums</span></Link>
              <Link to="/leaderboard"><span className="icon">🏆</span><span className="label">Top 100</span></Link>
              <Link to="/hall-of-fame"><span className="icon">🎖️</span><span className="label">Hall of Fame</span></Link>
              <Link to="/profile"><span className="icon">👤</span><span className="label">Mon profil</span></Link>
              {user && <Link to={`/browse?uploaderId=${user.id}`}><span className="icon">⬆️</span><span className="label">Mes uploads</span></Link>}
              <Link to="/referrals">
                <span className="icon">✉️</span>
                <span className="label">Invitations</span>
                {profile && <span className="pill">{profile._count.invitees}</span>}
              </Link>
              <Link to="/wiki"><span className="icon">📖</span><span className="label">Wiki</span></Link>
            </div>
          </div>
        </div>

        <div className="col-center grid" style={{ gap: 16, alignContent: 'start' }}>
          <NewsPanel />
          <TelegramCard />
          <div className="panel">
          <div className="panel-title"><span className="title-icon"><Emo e="🏆" size={16} /></span>Torrents en vedette</div>
          <table>
            <thead>
              <tr><th>Nom</th><th>Catégorie</th><th>Taille</th><th>Ajouté</th><th>Seed</th><th>Leech</th></tr>
            </thead>
            <tbody>
              {torrents.map((t) => {
                const catStyle = t.category?.slug ? CATEGORY_STYLE[t.category.slug] : undefined;
                return (
                <tr key={t.id}>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      <span className="category-swatch" style={{ background: `${(catStyle?.color ?? '#e0b84a')}26` }}>
                        {catStyle?.icon ?? '📦'}
                      </span>
                      <span>
                        <TorrentLink torrent={t} thumb={false} />{' '}
                        {timeAgo(t.createdAt) === "à l'instant" && <span className="badge new">NEW</span>}{' '}
                        <FlTag t={t} />
                      </span>
                    </div>
                  </td>
                  <td className="muted">{t.category?.name}</td>
                  <td className="muted">{formatBytes(t.size)}</td>
                  <td className="muted">{timeAgo(t.createdAt)}</td>
                  <td style={{ color: 'var(--success)' }}>{t.seeders}</td>
                  <td style={{ color: 'var(--danger)' }}>{t.leechers}</td>
                </tr>
                );
              })}
              {torrents.length === 0 && (
                <tr><td colSpan={6} className="muted">Aucun torrent pour l'instant.</td></tr>
              )}
            </tbody>
          </table>
          <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
            <Link to="/browse"><button className="secondary">Voir tous les torrents</button></Link>
          </div>
          </div>
        </div>

        <div className="grid col-right">
          <div className="panel">
            <div className="panel-title"><span className="title-icon"><Emo e="👑" size={16} /></span>Top uploaders</div>
            {topUploaders.map((u, i) => (
              <div key={u.id} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                <span className="row" style={{ gap: 8 }}>
                  <span className={`rank-badge ${i === 0 ? 'gold' : ''}`}>{i + 1}</span>
                  <UserLink user={u} />
                </span>
                <span className="muted">{formatBytes(u.uploaded)}</span>
              </div>
            ))}
            {topUploaders.length === 0 && <p className="muted">Aucun membre pour l'instant.</p>}
            <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
              <Link to="/leaderboard"><button className="secondary">Voir le classement</button></Link>
            </div>
          </div>
        </div>
      </div>

      {stats && (
        <div className="footer-stats ornate-frame">
          {([
            ['👥', formatNumber(stats.totalUsers), 'Utilisateurs', '/members', false],
            ['🟢', formatNumber(stats.online ?? 0), 'En ligne', '/members?view=online', false],
            ['📦', formatNumber(stats.totalTorrents), 'Torrents', '/browse', true],
            ['🌱', formatNumber(stats.totalSeeders), 'Seeders', '/members?view=seeders', false],
            ['📥', formatNumber(stats.totalLeechers), 'Leechers', '', false],
            ['🔗', formatNumber(stats.totalPeers), 'Pairs', '', false],
            ['📊', formatBytes(stats.totalTraffic), 'Trafic total', '/stats', false],
          ] as [string, string, string, string, boolean][]).map(([icon, n, label, to, everyone]) => {
            const inner = <><div className="icon"><Emo e={icon} size={26} /></div><div className="n">{n}</div><div className="l">{label}</div></>;
            // Réservé à l'équipe, sauf les torrents (accessibles aux membres connectés).
            const allowed = !!to && !!user && (everyone || ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(user.role));
            return allowed ? <Link key={label} to={to} className="item" title={`Voir : ${label}`}>{inner}</Link> : <div key={label} className="item">{inner}</div>;
          })}
        </div>
      )}
    </div>
  );
}

/** Accueil : mise en page « streaming » avec le thème Prestige, tableau de bord classique avec les autres thèmes. */
export default function Dashboard() {
  const theme = useTheme();
  return theme === 'prestige' ? <HomeStreaming /> : <ClassicDashboard />;
}

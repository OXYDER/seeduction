/**
 * « Tendances du moment » : les titres que les membres regardent vraiment ces derniers jours (donc, naturellement, ceux de la saison : films de Noël en décembre,
 * d'Halloween en octobre…). Un visionnement = une position enregistrée d'au moins MIN_WATCHED_SECONDS ; un membre compte une seule fois par contenu, et son
 * poids baisse de moitié tous les HALF_LIFE_DAYS jours, si bien que le palmarès suit l'actualité des derniers jours sans attendre des semaines.
 */
export const TREND_WINDOW_DAYS = 14;
export const HALF_LIFE_DAYS = 3;
export const MIN_WATCHED_SECONDS = 120;

export interface WatchEvent { userId: string; torrentId: string; groupKey: string; at: Date | number }
export interface TrendEntry { groupKey: string; torrentId: string; score: number; viewers: number }

/** Les contenus classés par popularité récente ; `torrentId` est la version la plus regardée du contenu. Un seul membre ne suffit pas à lancer une tendance tant qu'il y en a assez d'autres. */
export function rankTrends(events: WatchEvent[], now = Date.now(), want = 12): TrendEntry[] {
  const horizon = TREND_WINDOW_DAYS * 86_400_000;
  const perGroup = new Map<string, { byUser: Map<string, number>; byTorrent: Map<string, number> }>();
  for (const e of events) {
    const age = now - new Date(e.at).getTime();
    if (!(age >= -60_000) || age > horizon) continue;
    const w = Math.pow(0.5, Math.max(0, age) / (HALF_LIFE_DAYS * 86_400_000));
    const g = perGroup.get(e.groupKey) ?? { byUser: new Map(), byTorrent: new Map() };
    g.byUser.set(e.userId, Math.max(g.byUser.get(e.userId) ?? 0, w));
    g.byTorrent.set(e.torrentId, (g.byTorrent.get(e.torrentId) ?? 0) + w);
    perGroup.set(e.groupKey, g);
  }
  const all: TrendEntry[] = [...perGroup].map(([groupKey, g]) => ({
    groupKey,
    torrentId: [...g.byTorrent].sort((a, b) => b[1] - a[1])[0][0],
    score: [...g.byUser.values()].reduce((a, b) => a + b, 0),
    viewers: g.byUser.size,
  })).sort((a, b) => b.score - a.score || b.viewers - a.viewers || a.groupKey.localeCompare(b.groupKey));
  // Au moins deux membres : une vraie tendance. Si ça ne remplit pas la rangée (petite communauté), on complète par les titres d'un seul membre.
  const real = all.filter((x) => x.viewers >= 2);
  return (real.length >= 6 ? real : [...real, ...all.filter((x) => x.viewers < 2)]).slice(0, want);
}

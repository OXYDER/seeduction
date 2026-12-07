/**
 * « Tendances du moment » : les titres que les membres regardent vraiment ces derniers jours (donc, naturellement, ceux de la saison : films de Noël en décembre,
 * d'Halloween en octobre…). Un visionnement = une position enregistrée d'au moins MIN_WATCHED_SECONDS ; un membre compte une seule fois par contenu, et son
 * poids baisse de moitié tous les HALF_LIFE_DAYS jours, si bien que le palmarès suit l'actualité des derniers jours sans attendre des semaines.
 */
export const TREND_WINDOW_DAYS = 14;
export const HALF_LIFE_DAYS = 3;
export const MIN_WATCHED_SECONDS = 120;

export interface WatchEvent { userId: string; torrentId: string; groupKey: string; at: Date | number }
export interface TrendEntry { groupKey: string; torrentId: string; score: number; viewers: number; /** Poids des palmarès externes (TMDB, Trakt) : 0 si le titre n'y figure pas. */ external?: number }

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

/** Un titre du catalogue qui figure dans un palmarès externe : `weight` vaut 1 en tête de liste et baisse avec le rang, additionné d'une liste à l'autre. */
export interface ExternalHit { groupKey: string; torrentId: string; weight: number }

/** Poids d'un rang (0 = premier) dans un palmarès externe : 1 en tête, ~0,5 au 7e rang, ~0,25 au 20e. */
export const rankWeight = (rank: number) => 1 / (1 + Math.max(0, rank) * 0.15);

const INTERNAL_SHARE = 1.2; // ce que les membres regardent vraiment compte un peu plus qu'un palmarès mondial
const EXTERNAL_CAP = 2;

/**
 * Réunit ce que les membres regardent et les palmarès externes (TMDB, Trakt) : un titre du catalogue qui figure dans les deux passe devant ; un titre absent du catalogue n'existe pas ici,
 * et un titre qui n'est que dans un palmarès externe reste proposé (c'est la tendance du moment dans le monde). Le résultat est classé du plus au moins en vue.
 */
export function mergeTrends(internal: TrendEntry[], external: ExternalHit[], want = 60): TrendEntry[] {
  const top = Math.max(0, ...internal.map((x) => x.score));
  const by = new Map<string, TrendEntry>();
  for (const e of internal) by.set(e.groupKey, { ...e, external: 0, score: top > 0 ? (e.score / top) * INTERNAL_SHARE : 0 });
  for (const h of external) {
    const cur = by.get(h.groupKey);
    if (cur) cur.external = Math.min(EXTERNAL_CAP, (cur.external ?? 0) + h.weight);
    else by.set(h.groupKey, { groupKey: h.groupKey, torrentId: h.torrentId, score: 0, viewers: 0, external: Math.min(EXTERNAL_CAP, h.weight) });
  }
  return [...by.values()]
    .map((e) => ({ ...e, score: e.score + (e.external ?? 0) }))
    .sort((a, b) => b.score - a.score || b.viewers - a.viewers || a.groupKey.localeCompare(b.groupKey))
    .slice(0, want);
}

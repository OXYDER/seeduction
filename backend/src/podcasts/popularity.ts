/**
 * Ce que les membres écoutent, sans dire qui : un titre n'est « populaire » qu'à partir de trois foyers (un compte et ses profils famille comptent
 * pour un), sinon on devinerait dans une petite communauté qui écoute quoi.
 */
export const MIN_HOMES = 3;
const WINDOW = 90 * 86_400_000;
const CACHE = 3600_000;

export interface Popular { id: string; homes: number }

async function count(prisma: any, rows: { userId: string; id: string }[]): Promise<Popular[]> {
  if (!rows.length) return [];
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, parentId: true } });
  const home = new Map<string, string>(users.map((u: any) => [u.id, u.parentId ?? u.id]));
  const by = new Map<string, Set<string>>();
  for (const r of rows) {
    const who = home.get(r.userId);
    if (!who) continue;
    if (!by.has(r.id)) by.set(r.id, new Set());
    by.get(r.id)!.add(who);
  }
  return [...by].map(([id, homes]) => ({ id, homes: homes.size })).filter((p) => p.homes >= MIN_HOMES).sort((a, b) => b.homes - a.homes || a.id.localeCompare(b.id));
}

const memo = new WeakMap<object, Map<string, { at: number; value: Popular[] }>>();

async function cached(prisma: any, key: string, read: () => Promise<{ userId: string; id: string }[]>): Promise<Popular[]> {
  if (!memo.has(prisma)) memo.set(prisma, new Map());
  const known = memo.get(prisma)!.get(key);
  if (known && Date.now() - known.at < CACHE) return known.value;
  const value = await count(prisma, await read());
  memo.get(prisma)!.set(key, { at: Date.now(), value });
  return value;
}

export function popularPodcasts(prisma: any): Promise<Popular[]> {
  return cached(prisma, 'podcasts', async () => {
    const [heard, favorites] = await Promise.all([
      prisma.podcastProgress.findMany({ where: { updatedAt: { gt: new Date(Date.now() - WINDOW) } }, select: { userId: true, podcastId: true } }),
      prisma.podcastFavorite.findMany({ select: { userId: true, podcastId: true } }),
    ]);
    return [...heard, ...favorites].map((r: any) => ({ userId: r.userId, id: r.podcastId }));
  });
}

export function popularStations(prisma: any): Promise<Popular[]> {
  return cached(prisma, 'radios', async () => {
    const [heard, favorites] = await Promise.all([
      prisma.radioListen.findMany({ where: { lastAt: { gt: new Date(Date.now() - WINDOW) } }, select: { userId: true, stationId: true } }),
      prisma.radioFavorite.findMany({ select: { userId: true, stationId: true } }),
    ]);
    return [...heard, ...favorites].map((r: any) => ({ userId: r.userId, id: r.stationId }));
  });
}

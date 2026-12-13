import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { AdultService } from '../adult/adult.service';
import { kindOf, sharedGenres, SimInfo, similarityTo } from '../common/utils/title-similarity';
import { LIST_SELECT, attachListExtras, toListRow } from './torrents.service';
import { trendingRanking } from './trending-source';

/**
 * Importance d'un lien (acteur, réalisateur, studio...) dans le profil de goûts : un réalisateur ou un artiste dit
 * plus sur les goûts de quelqu'un qu'un acteur parmi vingt, ou qu'un simple genre partagé par tout le catalogue.
 */
const ROLE_WEIGHT: Record<string, number> = {
  DIRECTOR: 3, CREATOR: 3, ARTIST: 3, AUTHOR: 3, DEVELOPER: 2, ACTOR: 1.5, WRITER: 1.5, STUDIO: 1.5, LABEL: 1.5,
  NETWORK: 1.5, PRODUCER: 1, PUBLISHER: 1, GENRE: 1, PLATFORM: 1,
};
const ROLE_PHRASE: Record<string, string> = {
  DIRECTOR: 'Réalisé par', ACTOR: 'Avec', ARTIST: 'De', AUTHOR: 'De', CREATOR: 'Créé par', STUDIO: 'Du studio', LABEL: 'Du label',
  DEVELOPER: 'Du studio', PUBLISHER: 'Chez', NETWORK: 'Sur', WRITER: 'Écrit par', PRODUCER: 'Produit par',
};

const CACHE_MS = 90_000;

interface Candidate {
  id: string; name: string; categoryId: string; genres: string[]; language: string | null; origin: string | null;
  seeders: number; freeleech: boolean; createdAt: Date; metaSource: string | null; metaExternalId: string | null;
  entities: { entityId: string; role: string; entity: { name: string } }[];
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Titre lisible d'un nom de release : « Blade.Runner.2049.2017.1080p.WEB » devient « Blade Runner 2049 (2017) ». */
export function cleanTitle(name: string): string {
  const flat = name.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(.+?)\s+((?:19|20)\d{2})(?=\s|$)(?!.*\s(?:19|20)\d{2}(?=\s|$))/.exec(flat);
  if (m) return `${m[1]} (${m[2]})`;
  const cut = /\s(?:480p|576p|720p|1080p|2160p|4k|uhd|s\d{1,2}(?:e\d{1,3})?)(?=\s|$)/i.exec(flat);
  return (cut ? flat.slice(0, cut.index) : flat).slice(0, 80).trim();
}

/** Petit hachage stable (0..1) pour varier légèrement l'ordre d'un jour à l'autre sans jamais le rendre aléatoire en cours de journée. */
function dailyJitter(id: string) {
  const day = Math.floor(Date.now() / 86_400_000);
  let h = day;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

/** Valeurs d'une table de scores ramenées entre -1 et 1 (pour pouvoir additionner genres, acteurs, catégories sur une même échelle). */
function normalize<K>(map: Map<K, number>) {
  let max = 0;
  for (const v of map.values()) max = Math.max(max, Math.abs(v));
  const out = new Map<K, number>();
  if (max === 0) return out;
  for (const [k, v] of map) out.set(k, v / max);
  return out;
}

/**
 * « Offres » de torrents basées sur l'historique d'activité du membre : ce qu'il a téléchargé, regardé dans le lecteur,
 * mis de côté, remercié, noté, rangé dans une collection ou ce qu'il seede en ce moment, plus les acteurs / studios /
 * genres qu'il suit. Chaque signal pèse différemment (regarder > mettre de côté > simplement télécharger) et une mauvaise
 * note compte contre. Le profil ainsi construit (acteurs, réalisateurs, genres, catégories, langue, origine) sert à noter
 * les torrents que le membre n'a pas encore, avec un petit coup de pouce aux torrents bien seedés, récents ou freeleech.
 * Sur une fiche torrent, ce torrent précis pèse très lourd (« dans la même veine »). Chaque résultat porte un `reason`
 * lisible. Les contenus déjà vus (même autre version de la même fiche) et le contenu adulte masqué sont exclus.
 */
@Injectable()
export class RecommendationsService {
  private cache = new Map<string, { at: number; data: any[] }>();

  constructor(private prisma: PrismaService, private adult: AdultService) {}

  async forUser(userId: string, opts: { basedOn?: string; limit?: number } = {}) {
    const limit = clamp(Math.floor(opts.limit ?? 18), 1, 40);
    const key = `${userId}|${opts.basedOn ?? ''}|${limit}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
    const data = await this.compute(userId, opts.basedOn, limit);
    this.cache.set(key, { at: Date.now(), data });
    if (this.cache.size > 500) for (const k of [...this.cache.keys()].slice(0, 100)) this.cache.delete(k);
    return data;
  }

  /** Les rangées des fêtes en cours, comme des listes de torrents du site, sans le contenu masqué pour ce membre. */
  async eventRows(rows: { key: string; title: string; more: string; ids: string[] }[]) {
    return Promise.all(rows.map(async (r) => ({ key: r.key, title: r.title, more: r.more, items: await this.hydrate(r.ids.slice(0, 24).map((id) => ({ id, reason: '' }))) })));
  }

  /** Tout le catalogue d'une fête, par pages ; null quand elle n'est pas en cours. */
  async eventPage(row: { key: string; title: string; name: string; icon: string; all: string[] } | undefined, page: number) {
    if (!row) return null;
    const n = Math.max(1, Math.floor(page) || 1);
    const items = await this.hydrate(row.all.slice((n - 1) * 48, n * 48).map((id) => ({ id, reason: '' })));
    return { key: row.key, title: row.title, name: row.name, icon: row.icon, total: row.all.length, items };
  }

  /** « Tendances du moment » : ce que les membres regardent ces derniers jours, avec les palmarès de TMDB (et Trakt) ; sans le contenu adulte masqué pour ce membre. */
  async trending(userId: string, limit = 18) {
    const [ranked, hidden] = await Promise.all([trendingRanking(this.prisma), this.adult.hiddenFor(userId)]);
    if (!ranked.length) return [];
    const ok = new Set((await this.prisma.torrent.findMany({
      where: { id: { in: ranked.map((x) => x.torrentId) }, ...(hidden.length ? { categoryId: { notIn: hidden } } : {}) }, select: { id: true },
    })).map((r) => r.id));
    return this.hydrate(ranked.filter((x) => ok.has(x.torrentId)).slice(0, clamp(Math.floor(limit), 1, 40)).map((x) => ({ id: x.torrentId, reason: x.viewers >= 2 ? `Regardé par ${x.viewers} membres ces derniers jours` : x.viewers === 1 ? 'Regardé ces derniers jours' : 'En tendance en ce moment' })));
  }

  /**
   * « Parce que tu as aimé… » : prend un titre que le membre a aimé (mis en favori, bien noté, aimé, ou regardé plus de 10 minutes),
   * un peu différent d'un jour à l'autre, et propose ce qui lui ressemble. Rien du tout si l'historique ne permet pas d'offres plus précises
   * que « populaire en ce moment ».
   */
  async because(userId: string) {
    const [hidden, favs, ratings, plays, likes] = await Promise.all([
      this.adult.hiddenFor(userId),
      this.prisma.favorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 12, select: { torrentId: true } }),
      this.prisma.torrentRating.findMany({ where: { userId, score: { gte: 4 } }, orderBy: { updatedAt: 'desc' }, take: 12, select: { torrentId: true } }),
      this.prisma.playbackPosition.findMany({ where: { userId, positionSeconds: { gt: 600 } }, orderBy: { updatedAt: 'desc' }, take: 12, select: { torrentId: true } }),
      this.prisma.torrentLike.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 12, select: { torrentId: true } }),
    ]);
    const ids = [...new Set([...favs, ...ratings, ...plays, ...likes].map((x) => x.torrentId))];
    if (ids.length === 0) return { based: null, items: [] };
    const rows = await this.prisma.torrent.findMany({ where: { id: { in: ids }, ...(hidden.length ? { categoryId: { notIn: hidden } } : {}) }, select: { id: true, name: true } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const anchors = ids.filter((id) => byId.has(id)).slice(0, 6);
    if (anchors.length === 0) return { based: null, items: [] };
    const start = Math.floor(Date.now() / 86_400_000) % anchors.length;
    for (let i = 0; i < Math.min(3, anchors.length); i++) {
      const anchor = byId.get(anchors[(start + i) % anchors.length])!;
      const items = (await this.forUser(userId, { basedOn: anchor.id, limit: 14 })).filter((x: any) => x.reason !== 'Populaire en ce moment');
      if (items.length >= 4) return { based: { id: anchor.id, title: cleanTitle(anchor.name) }, items };
    }
    return { based: null, items: [] };
  }

  /**
   * « Parce que tu as regardé… » : à partir du dernier titre vraiment regardé (plus de 10 minutes) qui donne assez de propositions proches.
   * Jamais à partir d'un titre adulte : son nom serait affiché à l'accueil.
   */
  async afterWatching(userId: string) {
    const adult = await this.adult.adultCategoryIds();
    const plays = await this.prisma.playbackPosition.findMany({
      where: { userId, positionSeconds: { gt: 600 }, ...(adult.length ? { torrent: { categoryId: { notIn: adult } } } : {}) },
      orderBy: { updatedAt: 'desc' }, take: 3, select: { torrentId: true, torrent: { select: { name: true } } },
    });
    for (const p of plays) {
      const items = (await this.forUser(userId, { basedOn: p.torrentId, limit: 24 })).filter((x: any) => x.reason !== 'Populaire en ce moment');
      if (items.length >= 4) return { based: { id: p.torrentId, title: cleanTitle(p.torrent.name) }, items };
    }
    return { based: null, items: [] as any[] };
  }

  private async compute(userId: string, basedOn: string | undefined, limit: number) {
    const [hidden, snatches, favs, likes, ratings, plays, collItems, peers, follows] = await Promise.all([
      this.adult.hiddenFor(userId),
      this.prisma.snatch.findMany({ where: { userId }, orderBy: { completedAt: 'desc' }, take: 60, select: { torrentId: true } }),
      this.prisma.favorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 60, select: { torrentId: true } }),
      this.prisma.torrentLike.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 60, select: { torrentId: true } }),
      this.prisma.torrentRating.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take: 60, select: { torrentId: true, score: true } }),
      this.prisma.playbackPosition.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take: 120, select: { torrentId: true, positionSeconds: true } }),
      this.prisma.collectionItem.findMany({ where: { addedById: userId }, orderBy: { addedAt: 'desc' }, take: 40, select: { torrentId: true } }),
      this.prisma.peer.findMany({ where: { userId }, orderBy: { lastAnnounceAt: 'desc' }, take: 30, select: { torrentId: true } }),
      this.prisma.entityFollow.findMany({ where: { userId }, select: { entityId: true } }),
    ]);

    // Une fiche masquée pour ce membre (contenu adulte désactivé) ne peut pas orienter les offres ni apparaître dans une raison.
    // Sur une fiche, les offres restent dans le même univers : la catégorie principale de la fiche (une série ne propose ni film ni contenu adulte,
    // même si le membre en regarde ailleurs) et seul le goût du membre dans cet univers compte.
    let family: string[] | null = null;
    let baseSim: SimInfo | null = null; // ce à quoi chaque proposition doit ressembler
    if (basedOn) {
      const base = await this.prisma.torrent.findUnique({ where: { id: basedOn }, select: { categoryId: true, status: true, genres: true, metadata: true, category: { select: { id: true, parentId: true, contentKind: true, parent: { select: { contentKind: true } } } } } });
      if (!base || hidden.includes(base.categoryId)) basedOn = undefined;
      else {
        const m = (base.metadata ?? {}) as any;
        baseSim = { kind: kindOf(base.category?.contentKind ?? base.category?.parent?.contentKind, m.kind), genres: base.genres, sagaId: m.collection?.id != null ? String(m.collection.id) : null };
        const top = base.category?.parentId ?? base.categoryId;
        family = (await this.prisma.category.findMany({ where: { OR: [{ id: top }, { parentId: top }] }, select: { id: true } })).map((c) => c.id).filter((id) => !hidden.includes(id));
      }
    }

    // --- Poids de chaque torrent avec lequel le membre a interagi
    const weight = new Map<string, number>();
    const bump = (id: string, w: number) => weight.set(id, (weight.get(id) ?? 0) + w);
    snatches.forEach((s) => bump(s.torrentId, 3));
    favs.forEach((f) => bump(f.torrentId, 3));
    likes.forEach((l) => bump(l.torrentId, 2));
    ratings.forEach((r) => bump(r.torrentId, (r.score - 3) * 1.5));
    plays.forEach((p) => bump(p.torrentId, p.positionSeconds > 120 ? 4 : 1.5));
    collItems.forEach((c) => bump(c.torrentId, 2));
    peers.forEach((p) => bump(p.torrentId, 1.5));
    if (basedOn) bump(basedOn, 10);

    // Tout ce avec quoi le membre a déjà eu affaire ne lui est pas reproposé.
    const known = new Set<string>([...weight.keys()]);
    const followedEntities = follows.map((f) => f.entityId);

    if (weight.size === 0 && followedEntities.length === 0) return this.popular(userId, hidden, limit, family);

    // --- Caractéristiques des torrents du profil
    const signalIds = [...weight.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 200).map(([id]) => id);
    const signalTorrents = await this.prisma.torrent.findMany({
      where: { id: { in: signalIds } },
      select: {
        id: true, name: true, categoryId: true, genres: true, language: true, origin: true, metaSource: true, metaExternalId: true,
        entities: { orderBy: { position: 'asc' }, take: 12, select: { entityId: true, role: true, entity: { select: { name: true } } } },
      },
    });

    const entityRaw = new Map<string, number>();
    const entityName = new Map<string, { name: string; role: string }>();
    const genreRaw = new Map<string, number>();
    const catRaw = new Map<string, number>();
    const langRaw = new Map<string, number>();
    const originRaw = new Map<string, number>();
    const knownMeta = new Set<string>();
    const add = <K,>(m: Map<K, number>, k: K, w: number) => m.set(k, (m.get(k) ?? 0) + w);

    for (const t of signalTorrents) {
      if (family && !family.includes(t.categoryId)) continue; // hors de l'univers de la fiche : n'oriente pas ses offres
      const w = weight.get(t.id) ?? 0;
      if (t.metaSource && t.metaExternalId) knownMeta.add(`${t.metaSource}:${t.metaExternalId}`);
      add(catRaw, t.categoryId, w);
      t.genres.forEach((g) => add(genreRaw, g, w));
      if (t.language) add(langRaw, t.language.toLowerCase(), w);
      if (t.origin) add(originRaw, t.origin, w);
      for (const e of t.entities) {
        add(entityRaw, e.entityId, w * (ROLE_WEIGHT[e.role] ?? 1));
        entityName.set(e.entityId, { name: e.entity.name, role: e.role });
      }
    }
    if (!family) for (const id of followedEntities) add(entityRaw, id, 5); // sur une fiche, seuls comptent les liens de la fiche et de son univers

    const entityScore = normalize(entityRaw);
    const genreScore = normalize(genreRaw);
    const catScore = normalize(catRaw);
    const langScore = normalize(langRaw);
    const originScore = normalize(originRaw);

    const top = <K,>(m: Map<K, number>, n: number) => [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
    const topEntities = top(entityScore, 40);
    const topGenres = top(genreScore, 8);
    const topCats = top(catScore, 5);
    if (topEntities.length === 0 && topGenres.length === 0 && topCats.length === 0) return this.popular(userId, hidden, limit, family);

    // --- Candidats : un mélange des plus seedés et des plus récents qui touchent au profil
    const baseWhere = {
      status: 'APPROVED' as const,
      id: { notIn: [...known] },
      uploaderId: { not: userId },
      ...(family ? { categoryId: { in: family } } : hidden.length ? { categoryId: { notIn: hidden } } : {}),
      OR: [
        ...(topEntities.length ? [{ entities: { some: { entityId: { in: topEntities } } } }] : []),
        ...(topGenres.length ? [{ genres: { hasSome: topGenres } }] : []),
        ...(topCats.length ? [{ categoryId: { in: topCats } }] : []),
      ],
    };
    const select = {
      id: true, name: true, categoryId: true, genres: true, language: true, origin: true, seeders: true, freeleech: true,
      createdAt: true, metaSource: true, metaExternalId: true,
      entities: { orderBy: { position: 'asc' as const }, take: 12, select: { entityId: true, role: true, entity: { select: { name: true } } } },
    };
    // À partir d'un titre précis, on cherche parmi ceux qui partagent ses genres (l'animation avec l'animation) et parmi sa saga, pas parmi tout l'historique.
    const anim = baseSim?.genres.find((g) => /^anim/i.test(g));
    const where: any = baseSim?.genres.length
      ? { ...baseWhere, OR: [...(anim ? [{ genres: { has: anim } }] : [{ genres: { hasSome: baseSim.genres } }]), ...(baseSim.sagaId ? [{ metadata: { path: ['collection', 'id'], equals: Number(baseSim.sagaId) } }] : [])] }
      : baseWhere;
    const [bySeeders, byDate] = await Promise.all([
      this.prisma.torrent.findMany({ where, orderBy: { seeders: 'desc' }, take: 150, select }),
      this.prisma.torrent.findMany({ where, orderBy: { createdAt: 'desc' }, take: 150, select }),
    ]);
    // nature, genres et saga des candidats (lus à part : seulement quand on compare à un titre)
    const infos = new Map<string, SimInfo>();
    if (baseSim) {
      const ids = [...new Set([...bySeeders, ...byDate].map((c) => c.id))];
      const rows = await this.prisma.torrent.findMany({ where: { id: { in: ids } }, select: { id: true, genres: true, metadata: true, category: { select: { contentKind: true, parent: { select: { contentKind: true } } } } } });
      for (const r of rows) {
        const m = (r.metadata ?? {}) as any;
        infos.set(r.id, { kind: kindOf(r.category?.contentKind ?? r.category?.parent?.contentKind, m.kind), genres: r.genres, sagaId: m.collection?.id != null ? String(m.collection.id) : null });
      }
    }
    const pool = new Map<string, Candidate>();
    [...bySeeders, ...byDate].forEach((c) => pool.set(c.id, c as Candidate));

    const basedOnTorrent = basedOn ? signalTorrents.find((t) => t.id === basedOn) : undefined;
    const basedOnEntities = new Set(basedOnTorrent?.entities.map((e) => e.entityId) ?? []);
    const basedOnGenres = new Set(basedOnTorrent?.genres ?? []);
    const shortTitle = basedOnTorrent ? basedOnTorrent.name.replace(/[._]/g, ' ').replace(/\s+(\d{4}).*$/, ' ($1)').slice(0, 48) : '';

    // --- Notation
    const scored: { c: Candidate; score: number; reason: string }[] = [];
    const seenMeta = new Set<string>();
    for (const c of pool.values()) {
      const meta = c.metaSource && c.metaExternalId ? `${c.metaSource}:${c.metaExternalId}` : null;
      if (meta && knownMeta.has(meta)) continue; // une autre version d'un contenu déjà vu
      let best: { v: number; text: string } = { v: 0, text: '' };

      const entityMatches = c.entities
        .map((e) => ({ v: (entityScore.get(e.entityId) ?? 0) * (ROLE_WEIGHT[e.role] ?? 1), e }))
        .filter((m) => m.v > 0)
        .sort((a, b) => b.v - a.v);
      const entityPart = entityMatches.slice(0, 3).reduce((s, m) => s + m.v, 0) * 1.1;
      if (entityMatches[0]) {
        const m = entityMatches[0];
        const shared = basedOnEntities.has(m.e.entityId);
        best = { v: m.v * 1.1, text: shared && shortTitle ? `Comme « ${shortTitle} » — ${m.e.entity.name}` : `${ROLE_PHRASE[m.e.role] ?? 'Avec'} ${m.e.entity.name}` };
      }

      const genreMatches = c.genres.map((g) => ({ g, v: genreScore.get(g) ?? 0 })).filter((m) => m.v > 0).sort((a, b) => b.v - a.v);
      const genrePart = genreMatches.slice(0, 3).reduce((s, m) => s + m.v, 0);
      if (genreMatches[0] && genreMatches[0].v > best.v) {
        const g = genreMatches[0];
        best = { v: g.v, text: basedOnGenres.has(g.g) && shortTitle ? `Comme « ${shortTitle} » · ${g.g}` : `Dans tes genres : ${g.g}` };
      }

      const catPart = (catScore.get(c.categoryId) ?? 0) * 1.5;
      const langPart = c.language ? (langScore.get(c.language.toLowerCase()) ?? 0) * 0.6 : 0;
      const originPart = c.origin ? (originScore.get(c.origin) ?? 0) * 0.4 : 0;
      const health = Math.min(1, Math.log10(c.seeders + 1) / 2) * 0.8;
      const ageDays = (Date.now() - c.createdAt.getTime()) / 86_400_000;
      const fresh = Math.exp(-ageDays / 60) * 0.5;

      const affinity = entityPart + genrePart + catPart + langPart + originPart;
      let similar = 0;
      let simReason = '';
      if (baseSim) {
        const info = infos.get(c.id);
        const sim = info ? similarityTo(baseSim, info) : null;
        if (sim === null) continue; // ne ressemble pas au titre de départ : écarté, même s'il plaît par ailleurs
        similar = sim;
        const common = sharedGenres(baseSim, info!).slice(0, 2).join(', ');
        simReason = !shortTitle ? '' : sim >= 100 ? `Même saga que « ${shortTitle} »` : common ? `Comme « ${shortTitle} » · ${common}` : '';
      } else if (affinity <= 0) continue;
      const score = (similar * 3 + affinity + health + fresh + (c.freeleech ? 0.15 : 0)) * (0.92 + 0.16 * dailyJitter(c.id));
      const reason = simReason || best.text || (catPart > 0 ? 'Dans tes catégories préférées' : 'Selon ton historique');
      scored.push({ c, score, reason });
    }

    scored.sort((a, b) => b.score - a.score);
    const picked: typeof scored = [];
    for (const s of scored) {
      const meta = s.c.metaSource && s.c.metaExternalId ? `${s.c.metaSource}:${s.c.metaExternalId}` : null;
      if (meta) { if (seenMeta.has(meta)) continue; seenMeta.add(meta); } // une seule version par film / série
      picked.push(s);
      if (picked.length >= limit) break;
    }
    if (picked.length === 0) return baseSim ? [] : this.popular(userId, hidden, limit, family); // rien de ressemblant : mieux vaut rien que du hors sujet
    return this.hydrate(picked.map((p) => ({ id: p.c.id, reason: p.reason })));
  }

  /** Repli sans historique exploitable : ce qui est populaire en ce moment. */
  private async popular(userId: string, hidden: string[], limit: number, family: string[] | null = null) {
    const rows = await this.prisma.torrent.findMany({
      where: {
        status: 'APPROVED', seeders: { gt: 0 }, uploaderId: { not: userId },
        createdAt: { gt: new Date(Date.now() - 60 * 86_400_000) },
        ...(family ? { categoryId: { in: family } } : hidden.length ? { categoryId: { notIn: hidden } } : {}),
      },
      orderBy: [{ seeders: 'desc' }, { createdAt: 'desc' }],
      take: limit,
      select: { id: true },
    });
    return this.hydrate(rows.map((r) => ({ id: r.id, reason: 'Populaire en ce moment' })));
  }

  private async hydrate(picks: { id: string; reason: string }[]) {
    if (picks.length === 0) return [];
    const rows = await attachListExtras(this.prisma, (await this.prisma.torrent.findMany({ where: { id: { in: picks.map((p) => p.id) } }, select: LIST_SELECT })) as any[]);
    const byId = new Map(rows.map((r) => [r.id, toListRow(r)]));
    return picks.flatMap((p) => { const row = byId.get(p.id); return row ? [{ ...row, reason: p.reason }] : []; });
  }
}

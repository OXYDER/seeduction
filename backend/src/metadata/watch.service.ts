import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { CoversService } from '../covers/covers.service';
import { hostOf, originLink, parseOffers, safeUrl, type WatchInfo } from '../common/utils/watch';

const TMDB_API = (process.env.TMDB_BASE_URL || 'https://api.themoviedb.org/3').replace(/\/$/, '');
const TMDB_IMG = (process.env.TMDB_IMAGE_BASE_URL || 'https://image.tmdb.org/t/p').replace(/\/$/, '');
const DAY = 86_400_000;
/** Les offres changent : la fiche est relue au plus une fois par semaine, seulement quand un membre l'ouvre. */
const TTL = 7 * DAY;

/** Le torrent dont on veut savoir où le regarder : sa fiche et sa sorte (FILM ou SERIE). */
export interface WatchRef { metaSource?: string | null; metaExternalId?: string | null; imdbId?: string | null; kind?: string | null }

@Injectable()
export class WatchService {
  private logger = new Logger('Watch');
  private tmdbKey = process.env.TMDB_API_KEY || null;
  private inflight = new Map<string, Promise<WatchInfo | null>>();
  private logos = new Map<string, string>();
  private found = new Map<string, string | null>();

  constructor(private prisma: PrismaService, private covers: CoversService) {}

  /** Rien (null) pour un titre sans fiche reconnue, et quand TMDB ne répond pas et qu'on n'a rien gardé. */
  async lookup(ref: WatchRef, waitMs = 6000): Promise<WatchInfo | null> {
    if (!this.tmdbKey) return null;
    const type = ref.kind === 'SERIE' ? 'tv' : ref.kind === 'FILM' ? 'movie' : null;
    if (!type) return null;
    const id = await this.tmdbId(type, ref);
    if (!id) return null;
    const key = `${type}:${id}`;
    const row = await this.prisma.watchInfo.findUnique({ where: { key } });
    const kept = (row?.data as unknown as WatchInfo | undefined) ?? null;
    if (row && Date.now() - row.fetchedAt.getTime() < TTL) return kept;
    let work = this.inflight.get(key);
    if (!work) {
      work = this.refresh(type, id, key)
        .catch((e) => { this.logger.warn(`Où regarder ${key} : ${e?.message ?? e}`); return kept; })
        .finally(() => this.inflight.delete(key));
      this.inflight.set(key, work);
    }
    // Ce qu'on avait déjà s'affiche tout de suite ; la mise à jour sera là la prochaine fois.
    if (kept) return kept;
    return Promise.race([work, new Promise<null>((r) => setTimeout(() => r(null), waitMs).unref?.())]);
  }

  private async tmdbId(type: 'movie' | 'tv', ref: WatchRef): Promise<string | null> {
    if (ref.metaSource === 'tmdb' && /^\d+$/.test(ref.metaExternalId ?? '')) return ref.metaExternalId as string;
    // Une fiche d'un autre fournisseur (TVmaze...) : retrouvée chez TMDB par son numéro IMDb.
    const imdb = /^tt\d+$/.test(ref.imdbId ?? '') ? (ref.imdbId as string) : null;
    if (!imdb) return null;
    const key = `${type}:${imdb}`;
    const known = this.found.get(key);
    if (known !== undefined) return known;
    const r = await this.json(`${TMDB_API}/find/${imdb}?external_source=imdb_id&api_key=${this.tmdbKey}`);
    if (!r) return null;
    const hit = (type === 'movie' ? r.movie_results : r.tv_results)?.[0]?.id;
    const id = hit ? String(hit) : null;
    if (this.found.size > 5000) this.found.clear();
    this.found.set(key, id);
    return id;
  }

  private async refresh(type: 'movie' | 'tv', id: string, key: string): Promise<WatchInfo> {
    const r = await this.json(`${TMDB_API}/${type}/${id}?language=fr-CA&append_to_response=watch/providers&api_key=${this.tmdbKey}`);
    if (!r) throw new Error('TMDB ne répond pas');
    const title = String((type === 'movie' ? r.title : r.name) ?? '').trim();
    const official = safeUrl(r.homepage);
    const ca = r['watch/providers']?.results?.CA ?? null;

    // Les logos sont copiés sur Seeduction : le navigateur et l'application ne vont rien chercher ailleurs.
    const networks: any[] = type === 'tv' ? (r.networks ?? []).slice(0, 3) : [];
    const paths = new Set<string>(networks.map((n) => n.logo_path).filter(Boolean));
    for (const list of Object.values(ca ?? {})) if (Array.isArray(list)) for (const p of list) if (p?.logo_path) paths.add(p.logo_path);
    const local = new Map<string, string | null>();
    for (const path of [...paths].slice(0, 40)) local.set(path, await this.logo(path));
    const logoOf = (path: string) => local.get(path) ?? null;

    const origin = await Promise.all(networks.map(async (n) => {
      const detail = await this.json(`${TMDB_API}/network/${Number(n.id)}?api_key=${this.tmdbKey}`);
      return { name: String(n.name), logo: n.logo_path ? logoOf(n.logo_path) : null, country: n.origin_country || null, url: originLink(String(n.name), detail?.homepage, official) };
    }));

    const info: WatchInfo = {
      official: official ? { url: official.toString(), host: hostOf(official) } : null,
      origin,
      offers: parseOffers(ca, title, official, logoOf),
      allUrl: safeUrl(ca?.link)?.toString() ?? null,
    };
    await this.prisma.watchInfo.upsert({ where: { key }, create: { key, data: info as any }, update: { data: info as any, fetchedAt: new Date() } });
    return info;
  }

  /** La copie locale d'un logo, faite une seule fois (retenue en base pour survivre aux redémarrages). */
  private async logo(path: string): Promise<string | null> {
    if (!/^\/[\w-]+\.(png|jpg|jpeg|webp)$/i.test(path)) return null; // les logos « svg » ne sont pas acceptés
    const known = this.logos.get(path);
    if (known) return known;
    const key = `logo:${path}`.slice(0, 80);
    const row = await this.prisma.watchInfo.findUnique({ where: { key } });
    let url = (row?.data as any)?.url as string | undefined;
    if (!url) {
      try {
        url = await this.covers.saveFromUrl(`${TMDB_IMG}/w92${path}`);
        await this.prisma.watchInfo.upsert({ where: { key }, create: { key, data: { url } }, update: { data: { url } } });
      } catch { return null; }
    }
    this.logos.set(path, url);
    return url;
  }

  private async json(url: string): Promise<any | null> {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Seeduction/1.0', Accept: 'application/json' } });
      return res.ok ? await res.json() : null;
    } catch { return null; }
  }
}

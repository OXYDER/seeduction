import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { fitSegments, hasAnySegment, NO_SEGMENTS, parseSegments, readStored, Segments } from '../common/utils/skip-segments';
import { parseEpisode } from '../common/utils/vod';

const API = 'https://api.theintrodb.org/v4/media';
const FOUND_MS = 90 * 86_400_000; // des repères trouvés ne sont redemandés qu'au bout de 90 jours (la communauté les corrige parfois)
const NONE_MS = 7 * 86_400_000;   // ceux qu'on n'a pas trouvés sont redemandés après 7 jours (de nouveaux repères arrivent)
const NEAR_MS = 30_000;           // même fichier à 30 s près

/**
 * « Passer l'intro » / « Passer le générique » de Seeduction TV : les repères viennent de TheIntroDB (base communautaire, lecture publique, sans clé), demandés par le serveur
 * (jamais par l'application) et ENREGISTRÉS dans notre base (table SkipSegments) : TheIntroDB n'est interrogé que si le titre n'y est pas déjà (ou si la ligne est périmée :
 * 90 jours si trouvés, 7 jours sinon). En cas de panne de TheIntroDB, la ligne périmée sert quand même. Seule la fiche (identifiant TMDB ou IMDb, saison, épisode, durée)
 * est envoyée : rien sur le membre. Les repères peu sûrs sont écartés (voir common/utils/skip-segments.ts).
 */
@Injectable()
export class VodSegmentsService {
  private readonly log = new Logger(VodSegmentsService.name);
  private pending = new Map<string, Promise<Segments>>();

  constructor(private prisma: PrismaService) {}

  async forTorrent(torrentId: string, fileIndex: number, durationMs: number | null): Promise<Segments> {
    const t = await this.prisma.torrent.findFirst({
      where: { id: torrentId, status: 'APPROVED' },
      select: { metaSource: true, metaExternalId: true, metadata: true, season: true, episode: true, fileList: true },
    });
    if (!t) return NO_SEGMENTS;
    const m = (t.metadata ?? {}) as Record<string, any>;
    const id = t.metaSource === 'tmdb' && /^\d{1,9}$/.test(String(t.metaExternalId ?? '')) ? `tmdb_id=${t.metaExternalId}`
      : typeof m.imdbId === 'string' && /^tt\d{5,10}$/.test(m.imdbId) ? `imdb_id=${m.imdbId}` : null;
    if (!id) return NO_SEGMENTS;

    // Épisode : d'après le nom du fichier lu (saison complète), sinon d'après le torrent
    let season: number | null = null, episode: number | null = null;
    const files = Array.isArray(t.fileList) ? (t.fileList as any[]) : [];
    const ep = parseEpisode(String(files[fileIndex]?.path ?? files[fileIndex]?.name ?? ''));
    if (ep) { season = ep.season; episode = ep.episode; }
    else if (t.season != null && t.episode != null && Number.isFinite(Number(t.season)) && Number.isFinite(Number(t.episode))) { season = Number(t.season); episode = Number(t.episode); }
    const isSeries = m.kind === 'tv' || (m.kind !== 'movie' && season !== null);
    if (isSeries && (season === null || episode === null)) return NO_SEGMENTS;

    const dur = durationMs && durationMs > 60_000 ? Math.round(durationMs) : null;
    const identity = id.replace('_id=', ':');
    const epKey = isSeries ? `${season}x${episode}` : 'film';

    // 1. Notre base d'abord : la ligne de la durée la plus proche (à 30 s près), si elle n'est pas périmée
    let stale: Segments | null = null;
    let rows: { durationMs: number; found: boolean; data: unknown; checkedAt: Date }[] = [];
    try { rows = await this.prisma.skipSegments.findMany({ where: { identity, episode: epKey } }); } catch { /* table pas encore créée ou base lente : on interroge TheIntroDB */ }
    const near = rows
      .filter((r) => !dur || r.durationMs === 0 || Math.abs(r.durationMs - dur) <= NEAR_MS)
      .sort((a, b) => Number(b.found) - Number(a.found) || Math.abs(a.durationMs - (dur ?? 0)) - Math.abs(b.durationMs - (dur ?? 0)))[0];
    if (near) {
      const value = fitSegments(readStored(near.data), dur);
      if (Date.now() - near.checkedAt.getTime() < (near.found ? FOUND_MS : NONE_MS)) return value;
      stale = value;
    }

    // 2. Pas en base (ou périmé) : on interroge TheIntroDB, une seule demande à la fois pour un même titre
    const key = `${identity}|${epKey}|${dur ? Math.round(dur / NEAR_MS) : 0}`;
    const running = this.pending.get(key);
    if (running) return running;

    const url = `${API}?${id}&details=true${isSeries ? `&season=${season}&episode=${episode}` : ''}${dur ? `&duration_ms=${dur}` : ''}`;
    const job = (async () => {
      let value = NO_SEGMENTS;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { accept: 'application/json', 'user-agent': 'Seeduction-TV/1.0' } });
        if (res.ok) value = parseSegments(await res.json(), dur);
        else if (res.status !== 404) { this.log.warn(`TheIntroDB : réponse ${res.status}`); return stale ?? NO_SEGMENTS; }
      } catch (e: any) {
        this.log.warn(`TheIntroDB injoignable : ${e?.message ?? e}`);
        return stale ?? NO_SEGMENTS; // rien n'est enregistré : on réessaiera à la prochaine lecture
      }
      // 3. On garde la réponse (même « rien de sûr ») pour ne plus la redemander avant longtemps
      const data = value as unknown as object;
      await this.prisma.skipSegments.upsert({
        where: { identity_episode_durationMs: { identity, episode: epKey, durationMs: dur ?? 0 } },
        create: { identity, episode: epKey, durationMs: dur ?? 0, data, found: hasAnySegment(value) },
        update: { data, found: hasAnySegment(value), checkedAt: new Date() },
      }).catch((e: any) => this.log.warn(`Repères non enregistrés : ${e?.message ?? e}`));
      return value;
    })().finally(() => this.pending.delete(key));
    this.pending.set(key, job);
    return job;
  }
}

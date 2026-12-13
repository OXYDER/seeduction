import {
  Controller, Get, Post, Body, Param, Query, UseGuards, Request,
  UseInterceptors, UploadedFile, Res, BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { TorrentsService, type TorrentFilters } from './torrents.service';
import { RecommendationsService } from './recommendations.service';
import { TrustedUploadersService } from '../admin/trusted-uploaders.service';
import { accountOf, assertPerm } from '../common/utils/account';
import { uploadParamsFromBody } from './upload-params';
import { normalizeOrigin } from '../common/utils/facets';
import { normalizeQuebec } from '../common/utils/quebec';
import { WatchService } from '../metadata/watch.service';
import { FACETS } from '../common/utils/facet-schema';
import { GAME_PLATFORMS, detectGamePlatforms, platformIdsFromRawg } from '../common/utils/game-platforms';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';

/** Filtres de catégorie de l'adresse : `f.formatMusique=FLAC (24 bit)|MP3` (OU entre valeurs, ET entre filtres). */
const attrFiltersOf = (query: Record<string, string>) => {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(query)) {
    if (k.startsWith('f.') && typeof v === 'string' && v) out[k.slice(2)] = v.split('|').map((x) => x.trim()).filter(Boolean).slice(0, 12);
  }
  return out;
};

import { EventPicksService } from './event-picks.service';

@Controller('torrents')
export class TorrentsController {
  constructor(private torrentsService: TorrentsService, private recommendations: RecommendationsService, private trusted: TrustedUploadersService, private watch: WatchService, private eventPicks: EventPicksService) {}

  /** Libellés et valeurs de tous les filtres de catégorie (fiche d'un torrent, édition). */
  @UseGuards(JwtAuthGuard)
  @Get('facet-schema')
  facetSchema() {
    return FACETS;
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get('facets')
  facets(@Query() query: Record<string, string>, @Request() req: any) {
    // Les uploads anonymes d'un membre ne se retrouvent que par lui-même ou par le staff.
    const seesAnonymous = !!req.user && (req.user.userId === query.uploaderId || ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(req.user.role));
    return this.torrentsService.facets({
      hideAnonymous: !!query.uploaderId && !seesAnonymous,
      viewerId: req.user?.userId,
      state: query.state === 'dead' ? 'dead' : query.state === 'noseeders' ? 'noseeders' : undefined,
      attrFilters: attrFiltersOf(query),
      categoryId: query.categoryId,
      search: query.search,
      uploaderId: query.uploaderId,
      minSize: query.minSize ? Number(query.minSize) : undefined,
      maxSize: query.maxSize ? Number(query.maxSize) : undefined,
      minSeeders: query.minSeeders ? Number(query.minSeeders) : undefined,
      freeleechOnly: query.freeleech === 'true' || query.freeleech === '1' ? true : undefined,
      maxSeeders: query.maxSeeders ? Number(query.maxSeeders) : undefined,
      year: query.year ? Number(query.year) : undefined,
      language: query.language,
      origin: normalizeOrigin(query.origin),
      quebec: normalizeQuebec(query.quebec), dubbing: query.doublage === 'qc' || undefined, studio: query.studio || undefined,
      resolution: query.resolution,
      codec: query.codec,
      hdr: query.hdr === 'true' ? true : undefined,
      audio: query.audio,
      source: query.source,
      containerFormat: query.containerFormat,
      genre: query.genre,
      entityId: query.entityId,
      role: query.role,
      period: query.period === 'day' || query.period === 'week' || query.period === 'month' ? query.period : undefined,
    });
  }


  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  list(@Query() query: Record<string, string>, @Request() req: any) {
    // Les uploads anonymes d'un membre ne se retrouvent que par lui-même ou par le staff.
    const seesAnonymous = !!req.user && (req.user.userId === query.uploaderId || ['MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER'].includes(req.user.role));
    const params: TorrentFilters & { page: number; pageSize: number } = {
      hideAnonymous: !!query.uploaderId && !seesAnonymous,
      viewerId: req.user?.userId,
      state: query.state === 'dead' ? 'dead' : query.state === 'noseeders' ? 'noseeders' : undefined,
      attrFilters: attrFiltersOf(query),
      categoryId: query.categoryId,
      search: query.search,
      uploaderId: query.uploaderId,
      page: parseInt(query.page ?? '1', 10),
      pageSize: Math.min(200, Math.max(1, parseInt(query.pageSize ?? '25', 10) || 25)),
      sort: query.sort,
      order: query.order === 'asc' ? 'asc' : query.order === 'desc' ? 'desc' : undefined,
      period: query.period === 'day' || query.period === 'week' || query.period === 'month' ? query.period : undefined,
      minSize: query.minSize ? Number(query.minSize) : undefined,
      maxSize: query.maxSize ? Number(query.maxSize) : undefined,
      minSeeders: query.minSeeders ? Number(query.minSeeders) : undefined,
      maxSeeders: query.maxSeeders ? Number(query.maxSeeders) : undefined,
      year: query.year ? Number(query.year) : undefined,
      language: query.language,
      origin: normalizeOrigin(query.origin),
      quebec: normalizeQuebec(query.quebec), dubbing: query.doublage === 'qc' || undefined, studio: query.studio || undefined,
      freeleechOnly: query.freeleech === 'true' || query.freeleech === '1' ? true : undefined, // rubrique Freeleech de Découvrir : seulement les torrents marqués freeleech
      resolution: query.resolution,
      codec: query.codec,
      hdr: query.hdr === 'true' ? true : undefined,
      audio: query.audio,
      source: query.source,
      containerFormat: query.containerFormat,
      genre: query.genre,
      entityId: query.entityId,
      role: query.role,
    };
    // Vue « Groupé » : la page contient des contenus (séries, films) avec TOUTES leurs releases, pas seulement celles de la page.
    return query.grouped === '1' ? this.torrentsService.listGrouped(params) : this.torrentsService.list(params);
  }

  @UseGuards(JwtAuthGuard)
  @Get('mine/followed')
  followed(@Request() req: any) {
    return this.torrentsService.followedFeed(req.user.userId);
  }

  /** Offres basées sur l'historique : `basedOn` (id d'un torrent) les oriente vers ce qui ressemble à cette fiche. */
  @UseGuards(JwtAuthGuard)
  @Get('mine/recommended')
  recommended(@Query('basedOn') basedOn: string | undefined, @Query('limit') limit: string | undefined, @Request() req: any) {
    return this.recommendations.forUser(req.user.userId, { basedOn: basedOn || undefined, limit: limit ? Number(limit) : undefined });
  }

  /** Films et séries selon la fête en cours (accueil du site). */
  @UseGuards(JwtAuthGuard)
  @Get('mine/fetes')
  async holidayRows() {
    return this.recommendations.eventRows(await this.eventPicks.rows());
  }

  /** Les fêtes en cours, pour les liens du menu et du catalogue (rien hors des fêtes). */
  @UseGuards(JwtAuthGuard)
  @Get('mine/fetes/menu')
  async holidayMenu() {
    return (await this.eventPicks.rows()).map((r) => ({ key: r.key, name: r.name, icon: r.icon }));
  }

  /** Tout ce qu'il y a pour une fête en cours. */
  @UseGuards(JwtAuthGuard)
  @Get('mine/fetes/:key')
  async holidayPage(@Param('key') key: string, @Query('page') page?: string) {
    return this.recommendations.eventPage((await this.eventPicks.rows()).find((r) => r.key === key), Number(page));
  }

  /** « Tendances du moment » : les contenus que les membres regardent le plus ces derniers jours. */
  @UseGuards(JwtAuthGuard)
  @Get('mine/trending')
  trending(@Query('limit') limit: string | undefined, @Request() req: any) {
    return this.recommendations.trending(req.user.userId, limit ? Number(limit) : undefined);
  }

  /** « Parce que tu as aimé X » : un titre aimé du membre (qui change d'un jour à l'autre) et des offres qui lui ressemblent. */
  @UseGuards(JwtAuthGuard)
  @Get('mine/because')
  because(@Request() req: any) {
    return this.recommendations.because(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('mine/active')
  active(@Request() req: any) {
    return this.torrentsService.activeForUser(accountOf(req), req.user.userId);
  }

  /** Noms de release standardisés proposés d'après le nom, les fichiers et le NFO (envoi en cours, ou torrent existant avec `torrentId`). */
  @UseGuards(JwtAuthGuard)
  @Post('release-names')
  releaseNames(@Body() body: { torrentId?: string; name?: string; files?: { path: string; size?: number }[]; nfo?: string; title?: string; year?: number }, @Request() req: any) {
    return this.torrentsService.releaseNames(req.user, {
      torrentId: body?.torrentId,
      name: String(body?.name ?? '').slice(0, 400),
      files: (Array.isArray(body?.files) ? body.files : []).slice(0, 2000).map((f) => ({ path: String(f?.path ?? '').slice(0, 400), size: Number(f?.size) || 0 })),
      nfo: typeof body?.nfo === 'string' ? body.nfo.slice(0, 100_000) : undefined,
      title: typeof body?.title === 'string' ? body.title.slice(0, 200) : undefined,
      year: Number(body?.year) || undefined,
    });
  }

  /** Formulaire d'envoi : filtres de la catégorie choisie et valeurs déjà trouvées (nom, fichiers du .torrent, NFO, genres de la fiche). */
  @UseGuards(JwtAuthGuard)
  @Post('analyze')
  analyze(@Body() body: { categoryId?: string; name?: string; files?: { path: string; size?: number }[]; nfo?: string; genres?: string[] }) {
    if (!body?.categoryId) return { facets: [], detected: {} };
    return this.torrentsService.analyze({
      categoryId: body.categoryId,
      name: String(body.name ?? '').slice(0, 400),
      files: (Array.isArray(body.files) ? body.files : []).slice(0, 400).map((f) => ({ path: String(f?.path ?? '').slice(0, 400), size: Number(f?.size) || 0 })),
      nfo: typeof body.nfo === 'string' ? body.nfo.slice(0, 100_000) : undefined,
      genres: Array.isArray(body.genres) ? body.genres.map(String).slice(0, 20) : undefined,
    });
  }

  /**
   * Jeux : plateformes proposées (Windows, Switch, PS5, Xbox 360...) avec la sous-catégorie et le filtre associés, celles reconnues dans
   * le nom / les fichiers / le NFO, et celles de la fiche RAWG choisie (`rawg` = « PC, PlayStation 5, Nintendo Switch »).
   */
  @UseGuards(JwtAuthGuard)
  @Post('platforms')
  platforms(@Body() body: { name?: string; files?: { path: string }[]; nfo?: string; rawg?: string }) {
    const files = (Array.isArray(body?.files) ? body.files : []).slice(0, 400).map((f) => String(f?.path ?? ''));
    return {
      platforms: GAME_PLATFORMS.map(({ id, label, group, category, facetKey, facetValue }) => ({ id, label, group, category, facetKey, facetValue })),
      detected: detectGamePlatforms(String(body?.name ?? '').slice(0, 400), files, typeof body?.nfo === 'string' ? body.nfo.slice(0, 20_000) : undefined),
      onFiche: platformIdsFromRawg(String(body?.rawg ?? '').slice(0, 1000)),
    };
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get('duplicates')
  duplicates(@Query('metaId') metaId: string | undefined, @Query('name') name: string | undefined, @Request() req: any) {
    return this.torrentsService.findDuplicates(metaId, name, req.user?.userId);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id/preview')
  preview(@Param('id') id: string, @Request() req: any) {
    return this.torrentsService.preview(id, req.user);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id/versions')
  versions(@Param('id') id: string, @Request() req: any) {
    return this.torrentsService.versions(id, req.user);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/related')
  related(@Param('id') id: string, @Request() req: any) {
    return this.torrentsService.related(id, req.user);
  }

  /** Où regarder ce film ou cette série : chaîne d'origine, site officiel, offres au Canada. */
  @UseGuards(JwtAuthGuard)
  @Get(':id/watch')
  async whereToWatch(@Param('id') id: string) {
    const ref = await this.torrentsService.watchRef(id);
    return { watch: ref ? await this.watch.lookup(ref) : null };
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id/install-notes')
  installNotes(@Param('id') id: string, @Request() req: any) {
    return this.torrentsService.installNotes(id, req.user);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id/nfo')
  nfo(@Param('id') id: string, @Request() req: any) {
    return this.torrentsService.getNfo(id, req.user);
  }

  /** Peers détaillés d'un torrent : réservé à l'équipe. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER')
  @Get(':id/completion')
  completion(@Param('id') id: string) {
    return this.torrentsService.completion(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('MODERATOR', 'SUPER_MODERATOR', 'ADMIN', 'OWNER')
  @Get(':id/peers')
  peers(@Param('id') id: string) {
    return this.torrentsService.peers(id);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  async findOne(@Param('id') id: string, @Request() req: any) {
    const t = await this.torrentsService.findOne(id, req.user);
    // « C'est le mien » : ouvre la modification complète à l'envoyeur (compte famille : le compte, pas le profil).
    const isMine = !!req.user && (t.uploaderId === req.user.userId || t.uploaderId === accountOf(req));
    const [audioLanguages, quebecProduction] = await Promise.all([this.torrentsService.audioTracks(t.id, t.language, t.nfo), this.torrentsService.isQuebecProduction(t)]);
    return { ...t, isMine, audioLanguages, quebecProduction };
  }

  @UseGuards(JwtAuthGuard)
  @Post('upload')
  @UseInterceptors(FileInterceptor('torrentFile', { limits: { fileSize: 15 * 1024 * 1024, files: 1 } }))
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: Record<string, string>,
    @Request() req: any,
  ) {
    assertPerm(req, 'upload');
    if (!file) throw new BadRequestException('Fichier .torrent manquant');
    // Le NFO ou le MediaInfo est obligatoire (voir uploadParamsFromBody) ; les mêmes champs servent à l'API publique d'envoi.
    const created = await this.torrentsService.upload(uploadParamsFromBody(accountOf(req), file.buffer, body, body.categoryId));
    // Un Uploadeur (rang gagné par des envois réguliers et sans faute) n'a plus à passer par la modération.
    if (await this.trusted.autoApproveIfTrusted(accountOf(req), created.id)) return { ...created, status: 'APPROVED' as const, autoApproved: true };
    return created;
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/download')
  async download(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
    assertPerm(req, 'download');
    const buf = await this.torrentsService.getDownloadFile(id, accountOf(req), { viewerId: req.user.userId });
    res.set({
      'Content-Type': 'application/x-bittorrent',
      'Content-Disposition': `attachment; filename="${id}.torrent"`,
    });
    res.send(buf);
  }
}

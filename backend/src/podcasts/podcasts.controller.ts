import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { VodViewer } from '../vod/vod.service';
import { ListeningService } from './listening.service';
import { PodcastIndexService } from './podcast-index.service';
import { PodcastJob, PodcastSyncService } from './podcast-sync.service';
import { PodcastFilters, PodcastsService } from './podcasts.service';

const viewerOf = (req: any): VodViewer => ({ userId: req.user.userId, accountId: req.user.accountId ?? req.user.userId, username: req.user.username, role: req.user.role, fam: !!req.user.fam });

/** Les balados de Seeduction TV : mêmes droits d'accès que le catalogue (voir PodcastsService). */
@UseGuards(JwtAuthGuard)
@Controller('vod/podcasts')
export class PodcastsController {
  constructor(private podcasts: PodcastsService) {}

  @Get()
  home(@Req() req: any) {
    return this.podcasts.home(viewerOf(req));
  }

  @Get('list')
  list(@Query() query: PodcastFilters, @Req() req: any) {
    return this.podcasts.list(viewerOf(req), query);
  }

  @Get('progress')
  inProgress(@Req() req: any) {
    return this.podcasts.inProgress(viewerOf(req));
  }

  @Get('find')
  find(@Query('q') q: string, @Req() req: any) {
    return this.podcasts.findAsMember(viewerOf(req), q);
  }

  @Post('open')
  open(@Body() body: { piId?: number }, @Req() req: any) {
    return this.podcasts.openAsMember(viewerOf(req), body?.piId);
  }

  @Get('show/:id')
  show(@Param('id') id: string, @Query('page') page: string | undefined, @Req() req: any) {
    return this.podcasts.show(viewerOf(req), id, page);
  }

  @Put('favorites/:id')
  add(@Param('id') id: string, @Req() req: any) {
    return this.podcasts.favorite(viewerOf(req), id, true);
  }

  @Delete('favorites/:id')
  remove(@Param('id') id: string, @Req() req: any) {
    return this.podcasts.favorite(viewerOf(req), id, false);
  }

  @Get('episode-favorites')
  favoriteEpisodes(@Req() req: any) {
    return this.podcasts.favoriteEpisodes(viewerOf(req));
  }

  @Put('episodes/:id/favorite')
  keepEpisode(@Param('id') id: string, @Req() req: any) {
    return this.podcasts.favoriteEpisode(viewerOf(req), id, true);
  }

  @Delete('episodes/:id/favorite')
  dropEpisode(@Param('id') id: string, @Req() req: any) {
    return this.podcasts.favoriteEpisode(viewerOf(req), id, false);
  }

  @Get('episodes/:id/next')
  next(@Param('id') id: string, @Query('older') older: string | undefined, @Req() req: any) {
    return this.podcasts.next(viewerOf(req), id, older === '1');
  }

  @Put('episodes/:id/progress')
  progress(@Param('id') id: string, @Body() body: { position?: number; duration?: number; done?: boolean }, @Req() req: any) {
    return this.podcasts.progress(viewerOf(req), id, body ?? {});
  }
}

/** L'accueil de Seeduction TV : ce qu'on continue d'écouter, ce qui pourrait plaire, ce qui est populaire. */
@UseGuards(JwtAuthGuard)
@Controller('vod/listening')
export class ListeningController {
  constructor(private listening: ListeningService) {}

  @Get()
  home(@Req() req: any) {
    return this.listening.home(viewerOf(req));
  }
}

/** Admin > Balados : clé Podcast Index, mises à jour à la demande et correction des fiches. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OWNER')
@Controller('podcasts/admin')
export class PodcastsAdminController {
  constructor(private podcasts: PodcastsService, private sync: PodcastSyncService, private index: PodcastIndexService) {}

  @Get('status')
  status() {
    return this.podcasts.status();
  }

  @Put('key')
  async key(@Body() body: { key?: string; secret?: string }) {
    await this.index.save(body?.key, body?.secret);
    return { ok: true };
  }

  @Get('list')
  async creators() {
    return { text: await this.sync.list() };
  }

  @Put('list')
  saveCreators(@Body() body: { text?: string }) {
    return this.sync.saveList(body?.text);
  }

  @Post('sync')
  run(@Body() body: { kind?: string; value?: string }) {
    const job: PodcastJob = body?.kind === 'one' ? { kind: 'one', value: String(body.value ?? '') } : body?.kind === 'discover' ? { kind: 'discover' } : body?.kind === 'baladoquebec' ? { kind: 'baladoquebec' } : body?.kind === 'charts' ? { kind: 'charts' } : body?.kind === 'list' ? { kind: 'list' } : { kind: 'refresh', all: true };
    return this.sync.request(job);
  }

  @Get('shows')
  list(@Query() query: PodcastFilters) {
    return this.podcasts.adminList(query);
  }

  @Get('find')
  find(@Query('q') q: string) {
    return this.podcasts.find(q);
  }

  @Post('open')
  open(@Body() body: { piId?: number }) {
    return this.podcasts.openByNumber(body?.piId);
  }

  @Post('shows')
  create(@Body() body: { feedUrl?: string; quebec?: boolean }) {
    return this.podcasts.create(body ?? {});
  }

  @Patch('shows/:id')
  edit(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.podcasts.edit(id, body ?? {});
  }

  @Delete('shows/:id')
  remove(@Param('id') id: string) {
    return this.podcasts.remove(id);
  }
}

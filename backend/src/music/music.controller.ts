import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { VodViewer } from '../vod/vod.service';
import { MusicFilters, MusicService } from './music.service';

const viewerOf = (req: any): VodViewer => ({ userId: req.user.userId, accountId: req.user.accountId ?? req.user.userId, username: req.user.username, role: req.user.role, fam: !!req.user.fam });

/** La section Musique de Seeduction TV : mêmes droits d'accès que le catalogue (voir MusicService). */
@UseGuards(JwtAuthGuard)
@Controller('vod/music')
export class MusicController {
  constructor(private music: MusicService) {}

  @Get()
  list(@Query() query: MusicFilters, @Req() req: any) {
    return this.music.list(viewerOf(req), query);
  }

  @Get(':id')
  album(@Param('id') id: string, @Req() req: any) {
    return this.music.album(viewerOf(req), id);
  }
}

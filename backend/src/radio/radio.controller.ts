import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { VodViewer } from '../vod/vod.service';
import { RadioNowService } from './radio-now.service';
import { RadioFilters, RadioService } from './radio.service';
import { RadioSyncService, scopeOf } from './radio-sync.service';

const viewerOf = (req: any): VodViewer => ({ userId: req.user.userId, accountId: req.user.accountId ?? req.user.userId, username: req.user.username, role: req.user.role, fam: !!req.user.fam });

/** La section Radio de Seeduction TV : mêmes droits d'accès que le catalogue (voir RadioService). */
@UseGuards(JwtAuthGuard)
@Controller('vod/radio')
export class RadioController {
  constructor(private radio: RadioService, private live: RadioNowService) {}

  @Get()
  home(@Req() req: any) {
    return this.radio.home(viewerOf(req));
  }

  @Get('stations')
  stations(@Query() query: RadioFilters, @Req() req: any) {
    return this.radio.list(viewerOf(req), query);
  }

  /** Ce qui joue en ce moment ; l'application le redemande pendant l'écoute. */
  @Get('now/:id')
  async now(@Param('id') id: string, @Req() req: any) {
    return this.live.of(await this.radio.playing(viewerOf(req), id));
  }

  @Post('listened/:id')
  listened(@Param('id') id: string, @Req() req: any) {
    return this.radio.listened(viewerOf(req), id);
  }

  @Put('favorites/:id')
  add(@Param('id') id: string, @Req() req: any) {
    return this.radio.favorite(viewerOf(req), id, true);
  }

  @Delete('favorites/:id')
  remove(@Param('id') id: string, @Req() req: any) {
    return this.radio.favorite(viewerOf(req), id, false);
  }
}

/** Admin > Radio : mises à jour à la demande et correction des fiches. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OWNER')
@Controller('radio/admin')
export class RadioAdminController {
  constructor(private radio: RadioService, private sync: RadioSyncService) {}

  @Get('status')
  status() {
    return this.radio.status();
  }

  @Post('sync')
  run(@Body() body: { kind?: string; value?: string }) {
    return this.sync.request(scopeOf(body?.kind, body?.value));
  }

  @Get('stations')
  list(@Query() query: RadioFilters) {
    return this.radio.adminList(query);
  }

  @Post('stations')
  create(@Body() body: Record<string, unknown>) {
    return this.radio.create(body ?? {});
  }

  @Patch('stations/:id')
  edit(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.radio.edit(id, body ?? {});
  }

  @Post('stations/:id/reset')
  reset(@Param('id') id: string, @Body() body: { fields?: string[] }) {
    return this.radio.reset(id, body?.fields);
  }

  @Delete('stations/:id')
  remove(@Param('id') id: string) {
    return this.radio.remove(id);
  }
}

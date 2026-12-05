import { Controller, Get, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { assertMaster } from '../family/family.controller';
import { WatchHistoryService } from './watch-history.service';

type Params = { profileId?: string; q?: string; before?: string; limit?: string };
const parse = (p: Params) => ({ profileId: p.profileId, q: p.q, before: p.before, limit: p.limit ? Number(p.limit) : undefined });

/** Compte famille : ce que chaque profil a regardé (profil principal seulement). */
@UseGuards(JwtAuthGuard)
@Controller('family/watch-history')
export class FamilyWatchHistoryController {
  constructor(private history: WatchHistoryService) {}

  @Get()
  list(@Query() query: Params, @Request() req: any) {
    assertMaster(req);
    return this.history.family(req.user.accountId, parse(query));
  }
}

/** Administration : ce que tous les membres ont regardé, réservé aux administrateurs et au propriétaire. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OWNER')
@Controller('admin/watch-history')
export class AdminWatchHistoryController {
  constructor(private history: WatchHistoryService) {}

  @Get()
  list(@Query() query: Params) {
    return this.history.everyone(parse(query));
  }
}

import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req, UseGuards, NotFoundException } from '@nestjs/common';
import { ErrorLogService } from './error-log.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';

/** Admin > Erreurs : erreurs du serveur, de l'API, de la base de données, des tâches et du site (navigateur), regroupées. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OWNER')
@Controller('admin/errors')
export class ErrorLogController {
  constructor(private errors: ErrorLogService) {}

  @Get()
  list(@Query() q: { category?: string; level?: string; q?: string; hours?: string; resolved?: string; limit?: string }) {
    return this.errors.list({ category: q.category, level: q.level, q: q.q, hours: Number(q.hours) || undefined, resolved: q.resolved === 'yes' || q.resolved === 'all' ? q.resolved : 'no', limit: Number(q.limit) || undefined });
  }

  @Post('test')
  test() { return this.errors.test(); }

  @Post('resolve-all')
  resolveAll(@Body() body: { category?: string }) { return this.errors.resolveAll(body?.category); }

  @Delete('resolved')
  deleteResolved() { return this.errors.deleteResolved(); }

  @Get(':id')
  async detail(@Param('id') id: string) {
    const row = await this.errors.detail(id);
    if (!row) throw new NotFoundException('Erreur introuvable (elle a peut-être été purgée)');
    return row;
  }

  @Post(':id/resolve')
  resolve(@Param('id') id: string, @Body() body: { resolved?: boolean }) { return this.errors.setResolved(id, body?.resolved !== false); }
}

/** Réception des erreurs JavaScript du navigateur (sans connexion : une erreur peut survenir avant même la connexion). */
@Controller('errors')
export class ErrorClientController {
  constructor(private errors: ErrorLogService) {}

  @Post('client')
  @HttpCode(204)
  receive(@Body() body: any, @Req() req: any) { this.errors.clientReport(body, String(req.ip ?? ''), req.headers?.['user-agent']); }
}

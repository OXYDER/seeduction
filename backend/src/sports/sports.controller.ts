import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Put, Request, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Actor, SportsService } from './sports.service';

const actorOf = (req: any): Actor => ({ userId: req.user.userId, username: req.user.username });

/** Score des Canadiens (données publiques de la LNH, mises en cache : ouvert à tous, même sans connexion). */
@Controller('sports')
export class SportsController {
  constructor(private sports: SportsService) {}

  @UseGuards(JwtAuthGuard)
  @Get('canadiens')
  async canadiens() {
    const d = await this.sports.canadiens();
    return d && (d as any).enabled ? { ...d, goalSound: await this.sports.goalSoundUrl() } : d;
  }

  /**
   * Données NHL publiques pour le widget « Les Canadiens » de RÉSOTIK.
   * Le navigateur de RÉSOTIK ne peut pas contacter api-web.nhle.com (CORS).
   * Réutilise la récupération et le cache de SportsService, sans exposer de jeton,
   * de son personnalisé ni de configuration membre/admin.
   */
  @Get('public/canadiens')
  async publicCanadiens() {
    const data: any = await this.sports.canadiens();
    return {
      enabled: data?.enabled === true,
      available: data?.available === true,
      stale: data?.stale === true,
      live: data?.live ?? null,
      featured: data?.featured ?? null,
      last: Array.isArray(data?.last) ? data.last.slice(0, 5) : [],
      next: Array.isArray(data?.next) ? data.next.slice(0, 3) : [],
      updatedAt: data?.updatedAt ?? null,
      serverNow: data?.serverNow ?? null,
    };
  }

  /** « Hockey » dans Seeduction TV : matchs à venir et passés, direct, rappels. */
  @UseGuards(JwtAuthGuard)
  @Get('app')
  app(@Request() req: any) { return req.user.perms?.kids ? { enabled: false } : this.sports.appData(req.user.userId); }

  /** Logo d'une équipe en PNG (l'application Android n'affiche pas le SVG). */
  @Get('logo-png/:abbrev')
  async logoPng(@Param('abbrev') abbrev: string, @Res() res: any) {
    const png = await this.sports.logoPng(String(abbrev).toUpperCase());
    if (!png) throw new NotFoundException();
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' }).send(Buffer.from(png, 'base64'));
  }

  /** Le son de but choisi par l'administration (public : joué par le navigateur des membres). */
  @Get('goal-sound')
  async goalSound(@Res() res: any) {
    const s = await this.sports.readGoalSound();
    if (!s) throw new NotFoundException();
    res.set({ 'Content-Type': s.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(s.data);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OWNER')
  @Post('admin/sound')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 900 * 1024 } }))
  uploadSound(@UploadedFile() file: any, @Request() req: any) { return this.sports.saveGoalSound(actorOf(req), file, req.ip); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OWNER')
  @Delete('admin/sound')
  removeSound(@Request() req: any) { return this.sports.removeGoalSound(actorOf(req), req.ip); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OWNER')
  @Post('admin/sound/synth')
  synthSound(@Request() req: any) { return this.sports.useSynthSound(actorOf(req), req.ip); }

  /** Logo d'une équipe (SVG), servi depuis notre serveur et mis en cache par les navigateurs. */
  @Get('logo/:abbrev')
  async logo(@Param('abbrev') abbrev: string, @Res() res: any) {
    const svg = await this.sports.logo(String(abbrev).toUpperCase());
    if (!svg) throw new NotFoundException();
    res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff' }).send(svg);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OWNER')
  @Get('admin')
  async admin() {
    const s = await this.sports.goalSound();
    void s;
    return { ...(await this.sports.config()), goalSound: await this.sports.goalSoundInfo() };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OWNER')
  @Put('admin')
  save(@Body() body: any, @Request() req: any) { return this.sports.saveConfig(actorOf(req), body, req.ip); }
}

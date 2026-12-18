import { createMemo } from '../common/utils/memo';
import { Body, Controller, Delete, Get, Param, Post, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditService } from '../audit/audit.service';
import { LiveService } from './live.service';

/** Page « Direct » des membres : la diffusion en cours (avec l'adresse du relais) et les prochaines. */
@UseGuards(JwtAuthGuard)
@Controller('live')
export class LiveController {
  constructor(private live: LiveService) {}

  /** Chaque onglet ouvert le demande : la réponse, commune à tous, est calculée au plus toutes les 5 s. */
  private current = createMemo(5_000, 1);

  @Get()
  now() { return this.current.get('now', () => this.live.forMembers()); }

  /** Archives des diffusions enregistrées par le relais. */
  @Get('archives')
  archives() { return this.live.archives(); }

  /** Jeton pour le lien seeduction://live/<jeton> (lecteur desktop : VLC lit le son et l'image d'origine, sans conversion). */
  @Post('player')
  player() { return this.live.createPlayerToken(); }
}

/** Liste publique et limitée aux reprises terminées : le flux est déjà public sur le relais, mais les secrets de contrôle restent privés. */
@Controller('live/public')
export class LivePublicController {
  constructor(private live: LiveService) {}

  // Plusieurs widgets peuvent demander la même liste : une seule interrogation du relais toutes les 30 s.
  private archivesMemo = createMemo(30_000, 1);

  @Get('archives')
  archives() {
    return this.archivesMemo.get('archives', async () => {
      const result = await this.live.archives();
      return { items: (result.items ?? []).filter((item: any) => item.ready).slice(0, 3) };
    });
  }

  /** État public minimal du relais : permet au widget RÉSOTIK d'activer le bouton
   * dès qu'une diffusion démarre, même avant la mise au jeu du Canadien. */
  private liveStatusMemo = createMemo(5_000, 1);

  @Get('status')
  status() {
    return this.liveStatusMemo.get('status', async () => {
      const state = await this.live.forMembers();
      return { live: Boolean(state.live) };
    });
  }
}

/** Consommé une seule fois par le lecteur desktop (pas de session web : le jeton en tient lieu). */
@Controller('live/player')
export class LivePlayerController {
  constructor(private live: LiveService) {}

  @Get(':token')
  resolve(@Param('token') token: string) { return this.live.resolvePlayerToken(token); }
}

/** Admin > Direct : relais, flux et calendrier. Réservé à l'administration (les adresses des flux peuvent contenir des jetons). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OWNER')
@Controller('admin/live')
export class LiveAdminController {
  constructor(private live: LiveService, private audit: AuditService) {}

  @Get()
  overview() { return this.live.overview(); }

  @Put('config')
  async saveConfig(@Body() body: any, @Request() req: any) {
    const cfg = await this.live.saveConfig(body);
    await this.audit.log(req.user.userId, 'LIVE_CONFIG', { enabled: cfg.enabled, controlUrl: cfg.controlUrl, onDemand: cfg.onDemand, timezone: cfg.timezone });
    return this.live.publicConfig(cfg);
  }

  @Post('test')
  test() { return this.live.testRelay(); }

  /** Panneau de test dans la vidéo pendant 2 minutes (mode « tout convertir »). */
  @Post('bug-test')
  bugTest() { return this.live.startBugTest(); }

  /** Chat, réactions et leurs limites pendant un direct. */
  @Put('interactions')
  async saveInteractions(@Body() body: any, @Request() req: any) {
    const cfg = await this.live.saveInteractions(body);
    await this.audit.log(req.user.userId, 'LIVE_CONFIG', { interactions: cfg });
    return cfg;
  }

  /** Renvoie tout de suite l'état voulu au relais (sinon c'est fait toutes les 20 secondes). */
  @Post('sync')
  async sync() { await this.live.sync(true); return this.live.overview(); }

  @Post('streams')
  async createStream(@Body() body: any, @Request() req: any) {
    const row = await this.live.createStream(body);
    await this.audit.log(req.user.userId, 'LIVE_STREAM_SAVE', { id: row.id, name: row.name });
    return row;
  }

  @Put('streams/:id')
  async updateStream(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    const row = await this.live.updateStream(id, body);
    await this.audit.log(req.user.userId, 'LIVE_STREAM_SAVE', { id, name: row.name });
    return row;
  }

  @Delete('streams/:id')
  async deleteStream(@Param('id') id: string, @Request() req: any) {
    await this.live.deleteStream(id);
    await this.audit.log(req.user.userId, 'LIVE_STREAM_DELETE', { id });
    return { ok: true };
  }

  @Post('slots')
  async createSlot(@Body() body: any, @Request() req: any) {
    const row = await this.live.createSlot(body);
    await this.audit.log(req.user.userId, 'LIVE_SLOT_SAVE', { id: row.id, streamId: row.streamId, startsAt: row.startsAt, repeat: row.repeat });
    return row;
  }

  @Put('slots/:id')
  async updateSlot(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    const row = await this.live.updateSlot(id, body);
    await this.audit.log(req.user.userId, 'LIVE_SLOT_SAVE', { id, streamId: row.streamId, startsAt: row.startsAt, repeat: row.repeat });
    return row;
  }

  @Delete('slots/:id')
  async deleteSlot(@Param('id') id: string, @Request() req: any) {
    await this.live.deleteSlot(id);
    await this.audit.log(req.user.userId, 'LIVE_SLOT_DELETE', { id });
    return { ok: true };
  }
}

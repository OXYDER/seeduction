import { Body, Controller, Delete, ForbiddenException, Get, Headers, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { assertPerm } from '../common/utils/account';
import { Request, Response } from 'express';
import { PrismaService } from '../common/prisma.service';
import { StreamService } from './stream.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RateGate } from '../common/utils/rate-gate';
import { clientIp } from '../common/utils/client-ip';

const MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
};

function mimeFor(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

// La passkey (comme pour le tracker et les téléchargements) identifie le spectateur : une balise <video> ne peut pas
// envoyer l'en-tête Authorization, elle ne fait qu'une requête GET simple — d'où l'identifiant dans l'URL.
/** Routes identifiées par passkey (sans jeton de session) : limitées par passkey et par adresse IP. */
const pingGate = new RateGate(120, 60_000);
const streamGate = new RateGate(900, 60_000);
const gate = (g: RateGate, passkey: unknown, req: any) => { g.take('k:' + String(passkey ?? '').slice(0, 64)); g.take('ip:' + clientIp(req)); };

@Controller('stream')
export class StreamController {
  constructor(private prisma: PrismaService, private streamService: StreamService) {}

  /**
   * Jeton à usage unique pour le lecteur desktop (voir desktop-player/) : le bouton « Ouvrir dans le lecteur »
   * appelle ceci pour obtenir le lien `seeduction://stream/<jeton>`, qui ouvre automatiquement le logiciel installé
   * sur le PC du membre. Aucun format n'est limité côté lecteur desktop (contrairement au lecteur du navigateur ci-
   * dessous) : VLC lit à peu près tout, y compris les .mkv en x265.
   */
  @UseGuards(JwtAuthGuard)
  @Post('session')
  createSession(@Body() body: { torrentId: string; fileIndex?: number }, @Req() req: any) {
    assertPerm(req, 'download');
    const token = this.streamService.createPlaySession(req.user.accountId ?? req.user.userId, body.torrentId, Number(body.fileIndex) || 0, req.user.userId);
    return { token };
  }

  /** Consommé une seule fois par le lecteur desktop (pas par le navigateur) : pas d'authentification, le jeton en tient lieu. */
  @Get('session/:token')
  resolveSession(@Param('token') token: string, @Headers('user-agent') ua?: string) {
    return this.streamService.resolvePlaySession(token, ua);
  }

  /**
   * Ping périodique du lecteur desktop pendant la lecture (« en train de regarder X »), identifié par passkey —
   * transporte aussi la position de lecture courante (voir StreamService.pingWatching).
   */
  @Post('watching')
  watching(@Body() body: { passkey: string; torrentId: string; positionSeconds?: number; durationSeconds?: number; fileIndex?: number; profileId?: string; playing?: boolean }, @Headers('user-agent') ua: string | undefined, @Req() req: any) {
    gate(pingGate, body?.passkey, req);
    return this.streamService.pingWatching(body?.passkey, body?.torrentId, body?.positionSeconds, body?.durationSeconds, body?.fileIndex, ua, body?.profileId, body?.playing);
  }

  /** Dernière position connue pour ce fichier, identifiée par la passkey (lecteur Android) : la reprise suit le membre d'un appareil à l'autre. */
  @Get('resume')
  resume(@Query('passkey') passkey: string, @Query('torrentId') torrentId: string, @Query('fileIndex') fileIndex: string, @Req() req: any, @Query('profileId') profileId?: string) {
    gate(pingGate, passkey, req);
    return this.streamService.resumeByPasskey(passkey, String(torrentId ?? ''), Math.max(0, Math.floor(Number(fileIndex) || 0)), profileId);
  }

  /** Appelé une fois à la fermeture du lecteur : revient au statut immédiatement plutôt que d'attendre l'expiration. */
  @Post('watching/stop')
  stopWatching(@Body() body: { passkey: string }, @Req() req: any) {
    gate(pingGate, body?.passkey, req);
    return this.streamService.stopWatching(body?.passkey);
  }

  /** Pour le bouton « Reprendre la lecture à xx:xx » sur la fiche torrent (site web, authentifié par JWT). */
  @UseGuards(JwtAuthGuard)
  @Get('position/:torrentId')
  getPosition(@Param('torrentId') torrentId: string, @Req() req: any) {
    return this.streamService.getPosition(req.user.userId, torrentId);
  }

  /** « Continuer à regarder » (accueil) : ce qui est en cours et les épisodes suivants disponibles. */
  @UseGuards(JwtAuthGuard)
  @Get('continue')
  continueWatching(@Req() req: any, @Query('next') next?: string) {
    return this.streamService.continueWatching(req.user.accountId ?? req.user.userId, req.user.userId, next === 'all' ? 80 : 20);
  }

  /** Retire un titre de « Continuer à regarder ». */
  @UseGuards(JwtAuthGuard)
  @Delete('continue/:torrentId')
  forget(@Param('torrentId') torrentId: string, @Req() req: any) {
    return this.streamService.forgetPosition(req.user.userId, torrentId);
  }

  @Get(':torrentId')
  async stream(
    @Param('torrentId') torrentId: string,
    @Query('passkey') passkey: string,
    @Query('file') fileIndexRaw: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    gate(streamGate, passkey, req);
    const user = passkey ? await this.prisma.user.findUnique({ where: { passkey } }) : null;
    if (!user || user.status === 'BANNED') throw new ForbiddenException('Accès refusé');

    const fileIndex = Number.parseInt(fileIndexRaw ?? '0', 10) || 0;
    const file = await this.streamService.getFile(torrentId, user.id, fileIndex);
    const mime = mimeFor(file.name);
    const range = req.headers.range;

    if (!range) {
      res.writeHead(200, { 'Content-Length': file.length, 'Content-Type': mime, 'Accept-Ranges': 'bytes' });
      const whole = file.createReadStream(); whole.pipe(res); res.on('close', () => whole.destroy());
      return;
    }

    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match?.[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match?.[2] ? Number.parseInt(match[2], 10) : file.length - 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${file.length}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': mime,
    });
    const part = file.createReadStream({ start, end }); part.pipe(res); res.on('close', () => part.destroy());
  }
}

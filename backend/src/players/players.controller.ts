import { BadRequestException, Controller, Get, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import { isPlatform, PlayersService } from './players.service';

/** Public : la liste des versions des lecteurs (page de téléchargement, mises à jour des lecteurs) et les installateurs eux-mêmes. */
@Controller('downloads/players')
export class PlayersPublicController {
  constructor(private players: PlayersService) {}

  @Get()
  list() { return this.players.publicList(); }

  /** Nouveautés de l'application, version par version (page de l'application et administration). */
  @Get('changelog')
  changelog() { return this.players.changelog(); }

  /** Adresse fixe (tutoriel, Downloader, anciennes applications) : renvoie vers le fichier publié en ce moment. */
  @Get(':platform')
  async latest(@Param('platform') platform: string, @Res() res: Response) {
    if (!isPlatform(platform)) throw new BadRequestException('Système inconnu.');
    const f = await this.players.fileFor(platform);
    res.setHeader('Cache-Control', 'no-cache');
    res.redirect(302, f.url);
  }

  /** Le fichier lui-même : son adresse change à chaque publication, il peut donc être gardé un an (navigateur et Cloudflare). */
  @Get(':platform/:tag/:name')
  async file(@Param('platform') platform: string, @Param('tag') tag: string, @Res() res: Response) {
    if (!isPlatform(platform)) throw new BadRequestException('Système inconnu.');
    const f = await this.players.fileFor(platform);
    if (tag !== f.tag) {
      res.setHeader('Cache-Control', 'no-cache');
      return res.redirect(302, f.url); // ancienne adresse : vers la version actuelle
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.type(f.mime);
    res.download(f.path, f.name);
  }
}

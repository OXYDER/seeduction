import { Controller, Get, Post, Param, Query, UseGuards, UseInterceptors, UploadedFile, Res, NotFoundException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import * as fs from 'fs/promises';
import * as path from 'path';
import { CoversService } from './covers.service';
import { thumbnailFor } from './thumbnails';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

@Controller('covers')
export class CoversController {
  constructor(private coversService: CoversService) {}

  /** Pas d'auth : ce sont des affiches/pochettes publiques, servies via de simples balises <img>. */
  @Get(':filename')
  async serve(@Param('filename') filename: string, @Query('w') w: string | undefined, @Res() res: Response) {
    const filePath = this.coversService.resolveFilePath(filename);
    let buffer: Buffer;
    let small: string | null = null;
    try {
      if (w) {
        await fs.access(filePath); // une image retirée ne doit pas survivre par sa miniature
        small = await thumbnailFor(filePath, filename, Number(w));
      }
      buffer = await fs.readFile(small ?? filePath);
    } catch {
      throw new NotFoundException('Image introuvable');
    }
    const ext = path.extname(small ?? filename).slice(1).toLowerCase();
    res.set({
      'Content-Type': CONTENT_TYPE_BY_EXT[ext] ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(buffer);
  }

  /** Remplacement manuel d'une pochette (au lieu de celle trouvée automatiquement). */
  @UseGuards(JwtAuthGuard)
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  async upload(@UploadedFile() file: Express.Multer.File) {
    const url = await this.coversService.saveUpload(file);
    return { url };
  }
}

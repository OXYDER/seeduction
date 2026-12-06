import { Injectable, BadRequestException, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { assertPublicUrl } from '../importer/net-guard';
import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { optimizeImage } from './image-optimize';
import { prepareAllThumbnails, queueThumbnails } from './thumbnails';

const STORAGE_DIR = process.env.COVER_STORAGE_DIR ?? './storage/covers';
const MAX_BYTES = 8 * 1024 * 1024; // 8 Mo : taille maximale d'une image enregistrée telle quelle (sans compression possible)
const MAX_INCOMING = 25 * 1024 * 1024; // 25 Mo : taille maximale reçue, avant compression (l'image enregistrée est bien plus légère)
const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Stocke les pochettes/affiches sur le disque de Seeduction lui-même — le
 * site ne doit jamais dépendre en continu d'un service externe (TMDB, Deezer,
 * Google Books) pour afficher une image déjà utilisée.
 */
@Injectable()
export class CoversService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CoversService.name);

  /** Une minute après le démarrage : les miniatures des images déjà sur le site (et celles perdues par une restauration) sont préparées en arrière-plan. */
  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    setTimeout(() => {
      prepareAllThumbnails(path.resolve(STORAGE_DIR))
        .then((n) => { if (n) this.logger.log(`Miniatures préparées pour ${n} image(s)`); })
        .catch((e) => this.logger.warn(`Préparation des miniatures : ${e?.message ?? e}`));
    }, 60_000).unref();
  }

  /** Télécharge une image depuis une URL externe et la sauvegarde localement une fois pour toutes. */
  async saveFromUrl(url: string): Promise<string> {
    if (!/^https?:\/\//i.test(url)) throw new BadRequestException("URL d'image invalide");

    // le site ne télécharge jamais depuis une adresse interne (réseau du NAS, autres conteneurs, service de métadonnées d'un cloud)
    try { url = await assertPublicUrl(url); } catch { throw new BadRequestException("Adresse d'image refusée"); }

    // Les redirections sont suivies à la main (3 au plus) et chaque adresse est revérifiée : une adresse publique ne doit pas pouvoir renvoyer vers le réseau interne.
    let res: Response | undefined;
    try {
      for (let hop = 0; hop <= 3; hop++) {
        res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          if (hop === 3) throw new Error('trop de redirections');
          url = await assertPublicUrl(new URL(res.headers.get('location') as string, url).toString());
          continue;
        }
        break;
      }
    } catch {
      throw new BadRequestException("Impossible de télécharger l'image");
    }
    if (!res || !res.ok) throw new BadRequestException(`Téléchargement de l'image échoué (${res?.status ?? 'aucune réponse'})`);

    const contentType = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
    const ext = EXT_BY_MIME[contentType];
    if (!ext) throw new BadRequestException('Type de fichier non supporté (jpeg/png/webp uniquement)');

    // Lecture par morceaux : on s'arrête dès que la limite est dépassée (au lieu de charger un flux sans fin en mémoire).
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_INCOMING) throw new BadRequestException('Image trop volumineuse (25 Mo max)');
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > MAX_INCOMING) throw new BadRequestException('Image trop volumineuse (25 Mo max)');
        chunks.push(Buffer.from(chunk));
      }
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException("Impossible de télécharger l'image");
    }
    const buffer = Buffer.concat(chunks);

    return this.saveBuffer(buffer, ext);
  }

  /**
   * Image envoyée dans une conversation (Messenger) : comme saveUpload, mais les GIF animés sont acceptés (10 Mo max).
   * Le type est vérifié sur le contenu (signature « GIF87a / GIF89a »), pas seulement sur ce que déclare le navigateur.
   */
  async saveChatImage(file: Express.Multer.File): Promise<string> {
    if (file.mimetype?.toLowerCase() === 'image/gif') {
      if (file.size > 10 * 1024 * 1024) throw new BadRequestException('GIF trop volumineux (10 Mo max)');
      if (!/^GIF8[79]a/.test(file.buffer.subarray(0, 6).toString('latin1'))) throw new BadRequestException("Ce fichier n'est pas un GIF valide");
      return this.saveBuffer(file.buffer, 'gif');
    }
    return this.saveUpload(file);
  }

  async saveUpload(file: Express.Multer.File): Promise<string> {
    const ext = EXT_BY_MIME[file.mimetype?.toLowerCase()];
    if (!ext) throw new BadRequestException('Type de fichier non supporté (jpeg/png/webp uniquement)');
    if (file.size > MAX_INCOMING) throw new BadRequestException('Image trop volumineuse (25 Mo max)');
    return this.saveBuffer(file.buffer, ext);
  }

  /** Image produite par une IA : type vérifié sur le contenu (signature PNG / JPEG / WebP), 8 Mo maximum. */
  async saveGenerated(buffer: Buffer): Promise<string> {
    if (buffer.length > MAX_INCOMING) throw new BadRequestException('Image générée trop volumineuse (25 Mo max)');
    const isPng = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const isWebp = buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP';
    const ext = isPng ? 'png' : isJpg ? 'jpg' : isWebp ? 'webp' : null;
    if (!ext) throw new BadRequestException("L'image renvoyée n'est pas un PNG, un JPEG ou un WebP valide");
    return this.saveBuffer(buffer, ext);
  }

  private async saveBuffer(input: Buffer, inputExt: string): Promise<string> {
    // Compression automatique (redimensionnement + WebP) ; sans elle, l'ancienne limite de 8 Mo s'applique.
    const { buffer, ext, compressed } = await optimizeImage(input, inputExt);
    if (!compressed && buffer.length > MAX_BYTES && inputExt !== 'gif') throw new BadRequestException('Image trop volumineuse (8 Mo max)');
    await fs.mkdir(STORAGE_DIR, { recursive: true });
    const filename = `${randomUUID()}.${ext}`;
    await fs.writeFile(path.join(STORAGE_DIR, filename), buffer);
    // Les miniatures sont fabriquées tout de suite (en arrière-plan) : le premier visiteur ne les attend pas.
    void queueThumbnails(path.join(STORAGE_DIR, filename), filename);
    // Préfixe /api inclus : la valeur est utilisée telle quelle en <img src>
    // côté client et embarquée telle quelle dans le BBCode ([img]...[/img]).
    return `/api/covers/${filename}`;
  }

  resolveFilePath(filename: string): string {
    // Un nom de fichier généré par randomUUID() ne peut pas contenir de
    // séparateur de chemin, mais on le vérifie explicitement (paramètre
    // fourni par le client) avant de construire un chemin disque.
    if (!/^[a-f0-9-]+\.(jpg|png|webp|gif)$/i.test(filename)) throw new BadRequestException('Nom de fichier invalide');
    return path.join(STORAGE_DIR, filename);
  }
}

import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, finalize } from 'rxjs';
import { UsageService } from './usage.service';

const SLOW_MS = 1500;
/** Ce qui est long par nature (fichiers, vidéo, sauvegardes, IA) n'est pas une lenteur à corriger. */
const EXPECTED_LONG = /upload|stream|backup|sauvegarde|import|download|live|generate|\/ai\b/i;

/** Compte les actions lentes, par route (jamais l'adresse réelle : ni identifiant, ni passkey, ni recherche). */
@Injectable()
export class UsageInterceptor implements NestInterceptor {
  constructor(private usage: UsageService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest();
    const start = Date.now();
    return next.handle().pipe(finalize(() => {
      const ms = Date.now() - start;
      const path = String(req.route?.path ?? '').replace(/^\/api/, '');
      if (ms >= SLOW_MS && path && !EXPECTED_LONG.test(path)) this.usage.note('slow', `${req.method} ${path}`, 1, ms);
    }));
  }
}

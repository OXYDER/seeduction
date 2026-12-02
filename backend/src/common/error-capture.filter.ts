import { ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { recordError } from './utils/error-sink';

/**
 * Filtre d'exceptions de Nest, inchangé dans sa réponse (c'est celui par défaut), mais qui note d'abord toute erreur serveur (5xx) dans Admin > Erreurs
 * avec la route, la méthode, le membre et son navigateur. Les refus normaux (401, 403, 404, 400...) ne sont pas des erreurs du site et ne sont pas notés.
 */
@Catch()
export class ErrorCaptureFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    try {
      if (host.getType() === 'http') {
        const req = host.switchToHttp().getRequest();
        const status = exception instanceof HttpException ? exception.getStatus() : 500;
        if (status >= 500) {
          const e = exception as any;
          recordError({
            category: 'api', message: String(e?.message ?? e), stack: e?.stack, route: req?.originalUrl ?? req?.url, method: req?.method, status, code: e?.code,
            userId: req?.user?.accountId ?? req?.user?.userId, userAgent: req?.headers?.['user-agent'],
          });
        }
      }
    } catch { /* ne jamais gêner la réponse */ }
    super.catch(exception, host);
  }
}

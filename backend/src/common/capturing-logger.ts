import { ConsoleLogger } from '@nestjs/common';
import { recordError } from './utils/error-sink';

/**
 * Journal de Nest habituel (même affichage dans `docker compose logs`), qui envoie en plus chaque erreur et chaque avertissement vers Admin > Erreurs :
 * tous les `this.logger.error(...)` / `this.logger.warn(...)` du site y arrivent sans rien changer aux services.
 */
export class CapturingLogger extends ConsoleLogger {
  error(message: any, ...rest: any[]) { super.error(message, ...rest); this.capture('error', message, rest); }
  warn(message: any, ...rest: any[]) { super.warn(message, ...rest); this.capture('warn', message, rest); }

  private capture(level: 'error' | 'warn', message: any, rest: any[]) {
    try {
      const strings = rest.filter((r) => typeof r === 'string') as string[];
      let stack: string | undefined; let context: string | undefined;
      if (strings.length >= 2) { stack = strings[0]; context = strings[strings.length - 1]; }
      else if (strings.length === 1) { if (/\n\s+at /.test(strings[0])) stack = strings[0]; else context = strings[0]; }
      if (context === 'ExceptionsHandler') return; // déjà enregistré par le filtre, avec la route et le membre
      const text = message instanceof Error ? message.message : typeof message === 'string' ? message : JSON.stringify(message) ?? String(message);
      recordError({ level, message: text, stack: message instanceof Error ? message.stack : stack, context });
    } catch { /* le journal ne doit jamais casser le site */ }
  }
}

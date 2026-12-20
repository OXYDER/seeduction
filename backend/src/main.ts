import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { MetricsService } from './monitoring/metrics.service';
import { lockState } from './lockdown/lockdown-state';
import { CapturingLogger } from './common/capturing-logger';
import { ErrorCaptureFilter } from './common/error-capture.filter';
import { noteCrash } from './common/crash-file';
import { PeerStore } from './tracker/peer-store.service';
import { MemberActivityService } from './member-activity/member-activity.service';

// Les champs Prisma BigInt (ratio, tailles de torrent, ...) font planter
// JSON.stringify par défaut ; on les sérialise en string pour tous les endpoints.
(BigInt.prototype as any).toJSON = function () {
  return this.toString();
};

// Arrêt brutal (exception ou promesse rejetée jamais traitée) : la cause est notée avant la mort du processus, pour Admin > Erreurs. N'empêche pas l'arrêt, ne change rien d'autre.
process.on('uncaughtExceptionMonitor', (err, origin) => noteCrash(err, origin));

/** Le secret de session ne doit jamais être la valeur publique du code ou de l'exemple : avec elle, n'importe qui fabrique une session administrateur. Le serveur refuse de démarrer. */
function assertSessionSecret() {
  const s = process.env.JWT_SECRET;
  const publicValue = !s || ['change-me-in-.env', 'change-me-generate-a-long-random-string', 'changeme', 'change-me', 'secret', 'password'].includes(s.trim().toLowerCase());
  if (publicValue && process.env.NODE_ENV !== 'test') {
    console.error("⛔ JWT_SECRET est absent ou resté à une valeur publique : le site refuse de démarrer (n'importe qui pourrait fabriquer une session administrateur).");
    console.error('   Mets une longue valeur aléatoire dans backend/.env (ex. : openssl rand -hex 48), puis relance. Les membres devront se reconnecter.');
    process.exit(1);
  }
}

async function bootstrap() {
  assertSessionSecret();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, logger: new CapturingLogger() });
  app.useGlobalFilters(new ErrorCaptureFilter(app.get(HttpAdapterHost).httpAdapter));

  // Adresse IP réelle du visiteur (limites de débit, journaux) : on fait confiance à N proxys devant le backend (2 par défaut : Nginx Proxy Manager + le nginx du site ; 3 avec Cloudflare).
  (app.getHttpAdapter().getInstance() as any).set('trust proxy', Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS ?? 2) || 2));
  (app.getHttpAdapter().getInstance() as any).disable('x-powered-by');
  app.use((_req: any, res: any, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  // Les navigateurs envoient les rapports de sécurité (CSP) avec un type de contenu particulier : on l'accepte en plus du JSON ordinaire.
  // (Ne pas ajouter un analyseur « json » avec app.use : Nest croirait le sien déjà installé et plus aucune requête JSON ne serait lue.)
  app.useBodyParser('json', { type: ['application/json', 'application/csp-report', 'application/reports+json'] });
  // RÉSOTIK lit uniquement les métadonnées publiques des reprises dans son widget Les Canadiens.
  // On conserve les origines déjà configurées et on autorise aussi le domaine du portail; le mode
  // '*' existant reste inchangé lorsqu'aucune liste CORS restrictive n'est configurée.
  const configuredCorsOrigins = process.env.CORS_ORIGIN?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? [];
  const corsOrigin = configuredCorsOrigins.length === 0 || configuredCorsOrigins.includes('*')
    ? '*'
    : [...new Set([...configuredCorsOrigins, 'https://resotik.ca', 'https://www.resotik.ca', 'https://portail.resotik.ca'])];
  app.enableCors({ origin: corsOrigin });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.setGlobalPrefix('api', { exclude: ['tracker/(.*)'] }); // le tracker BitTorrent reste hors /api

  // Alerte générale : tant que le site est verrouillé (ou en cours de verrouillage / de restauration), tout est refusé sauf
  // l'état du verrouillage et le déblocage par mot de passe. Placé avant tout le reste, y compris l'annonce des torrents.
  app.use((req: any, res: any, next: () => void) => {
    if (!lockState.blocking) return next();
    if (req.method === 'OPTIONS') return next();
    const url = String(req.originalUrl ?? req.url ?? '').split('?')[0];
    if (url === '/api/lockdown/status' || url === '/api/lockdown/unlock') return next();
    res.status(503).set('Retry-After', '300').json({ lockdown: true, message: 'Site verrouillé : alerte de sécurité en cours.' });
  });

  const metrics = app.get(MetricsService);
  app.use((req: any, res: any, next: () => void) => {
    const t0 = Date.now();
    res.on('finish', () => { metrics.record(req.originalUrl ?? req.url, res.statusCode); metrics.timing(req.originalUrl ?? req.url, Date.now() - t0); });
    next();
  });

  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  // Arrêt (redéploiement, redémarrage) : ce que le tracker garde encore en mémoire est écrit avant de partir (7 s au plus, Docker en laisse 10).
  const store = app.get(PeerStore, { strict: false });
  const journal = app.get(MemberActivityService, { strict: false });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void Promise.race([Promise.all([store.flush(), journal.flush()]), new Promise((r) => setTimeout(r, 7000))]).finally(() => process.exit(0));
    });
  }
  console.log(`🚀 Mega Tracker backend démarré sur le port ${port}`);
}
bootstrap();

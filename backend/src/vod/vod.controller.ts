import { WatchService } from '../metadata/watch.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { VodSegmentsService } from './vod-segments.service';
import { randomBytes } from 'crypto';
import { assertPerm } from '../common/utils/account';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { VodLiveService } from './vod-live.service';
import { VodService, type VodViewer } from './vod.service';
import { VodAdultService } from './vod-adult.service';
import { VodStallService } from './vod-stall.service';

/** Octets aléatoires (non compressibles) servis pour mesurer la connexion de l'appareil. */
const SPEEDTEST_BYTES = randomBytes(4 * 1024 * 1024);

const viewerOf = (req: any): VodViewer => ({ userId: req.user.userId, accountId: req.user.accountId ?? req.user.userId, username: req.user.username, role: req.user.role, fam: !!req.user.fam, adultPass: String(req.headers?.['x-adult-pass'] ?? '').slice(0, 80) || null });

/** « Seeduction TV » : catalogue vidéo de l'application Android, réservé aux donateurs, fondateurs et uploaders (voir VodService). */
/** Dernier test de débit servi à chaque membre. */
const speedtestAt = new Map<string, number>();

/** La langue préférée envoyée par l'application (« auto » ou autre chose : aucune). */
const audioPref = (v: unknown): string | null => (/^(vff|vfq|vfi|vo)$/i.test(String(v ?? '')) ? String(v).toLowerCase() : null);

@Controller('vod')
export class VodController {
  constructor(private vod: VodService, private live: VodLiveService, private segments: VodSegmentsService, private gate: VodAdultService, private stall: VodStallService, private watch: WatchService) {}

  // ------------------------------------------------------------------ section XXX (NIP à quatre chiffres)

  /** La section est-elle activée dans ce compte, le NIP est-il encore « 0000 », cet appareil est-il passé ? (site et application) */
  @UseGuards(JwtAuthGuard)
  @Get('adult')
  adultState(@Req() req: any) {
    const v = viewerOf(req);
    return this.gate.state(v.userId, v.adultPass);
  }

  @UseGuards(JwtAuthGuard)
  @Post('adult/unlock')
  adultUnlock(@Body() body: { pin?: string }, @Req() req: any) {
    return this.gate.unlock(viewerOf(req).userId, body?.pin);
  }

  @UseGuards(JwtAuthGuard)
  @Post('adult/lock')
  adultLock(@Req() req: any) {
    return this.gate.lock(viewerOf(req).adultPass);
  }

  /** Changer le NIP : avec le NIP actuel, ou avec le mot de passe du compte. */
  @UseGuards(JwtAuthGuard)
  @Post('adult/pin')
  adultPin(@Body() body: { newPin?: string; currentPin?: string; password?: string }, @Req() req: any) {
    const v = viewerOf(req);
    return this.gate.changePin(v.userId, v.accountId, body ?? {});
  }

  @UseGuards(JwtAuthGuard)
  @Get('adult/home')
  adultHome(@Req() req: any) {
    return this.vod.adultHome(viewerOf(req));
  }

  /** Le membre (ou le profil) connecté dans l'application : son nom, son avatar et son statut, pour le haut de l'écran. */
  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req: any) {
    const v = viewerOf(req);
    return this.vod.me(v.userId, v.accountId);
  }

  /** L'application demande, parmi les torrents qu'elle garde sur l'appareil, lesquels n'existent plus (elle les supprime). */
  @UseGuards(JwtAuthGuard)
  @Post('shared/gone')
  sharedGone(@Body() body: { ids?: unknown }) {
    return this.vod.goneTorrents(body?.ids);
  }

  /** « Ma liste » (les favoris du site). */
  @UseGuards(JwtAuthGuard)
  @Post('mylist')
  myList(@Body() body: { torrentId?: string; on?: boolean }, @Req() req: any) {
    return this.vod.setList(viewerOf(req), String(body?.torrentId ?? ''), body?.on !== false);
  }


  /** Un épisode précis d'une série en favori (« Ma liste » garde la série entière). */
  @UseGuards(JwtAuthGuard)
  @Post('episode-favorite')
  episodeFavorite(@Body() body: { torrentId?: string; fileIndex?: number; season?: number; episode?: number; on?: boolean }, @Req() req: any) {
    return this.vod.setEpisodeFavorite(viewerOf(req), body ?? {});
  }

  /** Repères « Passer l'intro » et « Passer le générique » du fichier qu'on lit (TheIntroDB, filtrés) ; tout est nul quand rien de sûr n'est connu. */
  @UseGuards(JwtAuthGuard)
  @Get('segments/:torrentId')
  async skipSegments(@Param('torrentId') torrentId: string, @Query('fileIndex') fileIndex: string | undefined, @Query('durationMs') durationMs: string | undefined, @Req() req: any) {
    await this.vod.assertAccess(viewerOf(req).accountId);
    const fi = Math.max(0, Math.min(10_000, Math.floor(Number(fileIndex) || 0)));
    return this.segments.forTorrent(String(torrentId).slice(0, 64), fi, Number(durationMs) > 0 ? Number(durationMs) : null);
  }

  /** Statistiques de Seeduction TV (page Statistiques du site, administration) : que des totaux, jamais de noms ; ouvert à tout membre connecté. */
  @UseGuards(JwtAuthGuard)
  @Get('stats/global')
  async globalStats() {
    const [tv, promo] = await Promise.all([this.live.tvStats(), this.vod.promo().catch(() => null)]);
    return { ...tv, catalogue: promo ? { movies: promo.movies, series: promo.series, fresh: promo.fresh } : null };
  }

  /** Pour la page « Lecteur » du site : ce compte a-t-il droit au catalogue, et pourquoi. */
  @UseGuards(JwtAuthGuard)
  @Get('status')
  status(@Req() req: any) {
    return this.vod.status(viewerOf(req).accountId);
  }

  /** Seeduction TV est-il ouvert à tous en ce moment, et à ce compte ? Répond même sans droit au catalogue : l'application s'en sert pour prévenir le membre. */
  @UseGuards(JwtAuthGuard)
  @Get('opening')
  opening(@Req() req: any) {
    return this.vod.openingFor(viewerOf(req).accountId);
  }

  /** Code d'association à saisir (ou lien à ouvrir) dans l'application. */
  @UseGuards(JwtAuthGuard)
  @Post('pair')
  pair(@Req() req: any) {
    assertPerm(req, 'download');
    return this.vod.pair(viewerOf(req));
  }

  /** Appelé par l'application avec le code : pas de session, le code (5 minutes, une seule fois) en tient lieu. */
  @Post('exchange')
  exchange(@Body() body: { code?: string }) {
    return this.vod.exchange(body?.code ?? '');
  }

  /** Session longue de l'application, pour le compte déjà connecté (identifiant + mot de passe passés par /auth/login) : refusée sans droit au catalogue. */
  @UseGuards(JwtAuthGuard)
  @Post('token')
  token(@Req() req: any) {
    assertPerm(req, 'download');
    return this.vod.session(viewerOf(req));
  }

  /** Télé ou box : demande un code à afficher à l'écran (public). */
  @Post('device/start')
  deviceStart() {
    return this.vod.deviceStart();
  }

  /** La télé demande si le code a été saisi sur le site (public : le code secret de l'appareil en tient lieu). */
  @Post('device/poll')
  devicePoll(@Body() body: { deviceCode?: string }) {
    return this.vod.devicePoll(body?.deviceCode ?? '');
  }

  /** Le membre saisit sur le site le code affiché sur sa télé. */
  @UseGuards(JwtAuthGuard)
  @Post('device/approve')
  deviceApprove(@Body() body: { code?: string }, @Req() req: any) {
    assertPerm(req, 'download');
    return this.vod.deviceApprove(viewerOf(req), body?.code ?? '');
  }

  @UseGuards(JwtAuthGuard)
  @Get('home')
  home(@Req() req: any) {
    return this.vod.home(viewerOf(req));
  }

  /** L'onglet « Enfants » : seulement le contenu pour enfants. */
  @UseGuards(JwtAuthGuard)
  @Get('kids/home')
  kidsHome(@Req() req: any) {
    return this.vod.kidsHome(viewerOf(req));
  }

  @UseGuards(JwtAuthGuard)
  @Get('search')
  search(@Query('q') q: string, @Req() req: any) {
    return this.vod.search(viewerOf(req), q);
  }

  /** Liste paginée : onglets Films / Séries, « Tout voir », genres, A–Z (kind, genre, sort, letter, q, page, size). */
  @UseGuards(JwtAuthGuard)
  @Get('browse')
  browse(@Query() query: Record<string, string>, @Req() req: any) {
    return this.vod.browse(viewerOf(req), query);
  }

  /** La bande A–Z d'une liste triée par nom : où commence chaque lettre (mêmes filtres que « browse »). */
  @UseGuards(JwtAuthGuard)
  @Get('letters')
  letters(@Query() query: Record<string, string>, @Req() req: any) {
    return this.vod.letters(viewerOf(req), query);
  }

  /** Les fêtes en cours (Noël...) pour les onglets Films et Séries. */
  @UseGuards(JwtAuthGuard)
  @Get('fetes')
  fetes(@Query('kind') kind: string | undefined, @Req() req: any) {
    return this.vod.fetes(viewerOf(req), kind);
  }

  @UseGuards(JwtAuthGuard)
  @Get('genres')
  genres(@Query('kind') kind: string, @Query('quebec') quebec: string | undefined, @Req() req: any) {
    return this.vod.genres(viewerOf(req), kind, quebec);
  }

  @UseGuards(JwtAuthGuard)
  @Get('studios')
  studios(@Req() req: any) {
    return this.vod.studios(viewerOf(req));
  }

  @UseGuards(JwtAuthGuard)
  @Get('sagas')
  sagas(@Req() req: any) {
    return this.vod.sagas(viewerOf(req));
  }

  @UseGuards(JwtAuthGuard)
  @Get('saga/:id')
  saga(@Param('id') id: string, @Req() req: any) {
    return this.vod.saga(viewerOf(req), id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('title/:id/watch')
  async whereToWatch(@Param('id') id: string, @Req() req: any) {
    const ref = await this.vod.watchRef(viewerOf(req), id);
    return { watch: ref ? await this.watch.lookup(ref) : null };
  }

  @UseGuards(JwtAuthGuard)
  @Get('title/:id')
  title(@Param('id') id: string, @Query('mbps') mbps: string, @Query('lang') lang: string, @Req() req: any) {
    const speed = Number(mbps);
    return this.vod.title(viewerOf(req), id, { mbps: Number.isFinite(speed) && speed > 0 ? Math.min(speed, 10_000) : null, lang: audioPref(lang) });
  }

  /** Anciennes versions de l'application seulement (les récentes mesurent hors du site) : l'appareil télécharge quelques Mo et calcule son débit (sert à recommander la qualité qui démarre vite). */
  @UseGuards(JwtAuthGuard)
  @Get('speedtest')
  speedtest(@Res() res: any, @Req() req: any) {
    // Un essai toutes les 20 secondes par membre : sans limite, on pouvait vider la bande passante du NAS avec cette seule route.
    const uid = String(req?.user?.accountId ?? req?.user?.userId ?? 'anon');
    const now = Date.now();
    if (now - (speedtestAt.get(uid) ?? 0) < 20_000) { res.status(429).json({ message: 'Un essai à la fois : patiente quelques secondes' }); return; }
    if (speedtestAt.size > 2000) speedtestAt.clear();
    speedtestAt.set(uid, now);
    res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Encoding': 'identity', 'Content-Length': String(SPEEDTEST_BYTES.length) });
    res.end(SPEEDTEST_BYTES);
  }

  /** La lecture d'une version bloque : son état et les autres versions à proposer. */
  @UseGuards(JwtAuthGuard)
  @Get('alternatives')
  alternatives(@Query('torrentId') torrentId: string, @Query('fileIndex') fileIndex: string, @Req() req: any) {
    return this.vod.alternatives(viewerOf(req), torrentId, fileIndex);
  }

  /** Une vidéo ne démarre pas à cause du partage : l'application le signale, le site avertit l'uploader et demande un reseed (une fois par jour). */
  @UseGuards(JwtAuthGuard)
  @Post('stalled')
  async stalled(@Body() body: { torrentId?: string }, @Req() req: any) {
    await this.vod.assertAccess(viewerOf(req).accountId);
    return this.stall.warn(viewerOf(req), body?.torrentId);
  }

  /** Fin d'un film : des titres proches de celui qu'on vient de regarder, avec la raison de chacun. */
  @UseGuards(JwtAuthGuard)
  @Get('after')
  after(@Query('torrentId') torrentId: string, @Req() req: any) {
    return this.vod.after(viewerOf(req), torrentId);
  }

  /** L'épisode suivant (sans en sauter un) ; dit s'il en manque un, et si une demande existe déjà. */
  @UseGuards(JwtAuthGuard)
  @Get('next')
  next(@Query('torrentId') torrentId: string, @Query('fileIndex') fileIndex: string, @Query('lang') lang: string, @Req() req: any) {
    return this.vod.next(viewerOf(req), torrentId, fileIndex, audioPref(lang));
  }

  /** Avant de lancer un épisode : une autre langue que les épisodes déjà vus de la série ? */
  @UseGuards(JwtAuthGuard)
  @Get('language-check')
  languageCheck(@Query('torrentId') torrentId: string, @Query('fileIndex') fileIndex: string, @Query('lang') lang: string, @Req() req: any) {
    return this.vod.languageCheck(viewerOf(req), torrentId, fileIndex, audioPref(lang));
  }

  /** Demande sur le site d'un épisode manquant. */
  @UseGuards(JwtAuthGuard)
  @Post('request-episode')
  requestEpisode(@Body() body: { torrentId: string; season: number; episode: number }, @Req() req: any) {
    assertPerm(req, 'download');
    return this.vod.requestEpisode(viewerOf(req), body?.torrentId, body?.season, body?.episode);
  }

  @UseGuards(JwtAuthGuard)
  @Get('person/:id')
  person(@Param('id') id: string, @Req() req: any) {
    return this.vod.person(viewerOf(req), id);
  }

  /** Aperçu au survol d'une affiche : la clé YouTube de la bande-annonce (ou null). */
  @UseGuards(JwtAuthGuard)
  @Get('trailer/:id')
  trailer(@Param('id') id: string, @Req() req: any) {
    return this.vod.previewTrailer(viewerOf(req), id);
  }

  /** Note interne : 1 à 5 étoiles (0 retire la note). */
  @UseGuards(JwtAuthGuard)
  @Post('rate')
  rate(@Body() body: { torrentId: string; score: number }, @Req() req: any) {
    return this.vod.rate(viewerOf(req), body?.torrentId, body?.score);
  }

  /** « Marquer comme vu » : sort le titre de « Continuer à regarder » (pour une série, l'épisode suivant prend sa place). `seen: false` efface la progression. */
  @UseGuards(JwtAuthGuard)
  @Post('seen')
  seen(@Body() body: { torrentId?: string; fileIndex?: number; seen?: boolean }, @Req() req: any) {
    return this.vod.setSeen(viewerOf(req), body?.torrentId, body?.fileIndex, body?.seen !== false);
  }

  /** « As-tu aimé cet épisode ? » : un pouce (like true ou false ; absent pour le retirer). */
  @UseGuards(JwtAuthGuard)
  @Post('episode-vote')
  episodeVote(@Body() body: { torrentId: string; fileIndex?: number; like?: boolean }, @Req() req: any) {
    return this.vod.voteEpisode(viewerOf(req), body?.torrentId, body?.fileIndex, body?.like);
  }

  /** Quoi demander à la fin d'un épisode ou d'un film : mon pouce pour ce fichier et ma note du titre. */
  @UseGuards(JwtAuthGuard)
  @Get('feeling')
  feeling(@Query('torrentId') torrentId: string, @Query('fileIndex') fileIndex: string, @Req() req: any) {
    return this.vod.feeling(viewerOf(req), torrentId, fileIndex);
  }

  @UseGuards(JwtAuthGuard)
  @Get('ratings')
  async ratings(@Req() req: any) {
    const v = viewerOf(req);
    await this.vod.assertAccess(v.accountId);
    return { items: await this.live.myRatings(v.userId) };
  }

  // ------------------------------------------------------------------ appareils, lecture en direct et statistiques (site et application)

  /** L'application se signale toutes les 3 s en lecture (12 s sinon) et reçoit les commandes envoyées depuis le site. En veille, la réponse attend une commande (25 s au plus). */
  @UseGuards(JwtAuthGuard)
  @Post('devices/ping')
  async ping(@Body() body: any, @Req() req: any, @Res({ passthrough: true }) res: any) {
    const v = viewerOf(req);
    await this.vod.assertAccess(v.accountId);
    return this.live.ping(v.accountId, body, (gone) => { if (res.destroyed) gone(); else res.once('close', gone); });
  }

  @UseGuards(JwtAuthGuard)
  @Get('devices')
  async devices(@Req() req: any, @Query('deviceKey') deviceKey?: string) {
    const v = viewerOf(req);
    await this.vod.assertAccess(v.accountId);
    return { items: await this.live.devices(v.accountId, typeof deviceKey === 'string' ? deviceKey.slice(0, 80) : undefined) };
  }

  @UseGuards(JwtAuthGuard)
  @Post('devices/:id/command')
  async command(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    assertPerm(req, 'download');
    const v = viewerOf(req);
    await this.vod.assertAccess(v.accountId);
    return this.live.command(v.accountId, id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('devices/:id')
  async rename(@Param('id') id: string, @Body() body: { name?: string; room?: string | null }, @Req() req: any) {
    const v = viewerOf(req);
    await this.vod.assertAccess(v.accountId);
    return this.live.rename(v.accountId, id, body?.name, body?.room);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('devices/:id')
  async forget(@Param('id') id: string, @Req() req: any) {
    const v = viewerOf(req);
    await this.vod.assertAccess(v.accountId);
    return this.live.forget(v.accountId, id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('stats')
  async stats(@Req() req: any) {
    const v = viewerOf(req);
    await this.vod.assertAccess(v.accountId);
    return this.live.stats(v.accountId, v.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('play')
  play(@Body() body: { torrentId: string; fileIndex?: number }, @Req() req: any) {
    assertPerm(req, 'download');
    return this.vod.play(viewerOf(req), body?.torrentId, body?.fileIndex);
  }
}

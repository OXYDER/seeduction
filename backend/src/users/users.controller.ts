import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards, Request } from '@nestjs/common';
import { UsersService } from './users.service';
import { accountOf, assertPerm } from '../common/utils/account';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { assertMaster } from '../common/utils/account';

@Controller('users')
export class UsersController {
  constructor(private usersService: UsersService) {}

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Request() req: any) {
    return this.usersService.getProfile(req.user.userId, req.user);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/tour')
  tour(@Request() req: any) {
    return this.usersService.tourPending(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('me/tour-done')
  tourDone(@Request() req: any) {
    return this.usersService.tourDone(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/profile')
  updateProfile(@Body() body: { avatarUrl?: string | null; signature?: string | null }, @Request() req: any) {
    return this.usersService.updateProfile(req.user.userId, body ?? {});
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/presence')
  setPresence(@Body() body: { status: string; statusText?: string | null }, @Request() req: any) {
    return this.usersService.setPresenceStatus(req.user.userId, body.status, body.statusText);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/dm-privacy')
  setDmPrivacy(@Body('value') value: string, @Request() req: any) {
    return this.usersService.setDmPrivacy(req.user.userId, value);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/default-view')
  setDefaultView(@Body('view') view: string, @Request() req: any) {
    return this.usersService.setDefaultView(req.user.userId, view);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/anonymity')
  setAnonymity(@Body() body: any, @Request() req: any) {
    assertMaster(req);
    return this.usersService.setAnonymity(req.user.accountId ?? req.user.userId, body);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/home-layout')
  setHomeLayout(@Body() body: any, @Request() req: any) {
    return this.usersService.setHomeLayout(req.user.userId, body);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/nav-prefs')
  setNavPrefs(@Body() body: any, @Request() req: any) {
    return this.usersService.setNavPrefs(req.user.userId, body);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/chat-rail')
  setChatRail(@Body() body: any, @Request() req: any) {
    return this.usersService.setChatRail(req.user.userId, body);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/chat-bubbles')
  setChatBubbles(@Body('enabled') enabled: boolean, @Request() req: any) {
    return this.usersService.setChatBubbles(req.user.userId, enabled);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/goal-sound')
  setGoalSound(@Body('enabled') enabled: unknown, @Request() req: any) {
    return this.usersService.setGoalSound(req.user.userId, enabled);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/tip-style')
  setTipStyle(@Body('style') style: string, @Request() req: any) {
    return this.usersService.setTipStyle(req.user.userId, style);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/last-seen-visibility')
  setShowLastSeen(@Body('enabled') enabled: boolean, @Request() req: any) {
    return this.usersService.setShowLastSeen(req.user.userId, enabled);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/watching-visibility')
  setShowWatchingStatus(@Body('enabled') enabled: boolean, @Request() req: any) {
    return this.usersService.setShowWatchingStatus(req.user.userId, enabled);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/adult')
  setAdult(@Body() body: { enabled: boolean; confirmAge?: boolean }, @Request() req: any) {
    assertPerm(req, 'adult');
    return this.usersService.setAdultPreference(req.user.userId, !!body?.enabled, !!body?.confirmAge);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/ratio-history')
  ratioHistory(@Request() req: any, @Query('days') days = '30') {
    return this.usersService.getRatioHistory(accountOf(req), parseInt(days, 10));
  }

  /** @pseudo cliqué dans un message, un sujet ou un commentaire : retrouve le membre par son pseudo. */
  @UseGuards(JwtAuthGuard)
  @Get('by-name/:username')
  byName(@Param('username') username: string) {
    return this.usersService.findByName(username);
  }

  /** Suggestions de pseudos quand on tape « @ » dans un éditeur. */
  @UseGuards(JwtAuthGuard)
  @Get('mention-search')
  mentionSearch(@Query('q') q = '') {
    return this.usersService.mentionSearch(q);
  }

  /** Couleurs de pseudo par rang (identifiants regroupés par rang). */
  @UseGuards(JwtAuthGuard)
  @Get('rank-colors')
  rankColors() {
    return this.usersService.rankColors();
  }

  /** Identifiants des comptes supprimés (petite icône à côté de leur pseudo) : aucune donnée personnelle. */
  @UseGuards(JwtAuthGuard)
  @Get('deleted-ids')
  deletedIds() {
    return this.usersService.deletedIds();
  }

  @UseGuards(JwtAuthGuard)
  @Get('leaderboard')
  leaderboard(@Query('limit') limit = '50') {
    return this.usersService.leaderboard(parseInt(limit, 10));
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  profile(@Param('id') id: string, @Request() req: any) {
    return this.usersService.getProfile(id, req.user);
  }
}

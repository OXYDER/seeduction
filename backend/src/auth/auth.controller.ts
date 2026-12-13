import { Body, Controller, Get, Post, Put, UseGuards, Request } from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { accountOf, assertMaster } from '../common/utils/account';
import { clientIp } from '../common/utils/client-ip';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  /** Administration : réglages des inscriptions ouvertes sans code. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OWNER')
  @Get('open-registration')
  openRegistration() {
    return this.authService.openRegistrationAdmin();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OWNER')
  @Put('open-registration')
  setOpenRegistration(@Body() body: any, @Request() req: any) {
    return this.authService.setOpenRegistration(req.user.userId, body, clientIp(req));
  }

  @Post('register')
  register(@Body() body: { inviteCode: string; username: string; email: string; password: string }, @Request() req: any) {
    return this.authService.register(body.inviteCode, body.username, body.email, body.password, clientIp(req));
  }

  @Post('login')
  login(@Body() body: { usernameOrEmail: string; password: string; totpToken?: string }, @Request() req: any) {
    return this.authService.login(body.usernameOrEmail, body.password, body.totpToken, clientIp(req), { userAgent: req.headers?.['user-agent'], device: req.headers?.['x-seeduction-device'] });
  }

  // ---- double authentification (2FA)

  @UseGuards(JwtAuthGuard)
  @Get('2fa/status')
  twoFactorStatus(@Request() req: any) {
    assertMaster(req);
    return this.authService.twoFactorStatus(accountOf(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('2fa/setup')
  setup2FA(@Request() req: any) {
    assertMaster(req);
    return this.authService.setup2FA(accountOf(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('2fa/confirm')
  confirm2FA(@Body('token') token: string, @Request() req: any) {
    assertMaster(req);
    return this.authService.confirm2FA(accountOf(req), token, clientIp(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('2fa/disable')
  disable2FA(@Body() body: { password: string; token: string }, @Request() req: any) {
    assertMaster(req);
    return this.authService.disable2FA(accountOf(req), body.password, body.token, clientIp(req));
  }

  // ---- mot de passe

  /** « Se déconnecter partout » : ferme toutes les sessions du compte. */
  @UseGuards(JwtAuthGuard)
  @Post('logout-all')
  logoutAll(@Request() req: any) {
    assertMaster(req);
    return this.authService.logoutAll(accountOf(req), clientIp(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  changePassword(@Body() body: { currentPassword: string; newPassword: string; totpToken?: string }, @Request() req: any) {
    assertMaster(req);
    return this.authService.changePassword(accountOf(req), body.currentPassword, body.newPassword, body.totpToken, clientIp(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-email')
  changeEmail(@Body() body: { currentPassword: string; newEmail: string; totpToken?: string }, @Request() req: any) {
    assertMaster(req);
    return this.authService.changeEmail(accountOf(req), body.currentPassword, body.newEmail, body.totpToken, clientIp(req));
  }

  /** Confirmation par courriel (inscription, changement de mot de passe ou de courriel) : code à 6 chiffres + identifiant de la demande, ou lien. */
  @Post('verify-email')
  verifyEmail(@Body() body: { challengeId?: string; code?: string; token?: string }, @Request() req: any) {
    return this.authService.verifyEmail(body ?? {}, clientIp(req));
  }

  @Get('features')
  async features() {
    // openRegistration : les inscriptions sont ouvertes sans code d'invitation (la page d'inscription en dépend).
    return { emailReset: this.authService.emailResetAvailable, emailVerification: this.authService.emailVerificationRequired, openRegistration: (await this.authService.openRegistration()).enabled };
  }

  @Post('forgot-password')
  forgotPassword(@Body('email') email: string, @Request() req: any) {
    return this.authService.forgotPassword(email, clientIp(req));
  }

  @Post('reset-password')
  resetPassword(@Body() body: { token: string; newPassword: string }, @Request() req: any) {
    return this.authService.resetPassword(body.token, body.newPassword, clientIp(req));
  }

  @UseGuards(JwtAuthGuard)
  @Get('logins')
  recentLogins(@Request() req: any) {
    assertMaster(req);
    return this.authService.recentLogins(accountOf(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('invite')
  createInvite(@Request() req: any) {
    assertMaster(req);
    return this.authService.createInvite(accountOf(req));
  }
}

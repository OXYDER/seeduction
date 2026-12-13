import { Body, Controller, Post, Req } from '@nestjs/common';
import { AttemptLimiter } from '../common/utils/attempt-limiter';
import { clientIp } from '../common/utils/client-ip';
import { MemberMailService } from './member-mail.service';

/**
 * Les pages ouvertes depuis un courriel, sans connexion. Sans le secret du lien, rien n'est montré ni accepté ;
 * le secret voyage dans le corps de la requête (jamais dans une adresse, qui finirait dans un journal).
 */
@Controller('mail-link')
export class MailLinkController {
  private limiter = new AttemptLimiter(40, 15 * 60_000);
  constructor(private members: MemberMailService) {}

  private guard(req: any) {
    const key = clientIp(req) ?? 'unknown';
    this.limiter.assertAllowed(key);
    this.limiter.fail(key); // chaque appel compte : impossible d'essayer des liens en série
  }

  @Post('check')
  check(@Body() body: { token?: string }, @Req() req: any) { this.guard(req); return this.members.checkLink(body?.token); }

  @Post('contact')
  contact(@Body() body: { token?: string; subject?: string; message?: string }, @Req() req: any) { this.guard(req); return this.members.contact(body?.token, body?.subject, body?.message); }

  @Post('reactivate')
  reactivate(@Body() body: { token?: string }, @Req() req: any) { this.guard(req); return this.members.confirmReactivation(body?.token); }

  @Post('request')
  request(@Body() body: { token?: string; message?: string }, @Req() req: any) { this.guard(req); return this.members.requestReactivation(body?.token, body?.message); }

  @Post('unsubscribe')
  unsubscribe(@Body() body: { userId?: string; key?: string }, @Req() req: any) { this.guard(req); return this.members.unsubscribe(body?.userId, body?.key); }
}

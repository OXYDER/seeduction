import { Body, Controller, Get, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { accountOf, assertMaster } from '../common/utils/account';
import { MemberMailService } from './member-mail.service';

@UseGuards(JwtAuthGuard)
@Controller('mail-preferences')
export class MailPreferencesController {
  constructor(private members: MemberMailService) {}

  @Get()
  get(@Request() req: any) { assertMaster(req.user); return this.members.preferences(accountOf(req.user)); }

  @Put()
  set(@Body() body: { tips?: boolean; report?: boolean; events?: boolean }, @Request() req: any) { assertMaster(req.user); return this.members.setPreferences(accountOf(req.user), body); }
}

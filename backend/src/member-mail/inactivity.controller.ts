import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { MemberMailService } from './member-mail.service';

/** Comptes désactivés pour inactivité et demandes de réactivation. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OWNER')
@Controller('admin/inactivity')
export class InactivityController {
  constructor(private members: MemberMailService) {}

  @Get()
  overview() { return this.members.overview(); }

  @Post(':userId/approve')
  approve(@Param('userId') userId: string) { return this.members.approve(userId); }

  @Post(':userId/refuse')
  refuse(@Param('userId') userId: string, @Body() body: { reason?: string }) { return this.members.refuse(userId, body?.reason); }

  @Post(':userId/reactivate')
  reactivate(@Param('userId') userId: string, @Body() body: { keepPoints?: boolean }) { return this.members.reactivateByStaff(userId, body?.keepPoints === true); }
}

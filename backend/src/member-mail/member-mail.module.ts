import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecapModule } from '../recap/recap.module';
import { SupportModule } from '../support/support.module';
import { InactivityController } from './inactivity.controller';
import { MailLinkController } from './mail-link.controller';
import { MailPreferencesController } from './mail-preferences.controller';
import { MemberMailService } from './member-mail.service';

@Module({
  imports: [NotificationsModule, RecapModule, SupportModule],
  controllers: [MailLinkController, MailPreferencesController, InactivityController],
  providers: [MemberMailService],
})
export class MemberMailModule {}

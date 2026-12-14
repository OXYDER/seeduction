import { Module } from '@nestjs/common';
import { VodModule } from '../vod/vod.module';
import { RadioNowService } from './radio-now.service';
import { RadioSyncService } from './radio-sync.service';
import { RadioAdminController, RadioController } from './radio.controller';
import { RadioService } from './radio.service';

@Module({
  imports: [VodModule],
  controllers: [RadioController, RadioAdminController],
  providers: [RadioService, RadioSyncService, RadioNowService],
})
export class RadioModule {}

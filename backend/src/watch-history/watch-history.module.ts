import { Module } from '@nestjs/common';
import { AdminWatchHistoryController, FamilyWatchHistoryController } from './watch-history.controller';
import { WatchHistoryService } from './watch-history.service';

@Module({
  controllers: [FamilyWatchHistoryController, AdminWatchHistoryController],
  providers: [WatchHistoryService],
})
export class WatchHistoryModule {}

import { Module } from '@nestjs/common';
import { AdminWatchHistoryController, FamilyWatchHistoryController, MyWatchHistoryController } from './watch-history.controller';
import { WatchHistoryService } from './watch-history.service';

@Module({
  controllers: [MyWatchHistoryController, FamilyWatchHistoryController, AdminWatchHistoryController],
  providers: [WatchHistoryService],
})
export class WatchHistoryModule {}

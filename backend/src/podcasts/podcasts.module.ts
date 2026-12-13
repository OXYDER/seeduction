import { Module } from '@nestjs/common';
import { VodModule } from '../vod/vod.module';
import { PodcastIndexService } from './podcast-index.service';
import { PodcastSyncService } from './podcast-sync.service';
import { PodcastsAdminController, PodcastsController } from './podcasts.controller';
import { PodcastsService } from './podcasts.service';

@Module({
  imports: [VodModule],
  controllers: [PodcastsController, PodcastsAdminController],
  providers: [PodcastsService, PodcastSyncService, PodcastIndexService],
})
export class PodcastsModule {}

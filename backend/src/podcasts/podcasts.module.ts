import { Module } from '@nestjs/common';
import { VodModule } from '../vod/vod.module';
import { ListeningService } from './listening.service';
import { PodcastIndexService } from './podcast-index.service';
import { PodcastSyncService } from './podcast-sync.service';
import { BaladoQuebecService } from './baladoquebec.service';
import { ListeningController, PodcastsAdminController, PodcastsController } from './podcasts.controller';
import { PodcastsService } from './podcasts.service';

@Module({
  imports: [VodModule],
  controllers: [PodcastsController, ListeningController, PodcastsAdminController],
  providers: [PodcastsService, ListeningService, PodcastSyncService, PodcastIndexService, BaladoQuebecService],
})
export class PodcastsModule {}

import { Module } from '@nestjs/common';
import { VodModule } from '../vod/vod.module';
import { MusicController } from './music.controller';
import { MusicService } from './music.service';

@Module({
  imports: [VodModule],
  controllers: [MusicController],
  providers: [MusicService],
})
export class MusicModule {}

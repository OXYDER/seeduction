import { WatchService } from './watch.service';
import { Module } from '@nestjs/common';
import { MetadataController } from './metadata.controller';
import { MetadataService } from './metadata.service';
import { TranslateService } from './translate.service';
import { CoversModule } from '../covers/covers.module';

@Module({
  imports: [CoversModule],
  controllers: [MetadataController],
  providers: [MetadataService, TranslateService, WatchService],
  exports: [MetadataService, WatchService, TranslateService],
})
export class MetadataModule {}

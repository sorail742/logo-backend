import { Module } from '@nestjs/common';
import { StudioCutoutService } from './studio-cutout.service';
import { StudioExportService } from './studio-export.service';
import { StudioImagesService } from './studio-images.service';
import { StudioPresenceService } from './studio-presence.service';
import { PublicDesignSiteController, StudioController } from './studio.controller';
import { StudioService } from './studio.service';
import { StudioTranslateService } from './studio-translate.service';
import { StudioWritingService } from './studio-writing.service';

@Module({
  controllers: [StudioController, PublicDesignSiteController],
  providers: [StudioService, StudioExportService, StudioImagesService, StudioCutoutService, StudioWritingService, StudioTranslateService, StudioPresenceService],
  exports: [StudioExportService, StudioImagesService, StudioCutoutService],
})
export class StudioModule {}

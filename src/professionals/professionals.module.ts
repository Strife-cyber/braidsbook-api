import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { GalleryController } from './gallery.controller.js';
import { GalleryService } from './gallery.service.js';
import { HairdresserController } from './hairdresser.controller.js';
import { HairdresserService } from './hairdresser.service.js';
import { OfferedServiceService } from './offered-service.service.js';
import { SalonController } from './salon.controller.js';
import { SalonService } from './salon.service.js';
import { SalonCatalogueService } from './salon-catalogue.service.js';
import { WeeklyHoursService } from './weekly-hours.service.js';

@Module({
  imports: [CatalogueModule],
  controllers: [HairdresserController, SalonController, GalleryController],
  providers: [
    GalleryService,
    HairdresserService,
    OfferedServiceService,
    SalonService,
    SalonCatalogueService,
    WeeklyHoursService,
  ],
  exports: [HairdresserService, SalonService],
})
export class ProfessionalsModule {}

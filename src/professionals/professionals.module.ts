import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { FavoriteController } from './favorite.controller.js';
import { FavoriteService } from './favorite.service.js';
import { GalleryController } from './gallery.controller.js';
import { GalleryService } from './gallery.service.js';
import { HairdresserController } from './hairdresser.controller.js';
import { HairdresserService } from './hairdresser.service.js';
import { OfferService } from './offer.service.js';
import { OfferedServiceService } from './offered-service.service.js';
import { SalonController } from './salon.controller.js';
import { SalonService } from './salon.service.js';
import { SalonCatalogueService } from './salon-catalogue.service.js';
import { WeeklyHoursService } from './weekly-hours.service.js';

@Module({
  imports: [CatalogueModule],
  controllers: [HairdresserController, SalonController, GalleryController, FavoriteController],
  providers: [
    GalleryService,
    FavoriteService,
    HairdresserService,
    OfferedServiceService,
    OfferService,
    SalonService,
    SalonCatalogueService,
    WeeklyHoursService,
  ],
  exports: [HairdresserService, OfferService, SalonService],
})
export class ProfessionalsModule {}

import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { FilesModule } from '../files/files.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { FavoriteController } from './favorite.controller.js';
import { FavoriteService } from './favorite.service.js';
import { GalleryController } from './gallery.controller.js';
import { GalleryService } from './gallery.service.js';
import { HairdresserController } from './hairdresser.controller.js';
import { HairdresserService } from './hairdresser.service.js';
import { MyServiceController } from './my-service.controller.js';
import { MyServiceService } from './my-service.service.js';
import { OfferService } from './offer.service.js';
import { OfferedServiceService } from './offered-service.service.js';
import { ProfileReminder } from './profile-reminder.service.js';
import { SalonController } from './salon.controller.js';
import { SalonService } from './salon.service.js';
import { SalonCatalogueService } from './salon-catalogue.service.js';
import { ServicePictureService } from './service-picture.service.js';
import { WeeklyHoursService } from './weekly-hours.service.js';
import { WorkplaceService } from './workplace.service.js';

@Module({
  imports: [CatalogueModule, FilesModule, NotificationsModule, SubscriptionsModule],
  controllers: [
    HairdresserController,
    SalonController,
    GalleryController,
    FavoriteController,
    MyServiceController,
  ],
  providers: [
    GalleryService,
    FavoriteService,
    HairdresserService,
    OfferedServiceService,
    OfferService,
    SalonService,
    SalonCatalogueService,
    WeeklyHoursService,
    WorkplaceService,
    MyServiceService,
    ServicePictureService,
    ProfileReminder,
  ],
  exports: [HairdresserService, OfferService, SalonService, WeeklyHoursService, WorkplaceService],
})
export class ProfessionalsModule {}

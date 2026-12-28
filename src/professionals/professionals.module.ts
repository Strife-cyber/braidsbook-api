import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { FilesModule } from '../files/files.module.js';
import { GeographyModule } from '../geography/geography.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { FavoriteController } from './favorite.controller.js';
import { FavoriteService } from './favorite.service.js';
import { GalleryController } from './gallery.controller.js';
import { GalleryService } from './gallery.service.js';
import { HairdresserController } from './hairdresser.controller.js';
import { HairdresserService } from './hairdresser.service.js';
import { MySalonController } from './my-salon.controller.js';
import { MySalonService } from './my-salon.service.js';
import { MyServiceController } from './my-service.controller.js';
import { MyServiceService } from './my-service.service.js';
import { OfferService } from './offer.service.js';
import { OfferedServiceService } from './offered-service.service.js';
import { OwnHairstyleService } from './own-hairstyle.service.js';
import { ProfileReminder } from './profile-reminder.service.js';
import { SalonController } from './salon.controller.js';
import { SalonService } from './salon.service.js';
import { SalonAccessService } from './salon-access.service.js';
import { SalonCatalogueService } from './salon-catalogue.service.js';
import { SalonClosureService } from './salon-closure.service.js';
import { SalonServiceController } from './salon-service.controller.js';
import { SalonServiceService } from './salon-service.service.js';
import { SalonServiceStaffService } from './salon-service-staff.service.js';
import { ServiceProposalController } from './service-proposal.controller.js';
import { ServiceProposalService } from './service-proposal.service.js';
import { ServiceProposalReader } from './service-proposal-reader.service.js';
import { WeeklyHoursService } from './weekly-hours.service.js';
import { WorkplaceService } from './workplace.service.js';

@Module({
  imports: [
    CatalogueModule,
    FilesModule,
    GeographyModule,
    NotificationsModule,
    SubscriptionsModule,
  ],
  controllers: [
    HairdresserController,
    MySalonController,
    SalonController,
    SalonServiceController,
    ServiceProposalController,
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
    SalonClosureService,
    WeeklyHoursService,
    WorkplaceService,
    MyServiceService,
    OwnHairstyleService,
    SalonServiceService,
    SalonServiceStaffService,
    ServiceProposalReader,
    ServiceProposalService,
    ProfileReminder,
    MySalonService,
    SalonAccessService,
  ],
  exports: [
    HairdresserService,
    OfferService,
    SalonAccessService,
    SalonClosureService,
    SalonService,
    ServiceProposalService,
    WeeklyHoursService,
    WorkplaceService,
  ],
})
export class ProfessionalsModule {}

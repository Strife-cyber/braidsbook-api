import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { MarketingModule } from '../marketing/marketing.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { ChangeReservationService } from './change-reservation.service.js';
import { CreateReservationService } from './create-reservation.service.js';
import { PenaltyService } from './penalty.service.js';
import { ReservationController } from './reservation.controller.js';
import { ReservationService } from './reservation.service.js';
import { ReservationChangesController } from './reservation-changes.controller.js';
import { ReservationLifecycle } from './reservation-lifecycle.service.js';
import { ReservationReader } from './reservation-reader.service.js';
import { ReservationWriter } from './reservation-writer.service.js';
import { CandidateService } from './search/candidate.service.js';
import { SearchController } from './search/search.controller.js';
import { SearchService } from './search/search.service.js';
import { SearchAnswerService } from './search/search-answer.service.js';
import { SearchChoiceService } from './search/search-choice.service.js';
import { PlatformStatsService } from './stats/platform-stats.service.js';
import { SalonClientController } from './stats/salon-client.controller.js';
import { SalonClientService } from './stats/salon-client.service.js';
import { SalonDashboardService } from './stats/salon-dashboard.service.js';
import { SalonStatsController } from './stats/salon-stats.controller.js';
import { SalonStatsService } from './stats/salon-stats.service.js';
import { StatsController } from './stats/stats.controller.js';
import { StatsService } from './stats/stats.service.js';

@Module({
  imports: [
    SubscriptionsModule,
    NotificationsModule,
    AvailabilityModule,
    CatalogueModule,
    MarketingModule,
    ProfessionalsModule,
  ],
  controllers: [
    StatsController,
    SalonStatsController,
    SalonClientController,
    SearchController,
    ReservationController,
    ReservationChangesController,
  ],
  providers: [
    StatsService,
    SalonStatsService,
    SalonDashboardService,
    SalonClientService,
    PlatformStatsService,
    ReservationWriter,
    CandidateService,
    SearchService,
    SearchAnswerService,
    SearchChoiceService,
    PenaltyService,
    ReservationLifecycle,
    ChangeReservationService,
    CreateReservationService,
    ReservationReader,
    ReservationService,
  ],
  exports: [ChangeReservationService, PlatformStatsService, ReservationService],
})
export class BookingModule {}

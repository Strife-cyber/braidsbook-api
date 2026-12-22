import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { MarketingModule } from '../marketing/marketing.module.js';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { ChangeReservationService } from './change-reservation.service.js';
import { CreateReservationService } from './create-reservation.service.js';
import { PenaltyService } from './penalty.service.js';
import { ReservationController } from './reservation.controller.js';
import { ReservationService } from './reservation.service.js';
import { ReservationChangesController } from './reservation-changes.controller.js';
import { ReservationLifecycle } from './reservation-lifecycle.service.js';
import { ReservationReader } from './reservation-reader.service.js';

@Module({
  imports: [AvailabilityModule, CatalogueModule, MarketingModule, ProfessionalsModule],
  controllers: [ReservationController, ReservationChangesController],
  providers: [
    PenaltyService,
    ReservationLifecycle,
    ChangeReservationService,
    CreateReservationService,
    ReservationReader,
    ReservationService,
  ],
})
export class BookingModule {}

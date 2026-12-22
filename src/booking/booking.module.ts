import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { MarketingModule } from '../marketing/marketing.module.js';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { CreateReservationService } from './create-reservation.service.js';
import { ReservationController } from './reservation.controller.js';
import { ReservationService } from './reservation.service.js';
import { ReservationReader } from './reservation-reader.service.js';

@Module({
  imports: [AvailabilityModule, CatalogueModule, MarketingModule, ProfessionalsModule],
  controllers: [ReservationController],
  providers: [CreateReservationService, ReservationReader, ReservationService],
})
export class BookingModule {}

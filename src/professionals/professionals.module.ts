import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { HairdresserController } from './hairdresser.controller.js';
import { HairdresserService } from './hairdresser.service.js';
import { OfferedServiceService } from './offered-service.service.js';
import { WeeklyHoursService } from './weekly-hours.service.js';

@Module({
  imports: [CatalogueModule],
  controllers: [HairdresserController],
  providers: [HairdresserService, OfferedServiceService, WeeklyHoursService],
  exports: [HairdresserService],
})
export class ProfessionalsModule {}

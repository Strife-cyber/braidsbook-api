import { Module } from '@nestjs/common';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { AvailabilityController } from './availability.controller.js';
import { AvailabilityService } from './availability.service.js';
import { ScheduleService } from './schedule.service.js';

@Module({
  imports: [ProfessionalsModule, SubscriptionsModule],
  controllers: [AvailabilityController],
  providers: [AvailabilityService, ScheduleService],
  exports: [ScheduleService],
})
export class AvailabilityModule {}

import { Module } from '@nestjs/common';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { AvailabilityController } from './availability.controller.js';
import { AvailabilityService } from './availability.service.js';
import { CalendarService } from './calendar.service.js';
import { MyAvailabilityController } from './my-availability.controller.js';
import { MyAvailabilityService } from './my-availability.service.js';
import { ScheduleService } from './schedule.service.js';

@Module({
  imports: [ProfessionalsModule, SubscriptionsModule],
  controllers: [AvailabilityController, MyAvailabilityController],
  providers: [AvailabilityService, CalendarService, MyAvailabilityService, ScheduleService],
  exports: [ScheduleService],
})
export class AvailabilityModule {}

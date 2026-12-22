import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { AvailabilityController } from './availability.controller.js';
import { AvailabilityService } from './availability.service.js';
import { CalendarService } from './calendar.service.js';
import { MemberScheduleController } from './member-schedule.controller.js';
import { MyAvailabilityController } from './my-availability.controller.js';
import { MyAvailabilityService } from './my-availability.service.js';
import { RosterController } from './roster.controller.js';
import { RosterService } from './roster.service.js';
import { SalonHoursController } from './salon-hours.controller.js';
import { SalonHoursService } from './salon-hours.service.js';
import { ScheduleService } from './schedule.service.js';

@Module({
  imports: [NotificationsModule, ProfessionalsModule, SubscriptionsModule],
  controllers: [
    AvailabilityController,
    MyAvailabilityController,
    SalonHoursController,
    MemberScheduleController,
    RosterController,
  ],
  providers: [
    AvailabilityService,
    CalendarService,
    MyAvailabilityService,
    ScheduleService,
    SalonHoursService,
    RosterService,
  ],
  exports: [ScheduleService],
})
export class AvailabilityModule {}

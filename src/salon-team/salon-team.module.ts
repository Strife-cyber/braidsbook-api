import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { BookingModule } from '../booking/booking.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { EmployeeService } from './employee.service.js';
import { InvitationController } from './invitation.controller.js';
import { InvitationService } from './invitation.service.js';
import { SalonTeamController } from './salon-team.controller.js';
import { TeamHistoryController } from './team-history.controller.js';
import { TeamHistoryService } from './team-history.service.js';
import { TeamMemberService } from './team-member.service.js';
import { TeamReader } from './team-reader.service.js';

// Apart from `professionals`, because a departure also cancels bookings.
@Module({
  imports: [
    AvailabilityModule,
    BookingModule,
    IdentityModule,
    NotificationsModule,
    ProfessionalsModule,
    SubscriptionsModule,
  ],
  controllers: [SalonTeamController, InvitationController, TeamHistoryController],
  providers: [
    TeamReader,
    TeamMemberService,
    EmployeeService,
    InvitationService,
    TeamHistoryService,
  ],
})
export class SalonTeamModule {}

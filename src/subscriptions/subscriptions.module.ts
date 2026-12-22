import { Module } from '@nestjs/common';
import { BookingQuotaService } from './booking-quota.service.js';
import { PlanService } from './plan.service.js';

@Module({
  providers: [BookingQuotaService, PlanService],
  exports: [BookingQuotaService, PlanService],
})
export class SubscriptionsModule {}

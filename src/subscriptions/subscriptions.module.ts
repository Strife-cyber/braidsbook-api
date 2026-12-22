import { Module } from '@nestjs/common';
import { BookingQuotaService } from './booking-quota.service.js';

@Module({ providers: [BookingQuotaService], exports: [BookingQuotaService] })
export class SubscriptionsModule {}

import { Module } from '@nestjs/common';
import { DiscountService } from './discount.service.js';

@Module({ providers: [DiscountService], exports: [DiscountService] })
export class MarketingModule {}

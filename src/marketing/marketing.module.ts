import { Module } from '@nestjs/common';
import { DiscountService } from './discount.service.js';
import { LoyaltyController } from './loyalty.controller.js';
import { LoyaltyService } from './loyalty.service.js';
import { LoyaltyPoints } from './loyalty-points.service.js';

@Module({
  controllers: [LoyaltyController],
  providers: [DiscountService, LoyaltyPoints, LoyaltyService],
  exports: [DiscountService, LoyaltyPoints],
})
export class MarketingModule {}

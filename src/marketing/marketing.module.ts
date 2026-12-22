import { Module } from '@nestjs/common';
import { DiscountService } from './discount.service.js';
import { LoyaltyController } from './loyalty.controller.js';
import { LoyaltyService } from './loyalty.service.js';
import { LoyaltyPoints } from './loyalty-points.service.js';
import { PromoCodeController } from './promo-code.controller.js';
import { ReferralController } from './referral.controller.js';
import { ReferralService } from './referral.service.js';

@Module({
  controllers: [LoyaltyController, PromoCodeController, ReferralController],
  providers: [DiscountService, LoyaltyPoints, LoyaltyService, ReferralService],
  exports: [DiscountService, LoyaltyPoints, ReferralService],
})
export class MarketingModule {}

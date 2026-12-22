import { Module } from '@nestjs/common';
import { MarketingModule } from '../marketing/marketing.module.js';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { ReviewController } from './review.controller.js';
import { ReviewService } from './review.service.js';

@Module({
  imports: [ProfessionalsModule, MarketingModule],
  controllers: [ReviewController],
  providers: [ReviewService],
})
export class ReviewsModule {}

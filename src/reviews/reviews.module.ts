import { Module } from '@nestjs/common';
import { MarketingModule } from '../marketing/marketing.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { ReviewController } from './review.controller.js';
import { ReviewService } from './review.service.js';
import { ReviewReplyService } from './review-reply.service.js';

@Module({
  imports: [ProfessionalsModule, MarketingModule, NotificationsModule],
  controllers: [ReviewController],
  providers: [ReviewService, ReviewReplyService],
})
export class ReviewsModule {}

import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { reservations, reviewReplies, reviews, salons } from '../db/schema/index.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import type { ReviewDto } from './review.contracts.js';
import { ReviewService } from './review.service.js';

@Injectable()
export class ReviewReplyService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly notices: AccountNotices,
    private readonly reviews: ReviewService,
  ) {}

  // One answer per review. Changing it keeps its date, and the client hears only of the first.
  async write(
    ownerId: string,
    { salonId, reviewId }: { salonId: string; reviewId: string },
    body: string,
  ): Promise<ReviewDto> {
    await this.access.requireOwner(ownerId, salonId);
    await this.db.transaction(async (tx) => {
      const [review] = await tx
        .select({ clientId: reservations.clientId, salonName: salons.name })
        .from(reviews)
        .innerJoin(reservations, eq(reservations.id, reviews.reservationId))
        .innerJoin(salons, eq(salons.id, reservations.salonId))
        .where(and(eq(reviews.reservationId, reviewId), eq(reservations.salonId, salonId)))
        .for('update', { of: reviews });
      if (!review) throw new AppError('common.not_found');
      const changed = await tx
        .update(reviewReplies)
        .set({ body, repliedBy: ownerId })
        .where(eq(reviewReplies.reviewId, reviewId))
        .returning({ id: reviewReplies.reviewId });
      if (changed.length > 0) return;
      await tx
        .insert(reviewReplies)
        .values({ reviewId, repliedBy: ownerId, body, repliedAt: this.clock.now() });
      await this.notices.plan(tx, review.clientId, {
        kind: 'salon_review_replied',
        name: review.salonName,
      });
    });
    return this.reviews.one(reviewId);
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import {
  files,
  hairstyles,
  reservations,
  reviewReplies,
  reviews,
  userProfiles,
} from '../db/schema/index.js';
import { LoyaltyPoints } from '../marketing/loyalty-points.service.js';
import { HairdresserService } from '../professionals/hairdresser.service.js';
import { SalonService } from '../professionals/salon.service.js';
import type {
  ListReviewsDto,
  ReviewDto,
  ReviewPageDto,
  ReviewSummaryDto,
  WriteReviewDto,
} from './review.contracts.js';
import { summarize } from './review-summary.js';

const client = alias(userProfiles, 'client');
const hairdresser = alias(userProfiles, 'hairdresser');

type Row = Awaited<ReturnType<ReviewService['rows']>>[number];

@Injectable()
export class ReviewService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly hairdressers: HairdresserService,
    private readonly salons: SalonService,
    private readonly points: LoyaltyPoints,
  ) {}

  // Only the client of a completed booking. Changing a review keeps its date and the reply to it.
  async write(clientId: string, reservationId: string, input: WriteReviewDto): Promise<ReviewDto> {
    await this.db.transaction(async (tx) => {
      const [reservation] = await tx
        .select({ status: reservations.status })
        .from(reservations)
        .where(and(eq(reservations.id, reservationId), eq(reservations.clientId, clientId)))
        .for('update');
      if (!reservation) throw new AppError('common.not_found');
      if (reservation.status !== 'completed') throw new AppError('reservation.status_conflict');
      const changed = await tx
        .update(reviews)
        .set(input)
        .where(eq(reviews.reservationId, reservationId))
        .returning({ id: reviews.reservationId });
      if (changed.length > 0) return;
      await tx.insert(reviews).values({ ...input, reservationId, createdAt: this.clock.now() });
      await this.points.earn(tx, clientId, 'review', reservationId);
    });
    const [review] = await this.rows().where(eq(reviews.reservationId, reservationId));
    if (!review) throw new AppError('common.not_found');
    return this.present(review);
  }

  async ofHairdresser(hairdresserId: string, query: ListReviewsDto): Promise<ReviewPageDto> {
    await this.hairdressers.requireVisible(hairdresserId);
    return this.page(eq(reservations.hairdresserId, hairdresserId), query);
  }

  async ofSalon(salonId: string, query: ListReviewsDto): Promise<ReviewPageDto> {
    await this.salons.requireVisible(salonId);
    return this.page(eq(reservations.salonId, salonId), query);
  }

  async salonSummary(salonId: string): Promise<ReviewSummaryDto> {
    await this.salons.requireVisible(salonId);
    const counts = await this.db
      .select({ rating: reviews.rating, count: count() })
      .from(reviews)
      .innerJoin(reservations, eq(reservations.id, reviews.reservationId))
      .where(eq(reservations.salonId, salonId))
      .groupBy(reviews.rating);
    return summarize(counts);
  }

  private async page(about: SQL, query: ListReviewsDto): Promise<ReviewPageDto> {
    const where = and(about, query.rating ? eq(reviews.rating, query.rating) : undefined);
    const [rows, [counted]] = await Promise.all([
      this.rows()
        .where(where)
        .orderBy(desc(reviews.createdAt), desc(reviews.reservationId))
        .offset(query.offset)
        .limit(query.limit),
      this.db
        .select({ total: count() })
        .from(reviews)
        .innerJoin(reservations, eq(reservations.id, reviews.reservationId))
        .where(where),
    ]);
    const items = rows.map((row) => this.present(row));
    return makePage(items, counted?.total ?? 0, query);
  }

  private present({ avatarKey, createdAt, reply, ...row }: Row): ReviewDto {
    return {
      ...row,
      createdAt: createdAt.toISOString(),
      client: { ...row.client, avatarUrl: avatarKey ? this.fileUrls.publicUrl(avatarKey) : null },
      reply: reply && { body: reply.body, repliedAt: reply.repliedAt.toISOString() },
    };
  }

  // Newest first. A deleted client keeps their review, with an empty name.
  private rows() {
    return this.db
      .select({
        id: reviews.reservationId,
        rating: reviews.rating,
        comment: reviews.comment,
        createdAt: reviews.createdAt,
        client: { firstName: client.firstName, lastName: client.lastName },
        avatarKey: files.storageKey,
        hairdresser: {
          id: hairdresser.userId,
          firstName: hairdresser.firstName,
          lastName: hairdresser.lastName,
        },
        hairstyleName: hairstyles.name,
        reply: { body: reviewReplies.body, repliedAt: reviewReplies.repliedAt },
      })
      .from(reviews)
      .innerJoin(reservations, eq(reservations.id, reviews.reservationId))
      .innerJoin(client, eq(client.userId, reservations.clientId))
      .innerJoin(hairdresser, eq(hairdresser.userId, reservations.hairdresserId))
      .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
      .leftJoin(files, eq(files.id, client.avatarFileId))
      .leftJoin(reviewReplies, eq(reviewReplies.reviewId, reviews.reservationId));
  }
}

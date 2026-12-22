import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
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
import { HairdresserService } from '../professionals/hairdresser.service.js';
import { SalonService } from '../professionals/salon.service.js';
import type { ListReviewsDto, ReviewPageDto, ReviewSummaryDto } from './review.contracts.js';
import { summarize } from './review-summary.js';

const client = alias(userProfiles, 'client');
const hairdresser = alias(userProfiles, 'hairdresser');

@Injectable()
export class ReviewService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
    private readonly hairdressers: HairdresserService,
    private readonly salons: SalonService,
  ) {}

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
    const items = rows.map(({ avatarKey, createdAt, reply, ...row }) => ({
      ...row,
      createdAt: createdAt.toISOString(),
      client: { ...row.client, avatarUrl: avatarKey ? this.fileUrls.publicUrl(avatarKey) : null },
      reply: reply && { body: reply.body, repliedAt: reply.repliedAt.toISOString() },
    }));
    return makePage(items, counted?.total ?? 0, query);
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

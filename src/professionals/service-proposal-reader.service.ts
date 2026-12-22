import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, type SQL } from 'drizzle-orm';
import { HairstyleService } from '../catalogue/hairstyle.service.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import {
  files,
  hairstyles,
  salonMembers,
  salonServiceHairdressers,
  salonServices,
  serviceProposals,
  userProfiles,
} from '../db/schema/index.js';
import { SalonAccessService } from './salon-access.service.js';
import { SalonServiceService } from './salon-service.service.js';
import type { ServiceProposalDto, ServiceProposalPageDto } from './service-proposal.contracts.js';

@Injectable()
export class ServiceProposalReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: SalonAccessService,
    private readonly services: SalonServiceService,
    private readonly catalogue: HairstyleService,
    private readonly fileUrls: FileUrls,
  ) {}

  // Oldest first, as they wait. The owner sees them all, a member their own.
  async list(
    userId: string,
    salonId: string,
    page: PaginationQuery,
  ): Promise<ServiceProposalPageDto> {
    const { isOwner } = await this.access.requireActive(userId, salonId);
    const where = and(
      eq(salonMembers.salonId, salonId),
      isOwner ? undefined : eq(serviceProposals.hairdresserId, userId),
    );
    const [items, [counted]] = await Promise.all([
      this.rows(salonId, where, page),
      this.db
        .select({ total: count() })
        .from(serviceProposals)
        .innerJoin(salonMembers, eq(salonMembers.hairdresserId, serviceProposals.hairdresserId))
        .where(where),
    ]);
    return makePage(items, counted?.total ?? 0, page);
  }

  async one(salonId: string, proposalId: string): Promise<ServiceProposalDto> {
    const where = and(eq(salonMembers.salonId, salonId), eq(serviceProposals.id, proposalId));
    const [proposal] = await this.rows(salonId, where, { offset: 0, limit: 1 });
    if (!proposal) throw new AppError('common.not_found');
    return proposal;
  }

  private async rows(
    salonId: string,
    where: SQL | undefined,
    page: PaginationQuery,
  ): Promise<ServiceProposalDto[]> {
    const currency = await this.services.currencyOf(salonId);
    const rows = await this.db
      .select({
        id: serviceProposals.id,
        price: serviceProposals.price,
        durationMinutes: serviceProposals.durationMinutes,
        note: serviceProposals.note,
        createdAt: serviceProposals.createdAt,
        hairdresser: {
          id: userProfiles.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
        },
        avatarKey: files.storageKey,
        hairstyle: hairstyles,
        service: salonServices,
        own: salonServiceHairdressers,
      })
      .from(serviceProposals)
      .innerJoin(salonMembers, eq(salonMembers.hairdresserId, serviceProposals.hairdresserId))
      .innerJoin(userProfiles, eq(userProfiles.userId, serviceProposals.hairdresserId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .innerJoin(hairstyles, eq(hairstyles.id, serviceProposals.hairstyleId))
      .leftJoin(
        salonServices,
        and(
          eq(salonServices.salonId, salonMembers.salonId),
          eq(salonServices.hairstyleId, serviceProposals.hairstyleId),
        ),
      )
      .leftJoin(
        salonServiceHairdressers,
        and(
          eq(salonServiceHairdressers.serviceId, salonServices.id),
          eq(salonServiceHairdressers.hairdresserId, serviceProposals.hairdresserId),
        ),
      )
      .where(where)
      .orderBy(asc(serviceProposals.createdAt), asc(serviceProposals.id))
      .offset(page.offset)
      .limit(page.limit);
    const images = await this.catalogue.picturesOf(rows.map((row) => row.hairstyle.id));
    const money = (amount: number) => ({ amount, currency });
    return rows.map(({ hairdresser, avatarKey, hairstyle, service, own, ...row }) => {
      const { createdBy: _, ...style } = hairstyle;
      const terms = own ?? service;
      return {
        ...row,
        price: money(row.price),
        createdAt: row.createdAt.toISOString(),
        hairdresser: { ...hairdresser, avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey) },
        hairstyle: { ...style, images: images.get(style.id) ?? [] },
        current:
          service && terms
            ? {
                serviceId: service.id,
                price: money(terms.price),
                durationMinutes: terms.durationMinutes,
              }
            : null,
      };
    });
  }
}

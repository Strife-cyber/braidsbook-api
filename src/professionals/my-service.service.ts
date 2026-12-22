import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, notExists, type SQL, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { HairstyleService } from '../catalogue/hairstyle.service.js';
import { AppError } from '../common/errors/app-error.js';
import type { Currency } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { isDbError, UNIQUE_VIOLATION } from '../db/errors.js';
import {
  hairdresserServices,
  hairdressers,
  hairstyleImages,
  hairstyles,
  reservations,
  salonServices,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import { PlanService } from '../subscriptions/plan.service.js';
import type { AddServiceDto, ChangeServiceDto, MyServiceDto } from './my-service.contracts.js';
import { WorkplaceService } from './workplace.service.js';

// Every method works on the caller's own services.
@Injectable()
export class MyServiceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly catalogue: HairstyleService,
    private readonly workplaces: WorkplaceService,
    private readonly plans: PlanService,
    private readonly files: FileService,
  ) {}

  // By name. The plan limits how many there can be, so there are no pages.
  async list(hairdresserId: string): Promise<MyServiceDto[]> {
    const { currency } = await this.workplaces.of(hairdresserId);
    return this.present(eq(hairdresserServices.hairdresserId, hairdresserId), currency);
  }

  // The services of salon staff are given by their salon.
  async add(hairdresserId: string, input: AddServiceDto): Promise<MyServiceDto> {
    const { salonId, currency } = await this.workplaces.of(hairdresserId);
    if (salonId) throw new AppError('service.managed_by_salon');
    this.requireCurrency(input, currency);
    const id = uuidv7();
    await this.db
      .transaction(async (tx) => {
        await this.requireRoom(tx, hairdresserId);
        const hairstyleId = await this.hairstyleFor(tx, hairdresserId, input);
        await tx.insert(hairdresserServices).values({
          id,
          hairdresserId,
          hairstyleId,
          price: input.price.amount,
          durationMinutes: input.durationMinutes,
        });
      })
      .catch((error: unknown) => {
        if (isDbError(error, UNIQUE_VIOLATION)) throw new AppError('service.already_offered');
        throw error;
      });
    return this.one(id, currency);
  }

  // Bookings already made keep the price and the duration they were made with.
  async change(
    hairdresserId: string,
    serviceId: string,
    input: ChangeServiceDto,
  ): Promise<MyServiceDto> {
    const { currency } = await this.workplaces.of(hairdresserId);
    this.requireCurrency(input, currency);
    await this.db.transaction(async (tx) => {
      const [service] = await tx
        .update(hairdresserServices)
        .set({ price: input.price.amount, durationMinutes: input.durationMinutes })
        .where(this.isOwn(hairdresserId, serviceId))
        .returning({ hairstyleId: hairdresserServices.hairstyleId });
      if (!service) throw new AppError('common.not_found');
      if (!input.hairstyle) return;
      const changed = await tx
        .update(hairstyles)
        .set(input.hairstyle)
        .where(this.isOwnHairstyle(hairdresserId, service.hairstyleId))
        .returning({ id: hairstyles.id });
      if (changed.length === 0) throw new AppError('service.official_hairstyle');
    });
    return this.one(serviceId, currency);
  }

  // Their own hairstyle goes too, unless a booking or a salon still points at it.
  async remove(hairdresserId: string, serviceId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [service] = await tx
        .delete(hairdresserServices)
        .where(this.isOwn(hairdresserId, serviceId))
        .returning({ hairstyleId: hairdresserServices.hairstyleId });
      if (!service) throw new AppError('common.not_found');
      const one = { one: sql`1` };
      const pictures = await tx
        .select({ fileId: hairstyleImages.fileId })
        .from(hairstyleImages)
        .where(eq(hairstyleImages.hairstyleId, service.hairstyleId));
      const deleted = await tx
        .delete(hairstyles)
        .where(
          and(
            this.isOwnHairstyle(hairdresserId, service.hairstyleId),
            notExists(
              tx.select(one).from(reservations).where(eq(reservations.hairstyleId, hairstyles.id)),
            ),
            notExists(
              tx
                .select(one)
                .from(salonServices)
                .where(eq(salonServices.hairstyleId, hairstyles.id)),
            ),
          ),
        )
        .returning({ id: hairstyles.id });
      if (deleted.length > 0) {
        await this.files.release(
          tx,
          pictures.map((picture) => picture.fileId),
        );
      }
    });
  }

  // The lock makes two additions at once count one after the other.
  private async requireRoom(tx: Tx, hairdresserId: string): Promise<void> {
    await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .where(eq(hairdressers.userId, hairdresserId))
      .for('no key update');
    const limits = await this.plans.limits(tx, [hairdresserId], 'services');
    const limit = limits.get(hairdresserId);
    if (limit === undefined) return;
    const [owned] = await tx
      .select({ total: count() })
      .from(hairdresserServices)
      .where(eq(hairdresserServices.hairdresserId, hairdresserId));
    if ((owned?.total ?? 0) >= limit) throw new AppError('plan.limit_reached');
  }

  private async hairstyleFor(tx: Tx, hairdresserId: string, input: AddServiceDto): Promise<string> {
    if (input.hairstyleId) {
      const [known] = await tx
        .select({ id: hairstyles.id })
        .from(hairstyles)
        .where(and(eq(hairstyles.id, input.hairstyleId), eq(hairstyles.isOfficial, true)));
      if (!known) throw new AppError('registration.unknown_hairstyle');
      return known.id;
    }
    if (!input.hairstyle) throw new AppError('registration.unknown_hairstyle');
    const [sameName] = await tx
      .select({ id: hairstyles.id })
      .from(hairdresserServices)
      .innerJoin(hairstyles, eq(hairstyles.id, hairdresserServices.hairstyleId))
      .where(
        and(
          eq(hairdresserServices.hairdresserId, hairdresserId),
          sql`lower(${hairstyles.name}) = lower(${input.hairstyle.name})`,
        ),
      );
    if (sameName) throw new AppError('service.already_offered');
    const id = uuidv7();
    await tx.insert(hairstyles).values({ ...input.hairstyle, id, createdBy: hairdresserId });
    return id;
  }

  private requireCurrency(input: { price: { currency: Currency } }, currency: Currency): void {
    if (input.price.currency !== currency) throw new AppError('registration.currency_mismatch');
  }

  private isOwn(hairdresserId: string, serviceId: string) {
    return and(
      eq(hairdresserServices.id, serviceId),
      eq(hairdresserServices.hairdresserId, hairdresserId),
    );
  }

  private isOwnHairstyle(hairdresserId: string, hairstyleId: string) {
    return and(
      eq(hairstyles.id, hairstyleId),
      eq(hairstyles.createdBy, hairdresserId),
      eq(hairstyles.isOfficial, false),
    );
  }

  async one(serviceId: string, currency: Currency): Promise<MyServiceDto> {
    const [service] = await this.present(eq(hairdresserServices.id, serviceId), currency);
    if (!service) throw new AppError('common.not_found');
    return service;
  }

  private async present(where: SQL, currency: Currency): Promise<MyServiceDto[]> {
    const rows = await this.db
      .select({
        id: hairdresserServices.id,
        hairstyleId: hairstyles.id,
        name: hairstyles.name,
        description: hairstyles.description,
        type: hairstyles.type,
        isOfficial: hairstyles.isOfficial,
        price: hairdresserServices.price,
        durationMinutes: hairdresserServices.durationMinutes,
      })
      .from(hairdresserServices)
      .innerJoin(hairstyles, eq(hairstyles.id, hairdresserServices.hairstyleId))
      .where(where)
      .orderBy(asc(hairstyles.name), asc(hairdresserServices.id));
    const images = await this.catalogue.picturesOf(rows.map((row) => row.hairstyleId));
    return rows.map((row) => ({
      ...row,
      price: { amount: row.price, currency },
      images: images.get(row.hairstyleId) ?? [],
    }));
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { HairstyleService } from '../catalogue/hairstyle.service.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { type Currency, type Money, moneySchema } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { isDbError, UNIQUE_VIOLATION } from '../db/errors.js';
import {
  countries,
  files,
  hairstyles,
  places,
  salonMembers,
  salonServiceHairdressers,
  salonServices,
  salons,
  userProfiles,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { PlanService } from '../subscriptions/plan.service.js';
import type { AddServiceDto, ChangeServiceDto } from './my-service.contracts.js';
import { OwnHairstyleService } from './own-hairstyle.service.js';
import { SalonAccessService } from './salon-access.service.js';
import type { ManagedServiceDto } from './salon-service.contracts.js';

type Target = { salonId: string; serviceId: string };

// What a salon does. The team sees it, the owner changes it.
@Injectable()
export class SalonServiceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: SalonAccessService,
    private readonly catalogue: HairstyleService,
    private readonly hairstyles: OwnHairstyleService,
    private readonly plans: PlanService,
    private readonly fileUrls: FileUrls,
  ) {}

  // By name. The plan limits how many there can be, so there are no pages.
  async list(userId: string, salonId: string): Promise<ManagedServiceDto[]> {
    await this.access.requireActive(userId, salonId);
    return this.present(salonId);
  }

  // Nobody does a new service until the owner says who.
  async add(ownerId: string, salonId: string, input: AddServiceDto): Promise<ManagedServiceDto> {
    await this.access.requireOwner(ownerId, salonId);
    await this.requireCurrency(salonId, input.price);
    const terms = { price: input.price.amount, durationMinutes: input.durationMinutes };
    const serviceId = await this.db
      .transaction(async (tx) => {
        const offered = await this.offered(tx, salonId);
        const names = offered.map((row) => row.name);
        await this.requireRoom(tx, ownerId, offered.length);
        const hairstyleId = await this.hairstyles.forService(tx, ownerId, input, names);
        return this.insert(tx, { salonId, hairstyleId, ...terms });
      })
      .catch((error: unknown) => {
        if (isDbError(error, UNIQUE_VIOLATION)) throw new AppError('service.already_offered');
        throw error;
      });
    return this.one({ salonId, serviceId });
  }

  // For a proposal of the team: the service with this hairstyle, added when the salon has none.
  async ensure(
    tx: Tx,
    ownerId: string,
    salonId: string,
    { hairstyleId, hairstyleName }: { hairstyleId: string; hairstyleName: string },
    terms: { price: number; durationMinutes: number },
  ): Promise<string> {
    const offered = await this.offered(tx, salonId);
    const existing = offered.find((row) => row.hairstyleId === hairstyleId);
    if (existing) return existing.id;
    const name = hairstyleName.toLowerCase();
    if (offered.some((row) => row.name.toLowerCase() === name)) {
      throw new AppError('service.already_offered');
    }
    await this.requireRoom(tx, ownerId, offered.length);
    return this.insert(tx, { salonId, hairstyleId, ...terms });
  }

  // The lock makes two additions at once count one after the other.
  private async offered(tx: Tx, salonId: string) {
    await tx
      .select({ id: salons.id })
      .from(salons)
      .where(eq(salons.id, salonId))
      .for('no key update');
    return tx
      .select({ id: salonServices.id, hairstyleId: hairstyles.id, name: hairstyles.name })
      .from(salonServices)
      .innerJoin(hairstyles, eq(hairstyles.id, salonServices.hairstyleId))
      .where(eq(salonServices.salonId, salonId));
  }

  private async requireRoom(tx: Tx, ownerId: string, used: number): Promise<void> {
    const limit = (await this.plans.limits(tx, [ownerId], 'services')).get(ownerId);
    if (limit !== undefined && used >= limit) throw new AppError('plan.limit_reached');
  }

  private async insert(
    tx: Tx,
    service: Omit<typeof salonServices.$inferInsert, 'id'>,
  ): Promise<string> {
    const id = uuidv7();
    await tx.insert(salonServices).values({ ...service, id });
    return id;
  }

  // Hairdressers who had the salon's price or duration keep following it; the others keep theirs.
  // Bookings already made do not change.
  async change(
    ownerId: string,
    target: Target,
    input: ChangeServiceDto,
  ): Promise<ManagedServiceDto> {
    await this.access.requireOwner(ownerId, target.salonId);
    await this.requireCurrency(target.salonId, input.price);
    const { durationMinutes } = input;
    const price = input.price.amount;
    await this.db.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(salonServices)
        .where(this.isService(target))
        .for('update');
      if (!before) throw new AppError('common.not_found');
      await tx.update(salonServices).set({ price, durationMinutes }).where(this.isService(target));
      const isTheirs = eq(salonServiceHairdressers.serviceId, target.serviceId);
      await tx
        .update(salonServiceHairdressers)
        .set({ price })
        .where(and(isTheirs, eq(salonServiceHairdressers.price, before.price)));
      await tx
        .update(salonServiceHairdressers)
        .set({ durationMinutes })
        .where(and(isTheirs, eq(salonServiceHairdressers.durationMinutes, before.durationMinutes)));
      if (input.hairstyle) {
        await this.hairstyles.change(tx, ownerId, before.hairstyleId, input.hairstyle);
      }
    });
    return this.one(target);
  }

  async setPictures(
    ownerId: string,
    target: Target,
    fileIds: string[],
  ): Promise<ManagedServiceDto> {
    await this.access.requireOwner(ownerId, target.salonId);
    const { hairstyleId } = await this.one(target);
    await this.hairstyles.setPictures(ownerId, hairstyleId, fileIds);
    return this.one(target);
  }

  async remove(ownerId: string, target: Target): Promise<void> {
    await this.access.requireOwner(ownerId, target.salonId);
    await this.db.transaction(async (tx) => {
      const [service] = await tx
        .delete(salonServices)
        .where(this.isService(target))
        .returning({ hairstyleId: salonServices.hairstyleId });
      if (!service) throw new AppError('common.not_found');
      await this.hairstyles.removeIfUnused(tx, ownerId, service.hairstyleId);
    });
  }

  async one(target: Target): Promise<ManagedServiceDto> {
    const [service] = await this.present(target.salonId, target.serviceId);
    if (!service) throw new AppError('common.not_found');
    return service;
  }

  async requireCurrency(salonId: string, price: Money): Promise<void> {
    if (price.currency !== (await this.currencyOf(salonId))) {
      throw new AppError('registration.currency_mismatch');
    }
  }

  async currencyOf(salonId: string): Promise<Currency> {
    const [salon] = await this.db
      .select({ currency: countries.currencyCode })
      .from(salons)
      .innerJoin(places, eq(places.id, salons.placeId))
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .where(eq(salons.id, salonId));
    if (!salon) throw new AppError('common.not_found');
    return moneySchema.shape.currency.parse(salon.currency);
  }

  private isService({ salonId, serviceId }: Target) {
    return and(eq(salonServices.id, serviceId), eq(salonServices.salonId, salonId));
  }

  private async present(salonId: string, serviceId?: string): Promise<ManagedServiceDto[]> {
    const where = serviceId
      ? this.isService({ salonId, serviceId })
      : eq(salonServices.salonId, salonId);
    const [currency, rows, staff] = await Promise.all([
      this.currencyOf(salonId),
      this.db
        .select({
          id: salonServices.id,
          hairstyleId: hairstyles.id,
          name: hairstyles.name,
          description: hairstyles.description,
          type: hairstyles.type,
          isOfficial: hairstyles.isOfficial,
          price: salonServices.price,
          durationMinutes: salonServices.durationMinutes,
        })
        .from(salonServices)
        .innerJoin(hairstyles, eq(hairstyles.id, salonServices.hairstyleId))
        .where(where)
        .orderBy(asc(hairstyles.name), asc(salonServices.id)),
      this.db
        .select({
          serviceId: salonServiceHairdressers.serviceId,
          id: userProfiles.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
          avatarKey: files.storageKey,
          status: salonMembers.status,
          price: salonServiceHairdressers.price,
          durationMinutes: salonServiceHairdressers.durationMinutes,
        })
        .from(salonServiceHairdressers)
        .innerJoin(salonServices, eq(salonServices.id, salonServiceHairdressers.serviceId))
        .innerJoin(
          salonMembers,
          eq(salonMembers.hairdresserId, salonServiceHairdressers.hairdresserId),
        )
        .innerJoin(userProfiles, eq(userProfiles.userId, salonMembers.hairdresserId))
        .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
        .where(where)
        .orderBy(asc(userProfiles.firstName), asc(userProfiles.userId)),
    ]);
    const images = await this.catalogue.picturesOf(rows.map((row) => row.hairstyleId));
    return rows.map((row) => ({
      ...row,
      price: { amount: row.price, currency },
      images: images.get(row.hairstyleId) ?? [],
      hairdressers: staff
        .filter((person) => person.serviceId === row.id)
        .map(({ serviceId: _, avatarKey, price, ...person }) => ({
          ...person,
          avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
          price: { amount: price, currency },
        })),
    }));
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { DB, type Db } from '../db/db.module.js';
import { countries, files, places, salonMembers, salons } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import type { PlaceInput } from '../geography/place.contracts.js';
import { placeColumns } from '../geography/place.queries.js';
import { PlaceService } from '../geography/place.service.js';
import type { MySalonDto, UpdateSalonDto } from './my-salon.contracts.js';
import { SalonAccessService } from './salon-access.service.js';
import { WeeklyHoursService } from './weekly-hours.service.js';

const logo = alias(files, 'logo');
const cover = alias(files, 'cover');

// A salon as its owner and its team see it, also while it is suspended or closed to clients.
@Injectable()
export class MySalonService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: SalonAccessService,
    private readonly fileUrls: FileUrls,
    private readonly files: FileService,
    private readonly places: PlaceService,
    private readonly hours: WeeklyHoursService,
  ) {}

  // The salon the caller owns, or the one they work in.
  async mine(userId: string): Promise<MySalonDto> {
    const workplace = this.db
      .select({ id: salonMembers.salonId })
      .from(salonMembers)
      .where(eq(salonMembers.hairdresserId, userId));
    const [salon] = await this.db
      .select({ id: salons.id })
      .from(salons)
      .where(or(eq(salons.ownerId, userId), inArray(salons.id, workplace)))
      .orderBy(asc(salons.createdAt), asc(salons.id))
      .limit(1);
    if (!salon) throw new AppError('common.not_found');
    return this.one(userId, salon.id);
  }

  async update(user: CurrentUserData, salonId: string, input: UpdateSalonDto): Promise<MySalonDto> {
    await this.access.requireOwner(user.userId, salonId);
    const { place, ...fields } = input;
    const pictures = [input.logoFileId, input.coverFileId].filter((id) => typeof id === 'string');
    await this.db.transaction(async (tx) => {
      const [before] = await tx
        .select({
          placeId: salons.placeId,
          logoFileId: salons.logoFileId,
          coverFileId: salons.coverFileId,
        })
        .from(salons)
        .where(eq(salons.id, salonId))
        .for('no key update');
      if (!before) throw new AppError('common.not_found');
      const current = [before.logoFileId, before.coverFileId];
      // Sending back the current picture is fine, whoever uploaded it.
      const added = pictures.filter((id) => !current.includes(id));
      await this.files.requireUploaded(user.userId, added, ['image']);
      const placeId = place && (await this.move(tx, before.placeId, place));
      await tx
        .update(salons)
        .set({ ...fields, ...(placeId && { placeId }) })
        .where(eq(salons.id, salonId));
      const replaced = [
        input.logoFileId !== undefined && before.logoFileId,
        input.coverFileId !== undefined && before.coverFileId,
      ].filter((id) => typeof id === 'string');
      await this.files.release(tx, replaced);
    });
    return this.one(user.userId, salonId);
  }

  // Prices are stored without a currency: it is the one of the country. Bookings already made keep
  // the place they were made for.
  private async move(tx: Tx, currentPlaceId: string, place: PlaceInput): Promise<string> {
    const [current] = await tx
      .select({ currency: countries.currencyCode })
      .from(places)
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .where(eq(places.id, currentPlaceId));
    const next = await this.places.requireCountry(tx, place.countryCode);
    if (next.currencyCode !== current?.currency) throw new AppError('salon.currency_change');
    return this.places.findOrCreate(tx, place);
  }

  private async one(userId: string, salonId: string): Promise<MySalonDto> {
    const [row] = await this.db
      .select({
        id: salons.id,
        name: salons.name,
        description: salons.description,
        phone: salons.phone,
        email: salons.email,
        status: salons.status,
        calendarId: salons.calendarId,
        logoKey: logo.storageKey,
        coverKey: cover.storageKey,
        place: placeColumns,
      })
      .from(salons)
      .innerJoin(places, eq(places.id, salons.placeId))
      .leftJoin(logo, eq(logo.id, salons.logoFileId))
      .leftJoin(cover, eq(cover.id, salons.coverFileId))
      .where(eq(salons.id, salonId));
    if (!row) throw new AppError('common.not_found');
    const { calendarId, logoKey, coverKey, ...salon } = row;
    return {
      ...salon,
      logoUrl: logoKey && this.fileUrls.publicUrl(logoKey),
      coverUrl: coverKey && this.fileUrls.publicUrl(coverKey),
      openingHours: await this.hours.of(calendarId),
      access: await this.access.of(userId, salonId),
    };
  }
}

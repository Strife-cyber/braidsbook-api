import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { moneySchema } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { countries, files, hairdressers, places, userProfiles, users } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import { placeColumns } from '../geography/place.queries.js';
import { PlaceService } from '../geography/place.service.js';
import { findAuthUser, toUserSummary } from './auth-user.js';
import type { HairdresserChanges, ProfileDto, UpdateProfileDto } from './profile.contracts.js';

// Every method works on the caller's own account, so there is no other owner to check.
@Injectable()
export class ProfileService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
    private readonly files: FileService,
    private readonly places: PlaceService,
  ) {}

  async of(userId: string): Promise<ProfileDto> {
    const found = await findAuthUser(this.db, eq(users.id, userId));
    if (!found) throw new AppError('common.not_found');
    const [[avatar], [row]] = await Promise.all([
      this.db
        .select({ key: files.storageKey })
        .from(userProfiles)
        .innerJoin(files, eq(files.id, userProfiles.avatarFileId))
        .where(eq(userProfiles.userId, userId)),
      this.db
        .select({
          serviceMode: hairdressers.serviceMode,
          travelFee: hairdressers.travelFee,
          currency: countries.currencyCode,
          bio: hairdressers.bio,
          place: placeColumns,
        })
        .from(hairdressers)
        .innerJoin(places, eq(places.id, hairdressers.placeId))
        .innerJoin(countries, eq(countries.code, places.countryCode))
        .where(eq(hairdressers.userId, userId)),
    ]);
    return {
      ...toUserSummary(found),
      avatarUrl: avatar ? this.fileUrls.publicUrl(avatar.key) : null,
      hairdresser: row
        ? {
            ...row,
            travelFee: moneySchema.parse({ amount: row.travelFee, currency: row.currency }),
          }
        : null,
    };
  }

  async update({ userId, role }: CurrentUserData, input: UpdateProfileDto): Promise<ProfileDto> {
    const { hairdresser, ...person } = input;
    if (person.lastName === '' && role !== 'client') {
      throw new AppError('common.validation_failed', { field: 'lastName' });
    }
    await this.db.transaction(async (tx) => {
      const [before] = await tx
        .select({ avatarFileId: userProfiles.avatarFileId })
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId))
        .for('no key update');
      if (!before) throw new AppError('common.not_found');
      const { avatarFileId } = person;
      const isNewPicture = avatarFileId !== undefined && avatarFileId !== before.avatarFileId;
      if (isNewPicture && avatarFileId) {
        await this.files.requireUploaded(userId, [avatarFileId], ['image']);
      }
      if (Object.keys(person).length > 0) {
        await tx.update(userProfiles).set(person).where(eq(userProfiles.userId, userId));
      }
      if (isNewPicture && before.avatarFileId) await this.files.release(tx, [before.avatarFileId]);
      if (hairdresser) await this.updateHairdresser(tx, userId, hairdresser);
    });
    return this.of(userId);
  }

  // Bookings already made keep the place and the travel fee they were made with.
  private async updateHairdresser(
    tx: Tx,
    userId: string,
    { place, travelFee, ...fields }: HairdresserChanges,
  ): Promise<void> {
    const [before] = await tx
      .select({ placeId: hairdressers.placeId, currency: countries.currencyCode })
      .from(hairdressers)
      .innerJoin(places, eq(places.id, hairdressers.placeId))
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .where(eq(hairdressers.userId, userId))
      .for('no key update', { of: hairdressers });
    if (!before) throw new AppError('auth.forbidden');
    if (travelFee && travelFee.currency !== before.currency) {
      throw new AppError('registration.currency_mismatch');
    }
    const placeId =
      place && (await this.places.move(tx, before.placeId, place, 'profile.currency_change'));
    await tx
      .update(hairdressers)
      .set({
        ...fields,
        ...(travelFee && { travelFee: travelFee.amount }),
        ...(placeId && { placeId }),
      })
      .where(eq(hairdressers.userId, userId));
  }
}

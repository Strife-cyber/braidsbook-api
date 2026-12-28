import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, count, eq, inArray, ne, notExists, or, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { PasswordService } from '../auth/password.service.js';
import { TimeOffService } from '../availability/time-off.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import {
  administrators,
  auditLog,
  clientHomes,
  couponRedemptions,
  coupons,
  devices,
  emailInvitations,
  hairdresserFavorites,
  hairdresserPhotos,
  hairdressers,
  loginSessions,
  notifications,
  orders,
  productFavorites,
  products,
  profileReminders,
  referralCodes,
  rescheduleProposals,
  reservations,
  salonInvitations,
  salonMembers,
  salons,
  socialLogins,
  subscriptions,
  userProfiles,
  users,
  verificationCodes,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import { Mailer } from '../mail/mailer.js';
import { accountDeletedEmail } from '../mail/templates.js';
import { SalonClosureService } from '../professionals/salon-closure.service.js';
import type { DeleteAccountDto, DeletionCheckDto } from './account-deletion.contracts.js';
import { lockForDeletion } from './account-lock.js';
import { type AuthUser, findAuthUser } from './auth-user.js';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly passwords: PasswordService,
    private readonly mailer: Mailer,
    private readonly clock: Clock,
    private readonly files: FileService,
    private readonly salonClosure: SalonClosureService,
    private readonly timeOff: TimeOffService,
  ) {}

  // What still stands in the way of deleting this account.
  async check(userId: string, db: Db | Tx = this.db): Promise<DeletionCheckDto> {
    const found = await findAuthUser(db, eq(users.id, userId));
    if (!found) throw new AppError('auth.unauthenticated');
    const now = this.clock.now();

    const [upcoming] = await db
      .select({ total: count() })
      .from(reservations)
      .leftJoin(salons, eq(salons.id, reservations.salonId))
      .leftJoin(rescheduleProposals, eq(rescheduleProposals.reservationId, reservations.id))
      .where(
        and(
          or(
            eq(reservations.clientId, userId),
            eq(reservations.hairdresserId, userId),
            eq(salons.ownerId, userId),
          ),
          // Not over yet, at the time agreed or at the one proposed since.
          sql`greatest(${reservations.startsAt}, ${rescheduleProposals.proposedStartsAt})
            + ${reservations.durationMinutes} * interval '1 minute' > ${now.toISOString()}`,
          inArray(reservations.status, ['pending', 'accepted', 'rescheduling']),
        ),
      );
    const [open] = await db
      .select({ total: count() })
      .from(orders)
      .where(
        and(
          or(eq(orders.buyerId, userId), eq(orders.sellerId, userId)),
          inArray(orders.status, ['pending', 'confirmed', 'ready']),
        ),
      );
    const [subscription] = await db
      .select({ total: count() })
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, userId), ne(subscriptions.status, 'canceled')));
    const [salon] = await db
      .select({ total: count() })
      .from(salons)
      .where(and(eq(salons.ownerId, userId), ne(salons.status, 'closed')));

    const result = {
      upcomingReservations: upcoming?.total ?? 0,
      openOrders: open?.total ?? 0,
      liveSubscription: (subscription?.total ?? 0) > 0,
      activeSalon: (salon?.total ?? 0) > 0,
      lastSuperAdmin: await this.isLastSuperAdmin(db, found),
      requiresPassword: found.user.passwordHash !== null,
    };
    // A salon and a plan do not block: deleting closes the one and ends the other.
    const blocked =
      result.upcomingReservations > 0 || result.openOrders > 0 || result.lastSuperAdmin;
    return { ...result, canDelete: !blocked };
  }

  private async isLastSuperAdmin(db: Db | Tx, { user, adminLevel }: AuthUser): Promise<boolean> {
    if (adminLevel !== 'super_admin') return false;
    const [others] = await db
      .select({ total: count() })
      .from(administrators)
      .where(and(eq(administrators.level, 'super_admin'), ne(administrators.userId, user.id)));
    return others?.total === 0;
  }

  async delete(userId: string, input: DeleteAccountDto): Promise<void> {
    const found = await findAuthUser(this.db, eq(users.id, userId));
    if (!found) throw new AppError('auth.unauthenticated');
    if (found.user.passwordHash) {
      const valid = input.password
        ? await this.passwords.verify(found.user.passwordHash, input.password)
        : false;
      if (!valid) throw new AppError('auth.password_incorrect');
    }

    await this.db.transaction(async (tx) => {
      await lockForDeletion(tx, userId);
      await this.dropAdminGrant(tx, userId);
      if (!(await this.check(userId, tx)).canDelete) throw new AppError('account.deletion_blocked');
      const stripeSubscriptions = await this.endPlan(tx, userId);
      for (const memberId of await this.salonClosure.closeAllOf(tx, userId)) {
        await this.timeOff.dropRequests(tx, memberId);
      }
      await this.anonymise(tx, userId, input, stripeSubscriptions);
    });

    const content = accountDeletedEmail(found.profile.language, found.profile.firstName);
    await this.mailer.send({ to: found.user.email, ...content }).catch((error: unknown) => {
      this.logger.error(`Could not send the deletion mail for user ${userId}`, error);
    });
  }

  // The last super administrator cannot leave: nobody could name another.
  private async dropAdminGrant(tx: Tx, userId: string): Promise<void> {
    const supers = await tx
      .select({ userId: administrators.userId })
      .from(administrators)
      .where(eq(administrators.level, 'super_admin'))
      .for('update');
    if (supers.length === 1 && supers[0]?.userId === userId) {
      throw new AppError('account.deletion_blocked');
    }
    await tx.delete(administrators).where(eq(administrators.userId, userId));
  }

  // Nothing calls Stripe yet, so the audit keeps what has to be stopped there.
  private async endPlan(tx: Tx, userId: string): Promise<string[]> {
    const ended = await tx
      .update(subscriptions)
      .set({ status: 'canceled' })
      .where(and(eq(subscriptions.userId, userId), ne(subscriptions.status, 'canceled')))
      .returning({ id: subscriptions.stripeSubscriptionId });
    return ended.map(({ id }) => id);
  }

  // The user row stays (bookings, reviews and messages point at it); the person does not.
  private async anonymise(
    tx: Tx,
    userId: string,
    input: DeleteAccountDto,
    stripeSubscriptions: string[],
  ): Promise<void> {
    const [profile] = await tx
      .select({ avatar: userProfiles.avatarFileId })
      .from(userProfiles)
      .where(eq(userProfiles.userId, userId));
    const photos = await tx
      .select({ fileId: hairdresserPhotos.fileId })
      .from(hairdresserPhotos)
      .where(eq(hairdresserPhotos.hairdresserId, userId));
    const fileIds = [profile?.avatar, ...photos.map((photo) => photo.fileId)].filter(
      (id): id is string => id !== null && id !== undefined,
    );

    const email = tx.select({ email: users.email }).from(users).where(eq(users.id, userId));
    await tx.delete(emailInvitations).where(inArray(emailInvitations.email, email));
    await tx
      .update(users)
      .set({
        status: 'deleted',
        email: `deleted-${userId}@deleted.invalid`,
        passwordHash: null,
        emailVerified: false,
        suspendedUntil: null,
      })
      .where(eq(users.id, userId));
    await tx
      .update(userProfiles)
      .set({ firstName: '', lastName: '', phone: null, avatarFileId: null })
      .where(eq(userProfiles.userId, userId));

    await tx.delete(loginSessions).where(eq(loginSessions.userId, userId));
    await tx.delete(socialLogins).where(eq(socialLogins.userId, userId));
    await tx.delete(verificationCodes).where(eq(verificationCodes.userId, userId));
    await tx.delete(clientHomes).where(eq(clientHomes.userId, userId));
    await tx.delete(devices).where(eq(devices.userId, userId));
    await tx.delete(notifications).where(eq(notifications.userId, userId));
    await tx.delete(profileReminders).where(eq(profileReminders.userId, userId));
    await tx.delete(productFavorites).where(eq(productFavorites.userId, userId));
    await tx
      .delete(hairdresserFavorites)
      .where(
        or(eq(hairdresserFavorites.userId, userId), eq(hairdresserFavorites.hairdresserId, userId)),
      );
    await tx.delete(referralCodes).where(eq(referralCodes.clientId, userId));
    // Redeemed coupons stay: a past reservation points at them.
    await tx
      .delete(coupons)
      .where(
        and(
          eq(coupons.clientId, userId),
          notExists(
            tx
              .select({ one: sql`1` })
              .from(couponRedemptions)
              .where(eq(couponRedemptions.couponId, coupons.id)),
          ),
        ),
      );

    await tx.update(hairdressers).set({ bio: '' }).where(eq(hairdressers.userId, userId));
    await tx.delete(hairdresserPhotos).where(eq(hairdresserPhotos.hairdresserId, userId));
    await tx.delete(salonMembers).where(eq(salonMembers.hairdresserId, userId));
    await tx.delete(salonInvitations).where(eq(salonInvitations.hairdresserId, userId));
    await tx.update(products).set({ status: 'archived' }).where(eq(products.sellerId, userId));
    await this.files.release(tx, fileIds);

    await tx.insert(auditLog).values({
      id: uuidv7(),
      actorId: userId,
      action: 'account.deleted',
      entityType: 'user',
      entityId: userId,
      details: {
        reason: input.reason ?? null,
        details: input.details ?? null,
        ...(stripeSubscriptions.length > 0 && { stripeSubscriptions }),
      },
    });
  }
}

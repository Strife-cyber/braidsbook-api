import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { PasswordService } from '../auth/password.service.js';
import type { RoleName } from '../auth/roles.js';
import { SessionService } from '../auth/session.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { isDbError, UNIQUE_VIOLATION } from '../db/errors.js';
import {
  calendars,
  calendarWeeklyHours,
  hairdresserServices,
  hairdressers,
  hairstyles,
  salonServices,
  salons,
  socialLogins,
  userProfiles,
  users,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { PlaceService } from '../geography/place.service.js';
import { LoyaltyPoints } from '../marketing/loyalty-points.service.js';
import { ReferralService } from '../marketing/referral.service.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { PlanService } from '../subscriptions/plan.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { nameFromEmail } from './name-from-email.js';
import type {
  RegisterClient,
  RegisterHairdresser,
  RegisterSalonOwner,
  RegistrationResponse,
} from './registration.contracts.js';

const WELCOME_DELAY_MS = 120_000;
const ROLE_IDS: Record<'client' | 'hairdresser' | 'salon_owner', number> = {
  client: 1,
  hairdresser: 2,
  salon_owner: 3,
};

// A social account has no password: the provider already proved the email.
export type SocialIdentity = { provider: 'google' | 'apple' | 'facebook'; providerUserId: string };
type WithAccount<T> = Omit<T, 'password'> & { password?: string };
type Person = WithAccount<
  Omit<RegisterClient, 'firstName'> & { firstName: string; phone?: string | null | undefined }
>;
type RegistrationRole = keyof typeof ROLE_IDS;
type WeeklyHour = RegisterHairdresser['weeklyHours'][number];
type StarterService = RegisterHairdresser['services'][number];

@Injectable()
export class RegistrationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly places: PlaceService,
    private readonly verification: EmailVerificationService,
    private readonly points: LoyaltyPoints,
    private readonly referrals: ReferralService,
    private readonly clock: Clock,
    private readonly notices: AccountNotices,
    private readonly plans: PlanService,
  ) {}

  registerClient(
    input: WithAccount<RegisterClient>,
    social?: SocialIdentity,
  ): Promise<RegistrationResponse> {
    const person = {
      ...input,
      firstName: input.firstName ?? nameFromEmail(input.email),
      phone: null,
    };
    return this.register('client', person, social, async (tx, userId) => {
      await this.points.earn(tx, userId, 'registration');
      await this.referrals.codeOf(tx, userId);
      if (input.referralCode) await this.referrals.linkSponsor(tx, userId, input.referralCode);
    });
  }

  registerHairdresser(
    input: WithAccount<RegisterHairdresser>,
    social?: SocialIdentity,
  ): Promise<RegistrationResponse> {
    return this.register('hairdresser', input, social, async (tx, userId) => {
      const placeId = await this.places.findOrCreate(tx, input.place);
      const currencyCode = await this.places.currencyOf(tx, placeId);
      if (input.travelFee && input.travelFee.currency !== currencyCode) {
        throw new AppError('registration.currency_mismatch');
      }
      const services = await this.starterServices(tx, userId, input.services, currencyCode);
      const calendarId = await this.createCalendar(tx, input.weeklyHours);
      await tx.insert(hairdressers).values({
        userId,
        serviceMode: input.serviceMode,
        travelFee: input.travelFee?.amount ?? 0,
        bio: input.bio,
        placeId,
        calendarId,
      });
      if (services.length === 0) return;
      await tx
        .insert(hairdresserServices)
        .values(services.map((service) => ({ ...service, hairdresserId: userId })));
    });
  }

  registerSalonOwner(
    input: WithAccount<RegisterSalonOwner>,
    social?: SocialIdentity,
  ): Promise<RegistrationResponse> {
    return this.register('salon_owner', input, social, async (tx, userId) => {
      const { salon } = input;
      const placeId = await this.places.findOrCreate(tx, salon.place);
      const currencyCode = await this.places.currencyOf(tx, placeId);
      const services = await this.starterServices(tx, userId, salon.services, currencyCode);
      const calendarId = await this.createCalendar(tx, salon.openingHours);
      const salonId = uuidv7();
      await tx.insert(salons).values({
        id: salonId,
        ownerId: userId,
        name: salon.name,
        description: salon.description,
        phone: salon.phone ?? '',
        // Clients see it, so the sign-in email never takes its place.
        email: salon.email ?? '',
        placeId,
        calendarId,
      });
      if (services.length === 0) return;
      await tx.insert(salonServices).values(services.map((service) => ({ ...service, salonId })));
    });
  }

  // Their email is proven: the code of the invitation came by mail.
  registerInvited(
    person: WithAccount<Person>,
    placeId: string,
    join: (tx: Tx, userId: string) => Promise<void>,
  ): Promise<RegistrationResponse> {
    const rows = async (tx: Tx, userId: string) => {
      await this.createSalonHairdresser(tx, userId, placeId);
      await join(tx, userId);
    };
    return this.register('hairdresser', person, undefined, rows, true);
  }

  // An account opened by a salon: no password and no session. They follow the hours of the salon.
  async createStaff(
    person: Omit<Person, 'password'>,
    placeId: string,
    join: (tx: Tx, userId: string) => Promise<void>,
  ): Promise<string> {
    const userId = uuidv7();
    await this.save(async (tx) => {
      const input = { ...person, emailVerified: false };
      await this.createUser(tx, userId, 'hairdresser', input, null, undefined);
      await this.createSalonHairdresser(tx, userId, placeId);
      await join(tx, userId);
    });
    return userId;
  }

  private async createSalonHairdresser(tx: Tx, userId: string, placeId: string): Promise<void> {
    const calendarId = await this.createCalendar(tx, []);
    await tx
      .insert(hairdressers)
      .values({ userId, serviceMode: 'pro_place', travelFee: 0, bio: '', placeId, calendarId });
  }

  private async save(work: (tx: Tx) => Promise<void>): Promise<void> {
    try {
      await this.db.transaction(work);
    } catch (error) {
      if (isDbError(error, UNIQUE_VIOLATION)) throw new AppError('auth.email_taken');
      throw error;
    }
  }

  private async register(
    role: RegistrationRole,
    input: Person,
    social: SocialIdentity | undefined,
    createRoleRows: (tx: Tx, userId: string) => Promise<void>,
    emailVerified = social !== undefined,
  ): Promise<RegistrationResponse> {
    const passwordHash = input.password ? await this.passwords.hash(input.password) : null;
    const userId = uuidv7();
    await this.save(async (tx) => {
      await this.createUser(tx, userId, role, { ...input, emailVerified }, passwordHash, social);
      await createRoleRows(tx, userId);
      // A little later, once the app has registered the phone.
      const at = new Date(this.clock.now().getTime() + WELCOME_DELAY_MS);
      await this.notices.plan(tx, userId, { kind: 'welcome', role }, at);
    });
    if (!emailVerified) await this.verification.sendCode(userId);
    const session = await this.sessions.start({
      userId,
      role: role satisfies RoleName,
      adminLevel: null,
      language: input.language,
    });
    return {
      user: {
        id: userId,
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone ?? null,
        countryCode: input.countryCode,
        language: input.language,
        role,
        adminLevel: null,
        emailVerified,
      },
      ...session,
    };
  }

  private async createUser(
    tx: Tx,
    userId: string,
    role: RegistrationRole,
    input: Person & { emailVerified: boolean },
    passwordHash: string | null,
    social: SocialIdentity | undefined,
  ): Promise<void> {
    await this.places.requireCountry(tx, input.countryCode);
    const [sameEmail] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email));
    if (sameEmail) throw new AppError('auth.email_taken');

    await tx.insert(users).values({
      id: userId,
      email: input.email,
      roleId: ROLE_IDS[role],
      passwordHash,
      emailVerified: input.emailVerified,
    });
    if (social) await tx.insert(socialLogins).values({ ...social, userId });
    await tx.insert(userProfiles).values({
      userId,
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone ?? null,
      countryCode: input.countryCode,
      language: input.language,
    });
  }

  private async createCalendar(tx: Tx, hours: WeeklyHour[]): Promise<string> {
    const calendarId = uuidv7();
    await tx.insert(calendars).values({ id: calendarId });
    if (hours.length > 0) {
      await tx.insert(calendarWeeklyHours).values(hours.map((hour) => ({ calendarId, ...hour })));
    }
    return calendarId;
  }

  private async starterServices(
    tx: Tx,
    userId: string,
    services: StarterService[],
    currencyCode: string,
  ) {
    const limit = (await this.plans.limits(tx, [userId], 'services')).get(userId);
    if (limit !== undefined && services.length > limit) throw new AppError('plan.limit_reached');
    if (services.some(({ price }) => price.currency !== currencyCode)) {
      throw new AppError('registration.currency_mismatch');
    }
    const ids = services.map(({ hairstyleId }) => hairstyleId);
    const known = await tx
      .select({ id: hairstyles.id })
      .from(hairstyles)
      .where(and(inArray(hairstyles.id, ids), eq(hairstyles.isOfficial, true)));
    if (known.length !== ids.length) throw new AppError('registration.unknown_hairstyle');
    return services.map(({ hairstyleId, price, durationMinutes }) => ({
      id: uuidv7(),
      hairstyleId,
      price: price.amount,
      durationMinutes,
    }));
  }
}

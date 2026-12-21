import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { PasswordService } from '../auth/password.service.js';
import type { RoleName } from '../auth/roles.js';
import { SessionService } from '../auth/session.service.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import {
  calendars,
  calendarWeeklyHours,
  hairdresserServices,
  hairdressers,
  hairstyles,
  referralCodes,
  referrals,
  salons,
  socialLogins,
  userProfiles,
  users,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { PlaceService } from '../geography/place.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import type {
  RegisterClient,
  RegisterHairdresser,
  RegisterSalonOwner,
  RegistrationResponse,
} from './registration.contracts.js';

const ROLE_IDS: Record<'client' | 'hairdresser' | 'salon_owner', number> = {
  client: 1,
  hairdresser: 2,
  salon_owner: 3,
};

// A social account has no password: the provider already proved the email.
export type SocialIdentity = { provider: 'google' | 'apple' | 'facebook'; providerUserId: string };
type WithAccount<T> = Omit<T, 'password'> & { password?: string };
type Person = WithAccount<RegisterClient | RegisterHairdresser | RegisterSalonOwner>;
type RegistrationRole = keyof typeof ROLE_IDS;
type WeeklyHour = RegisterHairdresser['weeklyHours'][number];

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function isUniqueViolation(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string } } | null)?.cause;
  return (error as { code?: string } | null)?.code === '23505' || cause?.code === '23505';
}

@Injectable()
export class RegistrationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly places: PlaceService,
    private readonly verification: EmailVerificationService,
  ) {}

  registerClient(
    input: WithAccount<RegisterClient>,
    social?: SocialIdentity,
  ): Promise<RegistrationResponse> {
    return this.register('client', input, social, async (tx, userId) => {
      await this.createReferralCode(tx, userId);
      if (input.referralCode) await this.linkSponsor(tx, userId, input.referralCode);
    });
  }

  registerHairdresser(
    input: WithAccount<RegisterHairdresser>,
    social?: SocialIdentity,
  ): Promise<RegistrationResponse> {
    return this.register('hairdresser', input, social, async (tx, userId) => {
      const placeId = await this.places.findOrCreate(tx, input.place);
      const { currencyCode } = await this.places.requireCountry(tx, input.place.countryCode);
      const prices = [input.travelFee, ...input.services.map((service) => service.price)];
      if (prices.some((price) => price && price.currency !== currencyCode)) {
        throw new AppError('registration.currency_mismatch');
      }
      const calendarId = await this.createCalendar(tx, input.weeklyHours);
      await tx.insert(hairdressers).values({
        userId,
        serviceMode: input.serviceMode,
        travelFee: input.travelFee?.amount ?? 0,
        bio: input.bio,
        placeId,
        calendarId,
      });
      await this.createServices(tx, userId, input.services);
    });
  }

  registerSalonOwner(
    input: WithAccount<RegisterSalonOwner>,
    social?: SocialIdentity,
  ): Promise<RegistrationResponse> {
    return this.register('salon_owner', input, social, async (tx, userId) => {
      const { salon } = input;
      const placeId = await this.places.findOrCreate(tx, salon.place);
      const calendarId = await this.createCalendar(tx, salon.openingHours);
      await tx.insert(salons).values({
        id: uuidv7(),
        ownerId: userId,
        name: salon.name,
        description: salon.description,
        phone: salon.phone,
        email: salon.email,
        placeId,
        calendarId,
      });
    });
  }

  private async register(
    role: RegistrationRole,
    input: Person,
    social: SocialIdentity | undefined,
    createRoleRows: (tx: Tx, userId: string) => Promise<void>,
  ): Promise<RegistrationResponse> {
    const passwordHash = input.password ? await this.passwords.hash(input.password) : null;
    const userId = uuidv7();
    try {
      await this.db.transaction(async (tx) => {
        await this.createUser(tx, userId, role, input, passwordHash, social);
        await createRoleRows(tx, userId);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError('auth.email_taken');
      throw error;
    }
    if (!social) await this.verification.sendCode(userId);
    const session = await this.sessions.start({
      userId,
      role: role satisfies RoleName,
      language: input.language,
    });
    return {
      user: {
        id: userId,
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        countryCode: input.countryCode,
        language: input.language,
        role,
        emailVerified: social !== undefined,
      },
      ...session,
    };
  }

  private async createUser(
    tx: Tx,
    userId: string,
    role: RegistrationRole,
    input: Person,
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
      emailVerified: social !== undefined,
    });
    if (social) await tx.insert(socialLogins).values({ ...social, userId });
    await tx.insert(userProfiles).values({
      userId,
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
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

  private async createServices(
    tx: Tx,
    hairdresserId: string,
    services: RegisterHairdresser['services'],
  ): Promise<void> {
    if (services.length === 0) return;
    const known = await tx
      .select({ id: hairstyles.id })
      .from(hairstyles)
      .where(
        and(
          inArray(
            hairstyles.id,
            services.map((service) => service.hairstyleId),
          ),
          eq(hairstyles.isOfficial, true),
        ),
      );
    if (known.length !== services.length) throw new AppError('registration.unknown_hairstyle');
    await tx.insert(hairdresserServices).values(
      services.map((service) => ({
        id: uuidv7(),
        hairdresserId,
        hairstyleId: service.hairstyleId,
        price: service.price.amount,
        durationMinutes: service.durationMinutes,
      })),
    );
  }

  private async createReferralCode(tx: Tx, clientId: string): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from(
        { length: 8 },
        () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
      ).join('');
      const inserted = await tx
        .insert(referralCodes)
        .values({ clientId, code })
        .onConflictDoNothing()
        .returning({ code: referralCodes.code });
      if (inserted.length > 0) return;
    }
    throw new Error('Could not generate a unique referral code');
  }

  // An unknown code never blocks registration.
  private async linkSponsor(tx: Tx, referredId: string, code: string): Promise<void> {
    const [sponsor] = await tx
      .select({ clientId: referralCodes.clientId })
      .from(referralCodes)
      .where(eq(referralCodes.code, code));
    if (sponsor) await tx.insert(referrals).values({ referredId, sponsorId: sponsor.clientId });
  }
}

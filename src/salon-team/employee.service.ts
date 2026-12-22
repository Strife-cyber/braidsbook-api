import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { places, salons, userProfiles } from '../db/schema/index.js';
import { RegistrationService } from '../identity/registration.service.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import type { CreateEmployeeDto } from './salon-team.contracts.js';
import { TeamMemberService } from './team-member.service.js';

@Injectable()
export class EmployeeService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: SalonAccessService,
    private readonly registration: RegistrationService,
    private readonly members: TeamMemberService,
    private readonly notices: AccountNotices,
  ) {}

  // Opens an account for someone without one. It has no password: the mail tells them to choose one
  // with a code sent to their address, so the salon never knows it.
  async create(ownerId: string, salonId: string, input: CreateEmployeeDto): Promise<string> {
    await this.access.requireOwner(ownerId, salonId);
    const [salon] = await this.db
      .select({
        name: salons.name,
        placeId: salons.placeId,
        countryCode: places.countryCode,
        language: userProfiles.language,
      })
      .from(salons)
      .innerJoin(places, eq(places.id, salons.placeId))
      .innerJoin(userProfiles, eq(userProfiles.userId, salons.ownerId))
      .where(eq(salons.id, salonId));
    if (!salon) throw new AppError('common.not_found');
    const { role, language = salon.language, ...person } = input;
    const { countryCode, placeId } = salon;
    return this.registration.createStaff(
      { ...person, language, countryCode },
      placeId,
      async (tx, hairdresserId) => {
        await this.members.addEmployee(tx, ownerId, { salonId, hairdresserId }, role);
        const notice = { kind: 'salon_account_created', name: salon.name } as const;
        await this.notices.plan(tx, hairdresserId, notice);
      },
    );
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import {
  hairdressers,
  places,
  salonMembers,
  salons,
  timeOff,
  userProfiles,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import type { TimeOffKind } from '../notifications/time-off-notice-text.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import { dateIn } from './free-times.js';
import type { RequestTimeOffDto, TimeOffDto } from './time-off.contracts.js';
import { TimeOffReader } from './time-off-reader.service.js';

type TimeOffRow = typeof timeOff.$inferSelect;
type Membership = { salonId: string; salonName: string; ownerId: string; timezone: string };

// Absences the owner of a salon agrees to. Someone on their own just sets days off (D2).
@Injectable()
export class TimeOffService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly notices: AccountNotices,
    private readonly reader: TimeOffReader,
  ) {}

  async request(hairdresserId: string, input: RequestTimeOffDto): Promise<TimeOffDto> {
    const id = await this.db.transaction(async (tx) => {
      await this.lock(tx, hairdresserId);
      const membership = await this.membership(tx, hairdresserId);
      if (!membership) throw new AppError('time_off.no_salon');
      const row = await this.add(tx, membership, hairdresserId, input, null);
      const [person] = await tx
        .select({ firstName: userProfiles.firstName, lastName: userProfiles.lastName })
        .from(userProfiles)
        .where(eq(userProfiles.userId, hairdresserId));
      const name = `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim();
      await this.tell(tx, membership.ownerId, 'time_off_requested', name, row);
      return row.id;
    });
    return this.reader.one(id);
  }

  // Entered by the owner, so approved at once.
  async addFor(
    ownerId: string,
    { salonId, hairdresserId }: { salonId: string; hairdresserId: string },
    input: RequestTimeOffDto,
  ): Promise<TimeOffDto> {
    await this.access.requireOwner(ownerId, salonId);
    const id = await this.db.transaction(async (tx) => {
      await this.lock(tx, hairdresserId);
      const membership = await this.membership(tx, hairdresserId);
      if (membership?.salonId !== salonId) throw new AppError('common.not_found');
      const row = await this.add(tx, membership, hairdresserId, input, ownerId);
      await this.tell(tx, hairdresserId, 'time_off_added', membership.salonName, row);
      return row.id;
    });
    return this.reader.one(id);
  }

  // An approved absence can still be refused: plans change.
  async answer(
    ownerId: string,
    { salonId, timeOffId }: { salonId: string; timeOffId: string },
    status: 'approved' | 'rejected',
    reason: string,
  ): Promise<TimeOffDto> {
    await this.access.requireOwner(ownerId, salonId);
    await this.db.transaction(async (tx) => {
      const [found] = await tx
        .select({ hairdresserId: timeOff.hairdresserId, salonName: salons.name })
        .from(timeOff)
        .innerJoin(salonMembers, eq(salonMembers.hairdresserId, timeOff.hairdresserId))
        .innerJoin(salons, eq(salons.id, salonMembers.salonId))
        .where(and(eq(timeOff.id, timeOffId), eq(salonMembers.salonId, salonId)));
      if (!found) throw new AppError('common.not_found');
      // A new booking takes the same lock, so it sees the absence.
      await this.lock(tx, found.hairdresserId);
      const [row] = await tx
        .update(timeOff)
        .set({ status, reviewedBy: ownerId })
        .where(
          and(
            eq(timeOff.id, timeOffId),
            status === 'approved' ? eq(timeOff.status, 'pending') : ne(timeOff.status, 'rejected'),
          ),
        )
        .returning();
      if (!row) throw new AppError('time_off.already_answered');
      const kind = status === 'approved' ? 'time_off_approved' : 'time_off_rejected';
      await this.tell(tx, row.hairdresserId, kind, found.salonName, row, reason);
    });
    return this.reader.one(timeOffId);
  }

  // What the owner approved is theirs to change, as long as the hairdresser is in the salon.
  async withdraw(hairdresserId: string, timeOffId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, hairdresserId);
      const mine = and(eq(timeOff.id, timeOffId), eq(timeOff.hairdresserId, hairdresserId));
      const [row] = await tx.select({ status: timeOff.status }).from(timeOff).where(mine);
      if (!row) throw new AppError('common.not_found');
      if (row.status !== 'pending' && (await this.membership(tx, hairdresserId))) {
        throw new AppError('time_off.already_answered');
      }
      await tx.delete(timeOff).where(mine);
    });
  }

  // Someone leaves a salon: nobody is left to answer their requests.
  async dropRequests(tx: Tx, hairdresserId: string): Promise<void> {
    await tx
      .delete(timeOff)
      .where(and(eq(timeOff.hairdresserId, hairdresserId), eq(timeOff.status, 'pending')));
  }

  private async add(
    tx: Tx,
    { timezone }: Membership,
    hairdresserId: string,
    input: RequestTimeOffDto,
    approvedBy: string | null,
  ): Promise<TimeOffRow> {
    if (input.toDate < dateIn(timezone, this.clock.now().getTime())) {
      throw new AppError('common.validation_failed', { field: 'toDate' });
    }
    const [same] = await tx
      .select({ one: sql`1` })
      .from(timeOff)
      .where(
        and(
          eq(timeOff.hairdresserId, hairdresserId),
          ne(timeOff.status, 'rejected'),
          lte(timeOff.fromDate, input.toDate),
          gte(timeOff.toDate, input.fromDate),
        ),
      )
      .limit(1);
    if (same) throw new AppError('time_off.overlap');
    const status = approvedBy ? 'approved' : 'pending';
    const [row] = await tx
      .insert(timeOff)
      .values({ ...input, id: uuidv7(), hairdresserId, status, reviewedBy: approvedBy })
      .returning();
    if (!row) throw new Error('The time off was not saved');
    return row;
  }

  private async lock(tx: Tx, hairdresserId: string): Promise<void> {
    await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .where(eq(hairdressers.userId, hairdresserId))
      .for('no key update');
  }

  private async membership(tx: Tx, hairdresserId: string): Promise<Membership | undefined> {
    const [row] = await tx
      .select({
        salonId: salons.id,
        salonName: salons.name,
        ownerId: salons.ownerId,
        timezone: places.timezone,
      })
      .from(salonMembers)
      .innerJoin(salons, eq(salons.id, salonMembers.salonId))
      .innerJoin(places, eq(places.id, salons.placeId))
      .where(and(eq(salonMembers.hairdresserId, hairdresserId), eq(salonMembers.status, 'active')));
    return row;
  }

  private async tell(
    tx: Tx,
    userId: string,
    kind: TimeOffKind,
    name: string,
    { fromDate, toDate }: TimeOffRow,
    reason = '',
  ): Promise<void> {
    await this.notices.plan(tx, userId, { kind, name, fromDate, toDate, reason });
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { salonMembers, salonServiceHairdressers, salonServices } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { SalonAccessService } from './salon-access.service.js';
import type { ManagedServiceDto, ServiceTermsDto } from './salon-service.contracts.js';
import { SalonServiceService } from './salon-service.service.js';

// Who does what in a salon, and at what price. Lists are whole: what is left out stops, what stays
// keeps its price, and what is new starts at the salon's price.
@Injectable()
export class SalonServiceStaffService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: SalonAccessService,
    private readonly services: SalonServiceService,
  ) {}

  async setHairdressers(
    ownerId: string,
    target: { salonId: string; serviceId: string },
    hairdresserIds: string[],
  ): Promise<ManagedServiceDto> {
    const { salonId, serviceId } = target;
    await this.access.requireOwner(ownerId, salonId);
    await this.db.transaction(async (tx) => {
      await this.requireServices(tx, salonId, [serviceId]);
      await this.requireMembers(tx, salonId, hairdresserIds);
      await tx
        .delete(salonServiceHairdressers)
        .where(
          and(
            eq(salonServiceHairdressers.serviceId, serviceId),
            notInArray(salonServiceHairdressers.hairdresserId, hairdresserIds),
          ),
        );
      await this.give(tx, [serviceId], hairdresserIds);
    });
    return this.services.one(target);
  }

  async setServices(
    ownerId: string,
    { salonId, hairdresserId }: { salonId: string; hairdresserId: string },
    serviceIds: string[],
  ): Promise<ManagedServiceDto[]> {
    await this.access.requireOwner(ownerId, salonId);
    await this.db.transaction(async (tx) => {
      await this.requireMembers(tx, salonId, [hairdresserId]);
      await this.requireServices(tx, salonId, serviceIds);
      await tx
        .delete(salonServiceHairdressers)
        .where(
          and(
            eq(salonServiceHairdressers.hairdresserId, hairdresserId),
            notInArray(salonServiceHairdressers.serviceId, serviceIds),
          ),
        );
      await this.give(tx, serviceIds, [hairdresserId]);
    });
    return this.services.list(ownerId, salonId);
  }

  async setTerms(
    ownerId: string,
    target: { salonId: string; serviceId: string; hairdresserId: string },
    input: ServiceTermsDto,
  ): Promise<ManagedServiceDto> {
    const { salonId, serviceId, hairdresserId } = target;
    await this.access.requireOwner(ownerId, salonId);
    await this.services.requireCurrency(salonId, input.price);
    const changed = await this.db
      .update(salonServiceHairdressers)
      .set({ price: input.price.amount, durationMinutes: input.durationMinutes })
      .where(
        and(
          eq(salonServiceHairdressers.serviceId, serviceId),
          eq(salonServiceHairdressers.hairdresserId, hairdresserId),
          inArray(
            salonServiceHairdressers.serviceId,
            this.db
              .select({ id: salonServices.id })
              .from(salonServices)
              .where(eq(salonServices.salonId, salonId)),
          ),
        ),
      )
      .returning({ serviceId: salonServiceHairdressers.serviceId });
    if (changed.length === 0) throw new AppError('common.not_found');
    return this.services.one(target);
  }

  private async give(tx: Tx, serviceIds: string[], hairdresserIds: string[]): Promise<void> {
    const services = await tx
      .select({
        serviceId: salonServices.id,
        price: salonServices.price,
        durationMinutes: salonServices.durationMinutes,
      })
      .from(salonServices)
      .where(inArray(salonServices.id, serviceIds));
    const rows = services.flatMap((service) =>
      hairdresserIds.map((hairdresserId) => ({ ...service, hairdresserId })),
    );
    if (rows.length > 0) {
      await tx.insert(salonServiceHairdressers).values(rows).onConflictDoNothing();
    }
  }

  private async requireServices(tx: Tx, salonId: string, serviceIds: string[]): Promise<void> {
    const found = await tx
      .select({ id: salonServices.id })
      .from(salonServices)
      .where(and(eq(salonServices.salonId, salonId), inArray(salonServices.id, serviceIds)))
      .for('share');
    if (found.length !== new Set(serviceIds).size) throw new AppError('common.not_found');
  }

  private async requireMembers(tx: Tx, salonId: string, hairdresserIds: string[]): Promise<void> {
    const found = await tx
      .select({ id: salonMembers.hairdresserId })
      .from(salonMembers)
      .where(
        and(eq(salonMembers.salonId, salonId), inArray(salonMembers.hairdresserId, hairdresserIds)),
      );
    if (found.length !== new Set(hairdresserIds).size) throw new AppError('common.not_found');
  }
}

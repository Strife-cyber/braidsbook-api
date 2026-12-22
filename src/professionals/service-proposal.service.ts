import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import {
  hairdressers,
  hairstyleImages,
  hairstyles,
  salonMembers,
  salonServiceHairdressers,
  salonServices,
  salons,
  serviceProposals,
  userProfiles,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { OwnHairstyleService } from './own-hairstyle.service.js';
import { SalonAccessService } from './salon-access.service.js';
import type { ManagedServiceDto } from './salon-service.contracts.js';
import { SalonServiceService } from './salon-service.service.js';
import type {
  ApproveProposalDto,
  ProposeServiceDto,
  ServiceProposalDto,
} from './service-proposal.contracts.js';
import { ServiceProposalReader } from './service-proposal-reader.service.js';

type Target = { salonId: string; proposalId: string };

// "I want to do this hairstyle at the salon, at this price, in this time." The owner says yes, and
// it becomes a service or changes the terms of that hairdresser; or no. Either way it is gone.
@Injectable()
export class ServiceProposalService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly services: SalonServiceService,
    private readonly hairstyles: OwnHairstyleService,
    private readonly files: FileService,
    private readonly notices: AccountNotices,
    private readonly reader: ServiceProposalReader,
  ) {}

  async propose(
    hairdresserId: string,
    salonId: string,
    input: ProposeServiceDto,
  ): Promise<ServiceProposalDto> {
    await this.requireActiveMember(hairdresserId, salonId);
    await this.services.requireCurrency(salonId, input.price);
    await this.files.requireUploaded(hairdresserId, input.fileIds, ['image']);
    const proposalId = uuidv7();
    await this.db.transaction(async (tx) => {
      await this.lock(tx, hairdresserId);
      const hairstyle = await this.hairstyleFor(tx, hairdresserId, salonId, input);
      await tx.insert(serviceProposals).values({
        id: proposalId,
        hairdresserId,
        hairstyleId: hairstyle.id,
        price: input.price.amount,
        durationMinutes: input.durationMinutes,
        note: input.note,
        createdAt: this.clock.now(),
      });
      const [people] = await tx
        .select({
          ownerId: salons.ownerId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
        })
        .from(salons)
        .innerJoin(userProfiles, eq(userProfiles.userId, hairdresserId))
        .where(eq(salons.id, salonId));
      if (!people) throw new AppError('common.not_found');
      await this.notices.plan(tx, people.ownerId, {
        kind: 'service_proposed',
        name: `${people.firstName} ${people.lastName}`.trim(),
        service: hairstyle.name,
        reason: input.note,
      });
    });
    return this.reader.one(salonId, proposalId);
  }

  async withdraw(hairdresserId: string, target: Target): Promise<void> {
    await this.requireActiveMember(hairdresserId, target.salonId);
    await this.db.transaction(async (tx) => {
      const proposal = await this.take(tx, target, hairdresserId);
      await this.hairstyles.removeIfUnused(tx, hairdresserId, proposal.hairstyleId);
    });
  }

  async approve(
    ownerId: string,
    target: Target,
    input: ApproveProposalDto,
  ): Promise<ManagedServiceDto> {
    const { salonId } = target;
    await this.access.requireOwner(ownerId, salonId);
    if (input.price) await this.services.requireCurrency(salonId, input.price);
    const serviceId = await this.db.transaction(async (tx) => {
      const proposal = await this.take(tx, target);
      const { hairdresserId, hairstyleId } = proposal;
      const terms = {
        price: input.price?.amount ?? proposal.price,
        durationMinutes: input.durationMinutes ?? proposal.durationMinutes,
      };
      const id = await this.services.ensure(tx, ownerId, salonId, proposal, terms);
      // The owner edits it from now on.
      await tx
        .update(hairstyles)
        .set({ createdBy: ownerId })
        .where(and(eq(hairstyles.id, hairstyleId), eq(hairstyles.createdBy, hairdresserId)));
      await tx
        .insert(salonServiceHairdressers)
        .values({ serviceId: id, hairdresserId, ...terms })
        .onConflictDoUpdate({
          target: [salonServiceHairdressers.serviceId, salonServiceHairdressers.hairdresserId],
          set: terms,
        });
      await this.tellHairdresser(tx, proposal, 'service_approved', '');
      return id;
    });
    return this.services.one({ salonId, serviceId });
  }

  async reject(ownerId: string, target: Target, reason: string): Promise<void> {
    await this.access.requireOwner(ownerId, target.salonId);
    await this.db.transaction(async (tx) => {
      const proposal = await this.take(tx, target);
      await this.tellHairdresser(tx, proposal, 'service_rejected', reason);
      await this.hairstyles.removeIfUnused(tx, proposal.createdBy, proposal.hairstyleId);
    });
  }

  // Before someone leaves a salon: the hairstyles they only proposed go too.
  async dropAll(tx: Tx, hairdresserId: string): Promise<void> {
    const dropped = await tx
      .delete(serviceProposals)
      .where(eq(serviceProposals.hairdresserId, hairdresserId))
      .returning({ hairstyleId: serviceProposals.hairstyleId });
    for (const { hairstyleId } of dropped) {
      await this.hairstyles.removeIfUnused(tx, hairdresserId, hairstyleId);
    }
  }

  // One the salon already does, one of the catalogue, or a new one with its pictures.
  private async hairstyleFor(
    tx: Tx,
    hairdresserId: string,
    salonId: string,
    input: ProposeServiceDto,
  ): Promise<{ id: string; name: string }> {
    const named = { id: hairstyles.id, name: hairstyles.name };
    const [offered, proposed] = [
      await tx
        .select(named)
        .from(salonServices)
        .innerJoin(hairstyles, eq(hairstyles.id, salonServices.hairstyleId))
        .where(eq(salonServices.salonId, salonId)),
      await tx
        .select(named)
        .from(serviceProposals)
        .innerJoin(hairstyles, eq(hairstyles.id, serviceProposals.hairstyleId))
        .where(eq(serviceProposals.hairdresserId, hairdresserId)),
    ];
    const name = input.hairstyle?.name.toLowerCase();
    if (proposed.some((one) => one.id === input.hairstyleId || one.name.toLowerCase() === name)) {
      throw new AppError('service.already_proposed');
    }
    const known = offered.find((one) => one.id === input.hairstyleId);
    if (known) return known;
    const names = offered.map((one) => one.name);
    const id = await this.hairstyles.forService(tx, hairdresserId, input, names);
    if (input.fileIds.length > 0) {
      const fileIds = [...new Set(input.fileIds)];
      await tx
        .insert(hairstyleImages)
        .values(fileIds.map((fileId) => ({ hairstyleId: id, fileId })));
    }
    const [hairstyle] = await tx.select(named).from(hairstyles).where(eq(hairstyles.id, id));
    if (!hairstyle) throw new AppError('registration.unknown_hairstyle');
    return hairstyle;
  }

  // Answered once: whoever deletes the row decides. The lock comes first, as when a member leaves.
  private async take(tx: Tx, { salonId, proposalId }: Target, onlyOf?: string) {
    const [found] = await tx
      .select({
        hairdresserId: serviceProposals.hairdresserId,
        salonName: salons.name,
        hairstyleName: hairstyles.name,
        createdBy: hairstyles.createdBy,
      })
      .from(serviceProposals)
      .innerJoin(salonMembers, eq(salonMembers.hairdresserId, serviceProposals.hairdresserId))
      .innerJoin(salons, eq(salons.id, salonMembers.salonId))
      .innerJoin(hairstyles, eq(hairstyles.id, serviceProposals.hairstyleId))
      .where(
        and(
          eq(serviceProposals.id, proposalId),
          eq(salons.id, salonId),
          onlyOf ? eq(serviceProposals.hairdresserId, onlyOf) : undefined,
        ),
      );
    if (!found) throw new AppError('common.not_found');
    await this.lock(tx, found.hairdresserId);
    const [proposal] = await tx
      .delete(serviceProposals)
      .where(eq(serviceProposals.id, proposalId))
      .returning();
    if (!proposal) throw new AppError('common.not_found');
    return { ...found, ...proposal };
  }

  private async lock(tx: Tx, hairdresserId: string): Promise<void> {
    await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .where(eq(hairdressers.userId, hairdresserId))
      .for('no key update');
  }

  private async requireActiveMember(userId: string, salonId: string): Promise<void> {
    const { memberStatus } = await this.access.of(userId, salonId);
    if (memberStatus !== 'active') throw new AppError('auth.forbidden');
  }

  private async tellHairdresser(
    tx: Tx,
    proposal: { hairdresserId: string; salonName: string; hairstyleName: string },
    kind: 'service_approved' | 'service_rejected',
    reason: string,
  ): Promise<void> {
    const { hairdresserId, salonName: name, hairstyleName: service } = proposal;
    await this.notices.plan(tx, hairdresserId, { kind, name, service, reason });
  }
}

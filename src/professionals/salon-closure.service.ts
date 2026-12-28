import { Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  emailInvitations,
  salonInvitations,
  salonMembers,
  salonPhotos,
  salons,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { ServiceProposalService } from './service-proposal.service.js';

@Injectable()
export class SalonClosureService {
  constructor(
    private readonly files: FileService,
    private readonly notices: AccountNotices,
    private readonly proposals: ServiceProposalService,
  ) {}

  // For an owner who leaves for good. The row and its name stay, as past bookings show them.
  // Returns who was in the team.
  async closeAllOf(tx: Tx, ownerId: string): Promise<string[]> {
    const owned = await tx
      .select({
        id: salons.id,
        name: salons.name,
        logo: salons.logoFileId,
        cover: salons.coverFileId,
      })
      .from(salons)
      .where(eq(salons.ownerId, ownerId))
      .for('update');
    if (owned.length === 0) return [];
    const salonIds = owned.map(({ id }) => id);
    await tx
      .update(salons)
      .set({
        status: 'closed',
        description: '',
        phone: '',
        email: sql`'deleted-' || ${salons.id} || '@deleted.invalid'`,
        logoFileId: null,
        coverFileId: null,
      })
      .where(inArray(salons.id, salonIds));

    const photos = await tx
      .delete(salonPhotos)
      .where(inArray(salonPhotos.salonId, salonIds))
      .returning({ fileId: salonPhotos.fileId });
    const fileIds = [
      ...owned.flatMap(({ logo, cover }) => [logo, cover]),
      ...photos.map(({ fileId }) => fileId),
    ].filter((id): id is string => id !== null);
    await this.files.release(tx, [...new Set(fileIds)]);

    await tx.delete(salonInvitations).where(inArray(salonInvitations.salonId, salonIds));
    await tx.delete(emailInvitations).where(inArray(emailInvitations.salonId, salonIds));
    return this.emptyTeams(tx, ownerId, owned);
  }

  private async emptyTeams(
    tx: Tx,
    ownerId: string,
    owned: { id: string; name: string }[],
  ): Promise<string[]> {
    const inOwned = inArray(
      salonMembers.salonId,
      owned.map(({ id }) => id),
    );
    const members = await tx
      .select({ hairdresserId: salonMembers.hairdresserId, salonId: salonMembers.salonId })
      .from(salonMembers)
      .where(inOwned);
    const others = members.filter(({ hairdresserId }) => hairdresserId !== ownerId);
    for (const { hairdresserId, salonId } of members) {
      // Before they leave: their proposals go with the membership, and nothing would clean up.
      await this.proposals.dropAll(tx, hairdresserId);
      if (hairdresserId === ownerId) continue;
      const name = owned.find(({ id }) => id === salonId)?.name ?? '';
      await this.notices.plan(tx, hairdresserId, { kind: 'salon_member_removed', name });
    }
    await tx.delete(salonMembers).where(inOwned);
    return others.map(({ hairdresserId }) => hairdresserId);
  }
}

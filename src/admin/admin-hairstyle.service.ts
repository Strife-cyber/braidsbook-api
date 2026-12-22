import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, exists, inArray, ne, or, type SQL, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { HairstyleService } from '../catalogue/hairstyle.service.js';
import { AppError } from '../common/errors/app-error.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import {
  hairdresserServices,
  hairstyleImages,
  hairstyles,
  reservations,
  salonServices,
  serviceProposals,
  userProfiles,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import type {
  AdminHairstyleDto,
  AdminHairstylePageDto,
  CreateHairstyleDto,
  ListAdminHairstylesDto,
  UpdateHairstyleDto,
} from './admin-hairstyle.contracts.js';
import { AuditService } from './audit.service.js';

// Administrators see every hairstyle and change the official ones; the others belong to the
// professional who made them.
@Injectable()
export class AdminHairstyleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly hairstyleService: HairstyleService,
    private readonly files: FileService,
    private readonly audit: AuditService,
  ) {}

  // By name.
  async list({
    search,
    type,
    official,
    ...page
  }: ListAdminHairstylesDto): Promise<AdminHairstylePageDto> {
    const where = and(
      search ? contains(hairstyles.name, search) : undefined,
      type ? eq(hairstyles.type, type) : undefined,
      official === undefined ? undefined : eq(hairstyles.isOfficial, official),
    );
    const [items, [counted]] = await Promise.all([
      this.read(where, page),
      this.db.select({ total: count() }).from(hairstyles).where(where),
    ]);
    return makePage(items, counted?.total ?? 0, page);
  }

  async one(id: string): Promise<AdminHairstyleDto> {
    const [found] = await this.read(eq(hairstyles.id, id), { offset: 0, limit: 1 });
    if (!found) throw new AppError('common.not_found');
    return found;
  }

  async create(actorId: string, input: CreateHairstyleDto): Promise<AdminHairstyleDto> {
    const { imageFileIds, ...fields } = input;
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      await this.requireFreeName(tx, fields.name, id);
      await tx.insert(hairstyles).values({ ...fields, id, createdBy: actorId, isOfficial: true });
      await this.setPictures(tx, actorId, id, imageFileIds);
      await this.record(tx, actorId, id, 'created', fields.name);
    });
    return this.one(id);
  }

  // Everyone who offers it shows the new name and pictures.
  async update(actorId: string, id: string, input: UpdateHairstyleDto): Promise<AdminHairstyleDto> {
    const { imageFileIds, ...fields } = input;
    await this.db.transaction(async (tx) => {
      if (fields.name) await this.requireFreeName(tx, fields.name, id);
      const { name } = await this.lock(tx, id);
      if (Object.values(fields).some((value) => value !== undefined)) {
        await tx.update(hairstyles).set(fields).where(eq(hairstyles.id, id));
      }
      if (imageFileIds) await this.setPictures(tx, actorId, id, imageFileIds);
      await this.record(tx, actorId, id, 'changed', fields.name ?? name);
    });
    return this.one(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { name } = await this.lock(tx, id);
      const uses = [reservations, salonServices, hairdresserServices, serviceProposals].map(
        (table) =>
          exists(
            tx.select({ one: sql`1` }).from(table).where(eq(table.hairstyleId, hairstyles.id)),
          ),
      );
      const used = await tx
        .select({ id: hairstyles.id })
        .from(hairstyles)
        .where(and(eq(hairstyles.id, id), or(...uses)));
      if (used.length > 0) throw new AppError('hairstyle.in_use');
      const pictures = await this.picturesOf(tx, id);
      await tx.delete(hairstyles).where(eq(hairstyles.id, id));
      await this.files.release(tx, pictures);
      await this.record(tx, actorId, id, 'deleted', name);
    });
  }

  private async lock(tx: Tx, id: string): Promise<{ name: string }> {
    const [row] = await tx
      .select({ name: hairstyles.name })
      .from(hairstyles)
      .where(and(eq(hairstyles.id, id), eq(hairstyles.isOfficial, true)))
      .for('update');
    if (!row) throw new AppError('common.not_found');
    return row;
  }

  // One name at a time, so two administrators never add the same hairstyle.
  private async requireFreeName(tx: Tx, name: string, id: string): Promise<void> {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('official hairstyle name'))`);
    const same = await tx
      .select({ id: hairstyles.id })
      .from(hairstyles)
      .where(
        and(
          eq(sql`lower(${hairstyles.name})`, name.toLowerCase()),
          eq(hairstyles.isOfficial, true),
          ne(hairstyles.id, id),
        ),
      )
      .limit(1);
    if (same.length > 0) throw new AppError('hairstyle.exists');
  }

  // Pictures already there may have been sent by another administrator.
  private async setPictures(tx: Tx, actorId: string, hairstyleId: string, fileIds: string[]) {
    const wanted = [...new Set(fileIds)];
    const current = await this.picturesOf(tx, hairstyleId);
    const added = wanted.filter((fileId) => !current.includes(fileId));
    const removed = current.filter((fileId) => !wanted.includes(fileId));
    await this.files.requireUploaded(actorId, added, ['image']);
    if (removed.length > 0) {
      await tx
        .delete(hairstyleImages)
        .where(
          and(
            eq(hairstyleImages.hairstyleId, hairstyleId),
            inArray(hairstyleImages.fileId, removed),
          ),
        );
      await this.files.release(tx, removed);
    }
    if (added.length > 0) {
      await tx.insert(hairstyleImages).values(added.map((fileId) => ({ hairstyleId, fileId })));
    }
  }

  private async picturesOf(tx: Tx, hairstyleId: string): Promise<string[]> {
    const rows = await tx
      .select({ fileId: hairstyleImages.fileId })
      .from(hairstyleImages)
      .where(eq(hairstyleImages.hairstyleId, hairstyleId));
    return rows.map((row) => row.fileId);
  }

  private async read(where: SQL | undefined, page: PaginationQuery): Promise<AdminHairstyleDto[]> {
    const countIn = (
      table: typeof reservations | typeof salonServices | typeof hairdresserServices,
    ) =>
      sql`(${this.db.select({ total: count() }).from(table).where(eq(table.hairstyleId, hairstyles.id))})`;
    const rows = await this.db
      .select({
        id: hairstyles.id,
        name: hairstyles.name,
        description: hairstyles.description,
        type: hairstyles.type,
        isOfficial: hairstyles.isOfficial,
        createdBy: {
          id: userProfiles.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
        },
        services: sql<number>`(${countIn(hairdresserServices)} + ${countIn(salonServices)})::int`,
        reservations: sql<number>`${countIn(reservations)}::int`,
      })
      .from(hairstyles)
      .innerJoin(userProfiles, eq(userProfiles.userId, hairstyles.createdBy))
      .where(where)
      .orderBy(asc(hairstyles.name), asc(hairstyles.id))
      .offset(page.offset)
      .limit(page.limit);
    const pictures = await this.hairstyleService.picturesOf(rows.map((row) => row.id));
    return rows.map((row) => ({ ...row, images: pictures.get(row.id) ?? [] }));
  }

  private record(tx: Tx, actorId: string, id: string, what: string, name: string) {
    return this.audit.record(tx, {
      actorId,
      action: `hairstyle.${what}`,
      entityType: 'hairstyle',
      entityId: id,
      details: { name },
    });
  }
}

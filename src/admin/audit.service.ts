import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { auditLog, userProfiles } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import type { AuditPageDto, ListAuditDto } from './admin-moderation.contracts.js';

type Entry = Pick<
  typeof auditLog.$inferInsert,
  'actorId' | 'action' | 'entityType' | 'entityId' | 'details'
>;
const detailsSchema = z.record(z.string(), z.unknown()).catch({});

@Injectable()
export class AuditService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async record(tx: Tx, entry: Entry): Promise<void> {
    await tx.insert(auditLog).values({ ...entry, id: uuidv7(), createdAt: this.clock.now() });
  }

  // Newest first.
  async list(query: ListAuditDto): Promise<AuditPageDto> {
    const { actorId, action, entityType, entityId } = query;
    const where = and(
      actorId ? eq(auditLog.actorId, actorId) : undefined,
      action ? eq(auditLog.action, action) : undefined,
      entityType ? eq(auditLog.entityType, entityType) : undefined,
      entityId ? eq(auditLog.entityId, entityId) : undefined,
    );
    const [rows, [counted]] = await Promise.all([
      this.db
        .select({
          id: auditLog.id,
          action: auditLog.action,
          entityType: auditLog.entityType,
          entityId: auditLog.entityId,
          details: auditLog.details,
          createdAt: auditLog.createdAt,
          actor: {
            id: userProfiles.userId,
            firstName: userProfiles.firstName,
            lastName: userProfiles.lastName,
          },
        })
        .from(auditLog)
        .leftJoin(userProfiles, eq(userProfiles.userId, auditLog.actorId))
        .where(where)
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(auditLog).where(where),
    ]);
    const items = rows.map((row) => ({
      ...row,
      details: detailsSchema.parse(row.details),
      createdAt: row.createdAt.toISOString(),
    }));
    return makePage(items, counted?.total ?? 0, query);
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { settings } from '../db/schema/index.js';
import type { Setting } from '../settings/settings.service.js';
import type { AdminSettingDto } from './admin-content.contracts.js';
import { AuditService } from './audit.service.js';
import { SETTINGS } from './setting-registry.js';

type Row = typeof settings.$inferSelect;

@Injectable()
export class AdminSettingService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<AdminSettingDto[]> {
    const rows = await this.db.select().from(settings);
    return SETTINGS.map((setting) => this.present(setting, rows));
  }

  // The whole value, checked by the feature that uses it. Limits are read again within 30 seconds.
  async change(actorId: string, key: string, value: unknown): Promise<AdminSettingDto> {
    const setting = this.known(key);
    const parsed = setting.value.safeParse(value);
    if (!parsed.success) throw new AppError('common.validation_failed', { field: 'value' });
    const changes = { value: parsed.data, updatedBy: actorId, updatedAt: this.clock.now() };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(settings)
        .values({ key, ...changes })
        .onConflictDoUpdate({ target: settings.key, set: changes });
      await this.audit.record(tx, {
        actorId,
        action: 'setting.changed',
        entityType: 'setting',
        entityId: key,
        details: { to: parsed.data },
      });
    });
    return this.one(setting);
  }

  async reset(actorId: string, key: string): Promise<AdminSettingDto> {
    const setting = this.known(key);
    await this.db.transaction(async (tx) => {
      const removed = await tx
        .delete(settings)
        .where(eq(settings.key, key))
        .returning({ key: settings.key });
      if (removed.length === 0) return;
      await this.audit.record(tx, {
        actorId,
        action: 'setting.reset',
        entityType: 'setting',
        entityId: key,
        details: {},
      });
    });
    return this.one(setting);
  }

  private known(key: string): Setting<unknown> {
    const setting = SETTINGS.find((one) => one.key === key);
    if (!setting) throw new AppError('common.not_found');
    return setting;
  }

  private async one(setting: Setting<unknown>): Promise<AdminSettingDto> {
    return this.present(
      setting,
      await this.db.select().from(settings).where(eq(settings.key, setting.key)),
    );
  }

  // A stored value that is no longer valid is not used, so it is not shown either.
  private present({ key, value, fallback }: Setting<unknown>, rows: Row[]): AdminSettingDto {
    const row = rows.find((one) => one.key === key);
    const parsed = value.safeParse(row?.value);
    if (!row || !parsed.success) return { key, value: fallback, isDefault: true, updatedAt: null };
    return { key, value: parsed.data, isDefault: false, updatedAt: row.updatedAt.toISOString() };
  }
}

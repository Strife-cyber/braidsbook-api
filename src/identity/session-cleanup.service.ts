import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { lte } from 'drizzle-orm';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { loginSessions } from '../db/schema/index.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';

export const removeExpiredSessions = defineJob('session.remove-expired', z.object({}));
const EVERY_NIGHT = '30 2 * * *';

// An app that is never opened again leaves its session behind.
@Injectable()
export class SessionCleanup implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(removeExpiredSessions, () => this.run());
    this.jobs.repeat(removeExpiredSessions, EVERY_NIGHT);
  }

  private async run(): Promise<void> {
    await this.db.delete(loginSessions).where(lte(loginSessions.expiresAt, this.clock.now()));
  }
}

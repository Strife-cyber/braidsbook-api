import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss } from 'pg-boss';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';
import type { Tx } from '../db/tx.js';
import type { Job } from './job.js';

type Handler = (data: unknown) => Promise<void>;

// Jobs live in PostgreSQL (schema "pgboss", which pg-boss creates and upgrades itself), so they
// survive a restart and each runs on one API instance. A job may run twice: handlers check the
// current state first and do nothing when it no longer applies.
@Injectable()
export class JobService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly boss: PgBoss;
  private readonly handlers = new Map<string, Handler>();
  private readonly repeated = new Map<string, string>();
  private readonly logger = new Logger(JobService.name);
  private readonly isWorker: boolean;
  private started: Promise<unknown> | undefined;

  constructor(@Inject(ENV) env: Env) {
    this.isWorker = env.JOBS_WORKER;
    this.boss = new PgBoss({
      connectionString: env.DATABASE_URL,
      max: 4,
      supervise: this.isWorker,
      schedule: this.isWorker,
    });
    this.boss.on('error', (error) => this.logger.error('Job queue error', error));
  }

  // Called while the modules are built, before the workers start.
  handle<T>(job: Job<T>, handler: (data: T) => Promise<void>): void {
    this.handlers.set(job.name, (data) => handler(job.data.parse(data)));
  }

  // At fixed times (cron, UTC), once whatever the number of API instances.
  repeat(job: Job<object>, cron: string): void {
    this.repeated.set(job.name, cron);
  }

  // Saved with the caller's transaction: no booking without its job, no job without its booking.
  // With `once`, jobs of the same key planned within the same stretch of time are saved once.
  async schedule<T extends object>(
    tx: Tx,
    job: Job<T>,
    data: T,
    at: Date,
    once?: { key: string; seconds: number },
  ): Promise<void> {
    await this.start();
    await this.boss.send(job.name, data, {
      startAfter: at,
      db: fromDrizzle(tx, sql),
      ...(once && { singletonKey: once.key, singletonSeconds: once.seconds }),
    });
  }

  // Runs a job now, as a worker would.
  async run<T>(job: Job<T>, data: T): Promise<void> {
    const handler = this.handlers.get(job.name);
    if (!handler) throw new Error(`No handler for the job ${job.name}`);
    await handler(data);
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.isWorker) return;
    await this.start();
    for (const [name, cron] of this.repeated) await this.boss.schedule(name, cron, {});
    for (const [name, handler] of this.handlers) {
      await this.boss.work(name, { batchSize: 1 }, async (jobs) => {
        for (const job of jobs) await handler(job.data);
      });
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.started) await this.boss.stop({ graceful: true, timeout: 10_000 });
  }

  // An instance without workers connects only when it has a job to save.
  private start(): Promise<unknown> {
    this.started ??= this.open().catch((error: unknown) => {
      this.started = undefined;
      throw error;
    });
    return this.started;
  }

  private async open(): Promise<void> {
    await this.boss.start();
    for (const name of this.handlers.keys()) {
      await this.boss.createQueue(name, { retryLimit: 5, retryDelay: 30, retryBackoff: true });
    }
  }
}

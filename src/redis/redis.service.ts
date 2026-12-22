import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { createClient } from '@redis/client';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';

const COMMAND_TIMEOUT_MS = 500;

function connectTo(url: string) {
  return createClient({
    url,
    // Fail at once while disconnected: a request must never wait for Redis to come back.
    disableOfflineQueue: true,
    commandOptions: { timeout: COMMAND_TIMEOUT_MS, rejectInFlight: true },
    socket: { connectTimeout: 2000 },
  });
}

// Shared by every API instance, for data that may be lost: counters, presence, live events.
// PostgreSQL stays the only source of truth, so the API starts and works without Redis.
@Injectable()
export class RedisService implements OnModuleInit, OnApplicationShutdown {
  readonly client: ReturnType<typeof connectTo>;
  private readonly prefix: string;
  private readonly logger = new Logger(RedisService.name);
  private isDown = false;

  constructor(@Inject(ENV) env: Env) {
    this.client = connectTo(env.REDIS_URL);
    this.prefix = env.REDIS_KEY_PREFIX;
    this.client.on('error', (error: Error) => this.reportDown(error));
    this.client.on('ready', () => {
      this.isDown = false;
      this.logger.log('Redis is connected');
    });
  }

  // Connects in the background and keeps retrying by itself.
  onModuleInit(): void {
    this.client.connect().catch((error: Error) => this.reportDown(error));
  }

  onApplicationShutdown(): void {
    if (this.client.isOpen) this.client.destroy();
  }

  get isReady(): boolean {
    return this.client.isReady;
  }

  // Keeps environments (or test files) apart when they share one Redis.
  key(name: string): string {
    return `${this.prefix}:${name}`;
  }

  // One line per outage, not one per retry.
  private reportDown(error: Error): void {
    if (this.isDown) return;
    this.isDown = true;
    this.logger.warn(`Redis is unavailable: ${error.message || error.name}`);
  }
}

import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { Public } from '../auth/auth.decorators.js';
import { DB, type Db } from '../db/db.module.js';
import { NoRateLimit } from '../rate-limit/rate-limit.decorator.js';
import { RedisService } from '../redis/redis.service.js';

const componentStatus = z.enum(['up', 'down']).meta({ id: 'ComponentStatus' });

class HealthDto extends createZodDto(
  z.object({
    status: z.enum(['ok']).meta({ id: 'HealthStatus' }),
    database: componentStatus,
    redis: componentStatus,
  }),
) {}

@Public()
@NoRateLimit()
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly redis: RedisService,
  ) {}

  // Redis being down is reported but is not a failure: the API works without it.
  @Get()
  @ApiOkResponse({ type: HealthDto })
  async check(): Promise<HealthDto> {
    await this.db.execute(sql`select 1`);
    return { status: 'ok', database: 'up', redis: this.redis.isReady ? 'up' : 'down' };
  }
}

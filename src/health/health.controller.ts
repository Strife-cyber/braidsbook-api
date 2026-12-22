import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { Public } from '../auth/auth.decorators.js';
import { DB, type Db } from '../db/db.module.js';
import { RedisService } from '../redis/redis.service.js';

class HealthDto extends createZodDto(
  z.object({
    status: z.literal('ok'),
    database: z.literal('up'),
    redis: z.enum(['up', 'down']),
  }),
) {}

@Public()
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

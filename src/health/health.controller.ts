import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { Public } from '../auth/auth.decorators.js';
import { DB, type Db } from '../db/db.module.js';

class HealthDto extends createZodDto(
  z.object({ status: z.literal('ok'), database: z.literal('up') }),
) {}

@Public()
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  @ApiOkResponse({ type: HealthDto })
  async check(): Promise<HealthDto> {
    await this.db.execute(sql`select 1`);
    return { status: 'ok', database: 'up' };
  }
}

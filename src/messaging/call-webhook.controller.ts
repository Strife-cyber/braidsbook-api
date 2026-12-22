import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/auth.decorators.js';
import { AppError } from '../common/errors/app-error.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { CallService } from './call.service.js';
import { CallServer } from './call-server.js';

// Called by LiveKit, not by the app; the signature takes the place of a signed-in user.
@Public()
@ApiExcludeController()
@Controller('webhooks/livekit')
export class CallWebhookController {
  constructor(
    private readonly server: CallServer,
    private readonly calls: CallService,
  ) {}

  @Post()
  @HttpCode(204)
  @RateLimit('livekit_webhook')
  async receive(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ): Promise<void> {
    if (typeof body !== 'string') throw new AppError('auth.unauthenticated');
    await this.calls.follow(await this.server.readEvent(body, authorization));
  }
}

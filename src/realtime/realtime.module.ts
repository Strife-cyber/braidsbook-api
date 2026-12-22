import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LiveEvents } from './live-events.js';
import { RealtimeServer } from './realtime-server.service.js';

@Global()
@Module({
  imports: [AuthModule],
  providers: [LiveEvents, RealtimeServer],
  exports: [LiveEvents],
})
export class RealtimeModule {}

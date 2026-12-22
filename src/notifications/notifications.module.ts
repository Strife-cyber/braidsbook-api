import { Module } from '@nestjs/common';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';
import { DeviceService } from './device.service.js';
import { NotificationController } from './notification.controller.js';
import { NotificationService } from './notification.service.js';
import { NotificationReader } from './notification-reader.service.js';
import { ConsolePushSender, FirebasePushSender, PushSender } from './push-sender.js';

@Module({
  controllers: [NotificationController],
  providers: [
    NotificationService,
    NotificationReader,
    DeviceService,
    FirebasePushSender,
    ConsolePushSender,
    {
      provide: PushSender,
      inject: [ENV, FirebasePushSender, ConsolePushSender],
      useFactory: (env: Env, firebase: FirebasePushSender, console: ConsolePushSender) =>
        env.FIREBASE_SERVICE_ACCOUNT_PATH ? firebase : console,
    },
  ],
  exports: [NotificationService, DeviceService],
})
export class NotificationsModule {}

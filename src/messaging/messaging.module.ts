import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { CallController } from './call.controller.js';
import { CallService } from './call.service.js';
import { CallPush } from './call-push.service.js';
import { CallReader } from './call-reader.service.js';
import { CallServer } from './call-server.js';
import { CallWebhookController } from './call-webhook.controller.js';
import { ChatController } from './chat.controller.js';
import { ChatPush } from './chat-push.service.js';
import { ConversationReader } from './conversation-reader.service.js';
import { MessageService } from './message.service.js';
import { MessagePresenter } from './message-presenter.service.js';

@Module({
  imports: [FilesModule, NotificationsModule],
  controllers: [ChatController, CallController, CallWebhookController],
  providers: [
    CallPush,
    CallReader,
    CallServer,
    CallService,
    ChatPush,
    ConversationReader,
    MessagePresenter,
    MessageService,
  ],
})
export class MessagingModule {}

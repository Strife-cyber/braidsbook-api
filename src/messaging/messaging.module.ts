import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ChatController } from './chat.controller.js';
import { ChatPush } from './chat-push.service.js';
import { ConversationReader } from './conversation-reader.service.js';
import { MessageService } from './message.service.js';
import { MessagePresenter } from './message-presenter.service.js';

@Module({
  imports: [FilesModule, NotificationsModule],
  controllers: [ChatController],
  providers: [ChatPush, ConversationReader, MessagePresenter, MessageService],
})
export class MessagingModule {}

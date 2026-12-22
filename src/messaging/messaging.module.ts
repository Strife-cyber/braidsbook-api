import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { ChatController } from './chat.controller.js';
import { ConversationReader } from './conversation-reader.service.js';
import { MessageService } from './message.service.js';
import { MessagePresenter } from './message-presenter.service.js';

@Module({
  imports: [FilesModule],
  controllers: [ChatController],
  providers: [ConversationReader, MessagePresenter, MessageService],
})
export class MessagingModule {}

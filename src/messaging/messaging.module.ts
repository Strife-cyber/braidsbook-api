import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller.js';
import { ConversationReader } from './conversation-reader.service.js';
import { MessageService } from './message.service.js';

@Module({ controllers: [ChatController], providers: [ConversationReader, MessageService] })
export class MessagingModule {}

import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  ConversationDto,
  ConversationPageDto,
  ConversationParamsDto,
  ConversationQueryDto,
  MarkReadDto,
  MessageDto,
  MessagePageDto,
  MessageParamsDto,
  MessageQueryDto,
  SendMessageDto,
  UnreadDto,
} from './chat.contracts.js';
import { ConversationReader } from './conversation-reader.service.js';
import { MessageService } from './message.service.js';

@Roles('client', 'hairdresser', 'salon_owner')
@ApiTags('chat')
@Controller('chat')
export class ChatController {
  constructor(
    private readonly conversations: ConversationReader,
    private readonly messages: MessageService,
  ) {}

  @Get('conversations')
  @ZodSerializerDto(ConversationPageDto)
  @ApiOkResponse({ type: ConversationPageDto })
  list(@CurrentUser() user: CurrentUserData, @Query() query: ConversationQueryDto) {
    return this.conversations.list(user.userId, query);
  }

  @Get('unread')
  @ZodSerializerDto(UnreadDto)
  @ApiOkResponse({ type: UnreadDto })
  async unread(@CurrentUser() user: CurrentUserData): Promise<UnreadDto> {
    return { unreadCount: await this.conversations.unread(user.userId) };
  }

  @Get('conversations/:conversationId')
  @ZodSerializerDto(ConversationDto)
  @ApiOkResponse({ type: ConversationDto })
  one(@CurrentUser() user: CurrentUserData, @Param() params: ConversationParamsDto) {
    return this.conversations.one(user.userId, params.conversationId);
  }

  @Delete('conversations/:conversationId')
  @HttpCode(204)
  @ApiNoContentResponse()
  hide(@CurrentUser() user: CurrentUserData, @Param() params: ConversationParamsDto) {
    return this.messages.hide(user.userId, params.conversationId);
  }

  @Get('conversations/:conversationId/messages')
  @ZodSerializerDto(MessagePageDto)
  @ApiOkResponse({ type: MessagePageDto })
  read(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ConversationParamsDto,
    @Query() query: MessageQueryDto,
  ): Promise<MessagePageDto> {
    return this.messages.list(user.userId, params.conversationId, query);
  }

  @Post('conversations/:conversationId/messages')
  @ZodSerializerDto(MessageDto)
  @ApiCreatedResponse({ type: MessageDto })
  send(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ConversationParamsDto,
    @Body() input: SendMessageDto,
  ): Promise<MessageDto> {
    return this.messages.send(user.userId, params.conversationId, input.body);
  }

  @Put('conversations/:conversationId/read')
  @HttpCode(204)
  @ApiNoContentResponse()
  markRead(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ConversationParamsDto,
    @Body() input: MarkReadDto,
  ): Promise<void> {
    return this.messages.markRead(user.userId, params.conversationId, input.lastMessageId);
  }

  @Delete('messages/:messageId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(@CurrentUser() user: CurrentUserData, @Param() params: MessageParamsDto): Promise<void> {
    return this.messages.remove(user.userId, params.messageId);
  }
}

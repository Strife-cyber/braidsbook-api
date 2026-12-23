import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import {
  CallAccessDto,
  CallDto,
  CallPageDto,
  CallParamsDto,
  CallQueryDto,
  StartCallDto,
} from './call.contracts.js';
import { CallService } from './call.service.js';
import { CallReader } from './call-reader.service.js';
import { ConversationParamsDto } from './chat.contracts.js';

@Roles('client', 'hairdresser', 'salon_owner')
@ApiTags('calls')
@Controller('chat')
export class CallController {
  constructor(
    private readonly calls: CallService,
    private readonly reader: CallReader,
  ) {}

  @Get('conversations/:conversationId/calls')
  @ZodSerializerDto(CallPageDto)
  @ApiOkResponse({ type: CallPageDto })
  list(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ConversationParamsDto,
    @Query() query: CallQueryDto,
  ): Promise<CallPageDto> {
    return this.reader.list(user.userId, params.conversationId, query);
  }

  @Post('conversations/:conversationId/calls')
  @RateLimit('call')
  @ZodSerializerDto(CallAccessDto)
  @ApiCreatedResponse({ type: CallAccessDto })
  start(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ConversationParamsDto,
    @Body() input: StartCallDto,
  ): Promise<CallAccessDto> {
    return this.calls.start(user.userId, params.conversationId, input.kind);
  }

  @Get('calls/:callId')
  @ZodSerializerDto(CallDto)
  @ApiOkResponse({ type: CallDto })
  getById(@CurrentUser() user: CurrentUserData, @Param() params: CallParamsDto): Promise<CallDto> {
    return this.reader.one(user.userId, params.callId);
  }

  @Post('calls/:callId/answer')
  @HttpCode(200)
  @ZodSerializerDto(CallAccessDto)
  @ApiOkResponse({ type: CallAccessDto })
  answer(
    @CurrentUser() user: CurrentUserData,
    @Param() params: CallParamsDto,
  ): Promise<CallAccessDto> {
    return this.calls.answer(user.userId, params.callId);
  }

  @Post('calls/:callId/end')
  @HttpCode(204)
  @ApiNoContentResponse()
  end(@CurrentUser() user: CurrentUserData, @Param() params: CallParamsDto): Promise<void> {
    return this.calls.end(user.userId, params.callId);
  }
}

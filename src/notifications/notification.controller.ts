import { Body, Controller, Delete, Get, HttpCode, Param, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { DeviceService } from './device.service.js';
import {
  DeviceDto,
  DeviceParamsDto,
  NotificationPageDto,
  NotificationParamsDto,
  NotificationQueryDto,
  UnreadNotificationsDto,
} from './notification.contracts.js';
import { NotificationReader } from './notification-reader.service.js';

@Roles('client', 'hairdresser', 'salon_owner')
@ApiTags('notifications')
@Controller()
export class NotificationController {
  constructor(
    private readonly notifications: NotificationReader,
    private readonly devices: DeviceService,
  ) {}

  @Get('notifications')
  @ZodSerializerDto(NotificationPageDto)
  @ApiOkResponse({ type: NotificationPageDto })
  list(@CurrentUser() user: CurrentUserData, @Query() query: NotificationQueryDto) {
    return this.notifications.list(user.userId, user.language, query);
  }

  @Get('notifications/unread')
  @ZodSerializerDto(UnreadNotificationsDto)
  @ApiOkResponse({ type: UnreadNotificationsDto })
  async unreadCount(@CurrentUser() user: CurrentUserData): Promise<UnreadNotificationsDto> {
    return { unreadCount: await this.notifications.unread(user.userId) };
  }

  @Put('notifications/read')
  @HttpCode(204)
  @ApiNoContentResponse()
  markAllRead(@CurrentUser() user: CurrentUserData): Promise<void> {
    return this.notifications.markAllRead(user.userId);
  }

  @Put('notifications/:notificationId/read')
  @HttpCode(204)
  @ApiNoContentResponse()
  markRead(@CurrentUser() user: CurrentUserData, @Param() params: NotificationParamsDto) {
    return this.notifications.markRead(user.userId, params.notificationId);
  }

  @Delete('notifications')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeAll(@CurrentUser() user: CurrentUserData): Promise<void> {
    return this.notifications.removeAll(user.userId);
  }

  @Delete('notifications/:notificationId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(@CurrentUser() user: CurrentUserData, @Param() params: NotificationParamsDto) {
    return this.notifications.remove(user.userId, params.notificationId);
  }

  @Put('me/devices')
  @HttpCode(204)
  @ApiNoContentResponse()
  registerDevice(@CurrentUser() user: CurrentUserData, @Body() input: DeviceDto): Promise<void> {
    return this.devices.register(user.userId, input);
  }

  @Delete('me/devices/:deviceId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeDevice(
    @CurrentUser() user: CurrentUserData,
    @Param() params: DeviceParamsDto,
  ): Promise<void> {
    return this.devices.remove(user.userId, params.deviceId);
  }
}

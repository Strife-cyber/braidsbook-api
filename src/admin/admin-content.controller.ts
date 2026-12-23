import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { AdminAnnouncementService } from './admin-announcement.service.js';
import { AdminCategoryService } from './admin-category.service.js';
import {
  AdminAnnouncementDto,
  AdminAnnouncementPageDto,
  AdminSettingDto,
  AdminSettingListDto,
  AnnouncementParamsDto,
  CategoryNameDto,
  CategoryParamsDto,
  ChangeSettingDto,
  CreateAnnouncementDto,
  ListAnnouncementsDto,
  ProductCategoryDto,
  SettingParamsDto,
  UpdateAnnouncementDto,
} from './admin-content.contracts.js';
import { AdminSettingService } from './admin-setting.service.js';

@Roles('admin', 'super_admin')
@ApiTags('admin content')
@Controller('admin')
export class AdminContentController {
  constructor(
    private readonly announcements: AdminAnnouncementService,
    private readonly categories: AdminCategoryService,
    private readonly settings: AdminSettingService,
  ) {}

  @Get('announcements')
  @ZodSerializerDto(AdminAnnouncementPageDto)
  @ApiOkResponse({ type: AdminAnnouncementPageDto })
  listAnnouncements(@Query() query: ListAnnouncementsDto): Promise<AdminAnnouncementPageDto> {
    return this.announcements.list(query);
  }

  @Get('announcements/:announcementId')
  @ZodSerializerDto(AdminAnnouncementDto)
  @ApiOkResponse({ type: AdminAnnouncementDto })
  getAnnouncement(@Param() params: AnnouncementParamsDto): Promise<AdminAnnouncementDto> {
    return this.announcements.one(params.announcementId);
  }

  @Post('announcements')
  @ZodSerializerDto(AdminAnnouncementDto)
  @ApiCreatedResponse({ type: AdminAnnouncementDto })
  createAnnouncement(
    @CurrentUser() { userId }: CurrentUserData,
    @Body() body: CreateAnnouncementDto,
  ): Promise<AdminAnnouncementDto> {
    return this.announcements.create(userId, body);
  }

  @Put('announcements/:announcementId')
  @ZodSerializerDto(AdminAnnouncementDto)
  @ApiOkResponse({ type: AdminAnnouncementDto })
  changeAnnouncement(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() params: AnnouncementParamsDto,
    @Body() body: UpdateAnnouncementDto,
  ): Promise<AdminAnnouncementDto> {
    return this.announcements.update(userId, params.announcementId, body);
  }

  @Delete('announcements/:announcementId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeAnnouncement(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() params: AnnouncementParamsDto,
  ): Promise<void> {
    return this.announcements.remove(userId, params.announcementId);
  }

  @Get('settings')
  @ZodSerializerDto(AdminSettingListDto)
  @ApiOkResponse({ type: AdminSettingListDto })
  listSettings(): Promise<AdminSettingListDto> {
    return this.settings.list();
  }

  // Settings change how the app works for everyone, so only a super administrator touches them.
  @Roles('super_admin')
  @Put('settings/:key')
  @ZodSerializerDto(AdminSettingDto)
  @ApiOkResponse({ type: AdminSettingDto })
  changeSetting(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { key }: SettingParamsDto,
    @Body() { value }: ChangeSettingDto,
  ): Promise<AdminSettingDto> {
    return this.settings.change(userId, key, value);
  }

  // Back to the default value.
  @Roles('super_admin')
  @Delete('settings/:key')
  @ZodSerializerDto(AdminSettingDto)
  @ApiOkResponse({ type: AdminSettingDto })
  resetSetting(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { key }: SettingParamsDto,
  ): Promise<AdminSettingDto> {
    return this.settings.reset(userId, key);
  }

  @Post('product-categories')
  @ZodSerializerDto(ProductCategoryDto)
  @ApiCreatedResponse({ type: ProductCategoryDto })
  createCategory(
    @CurrentUser() { userId }: CurrentUserData,
    @Body() { name }: CategoryNameDto,
  ): Promise<ProductCategoryDto> {
    return this.categories.create(userId, name);
  }

  @Put('product-categories/:categoryId')
  @ZodSerializerDto(ProductCategoryDto)
  @ApiOkResponse({ type: ProductCategoryDto })
  renameCategory(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { categoryId }: CategoryParamsDto,
    @Body() { name }: CategoryNameDto,
  ): Promise<ProductCategoryDto> {
    return this.categories.rename(userId, categoryId, name);
  }

  @Delete('product-categories/:categoryId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeCategory(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { categoryId }: CategoryParamsDto,
  ): Promise<void> {
    return this.categories.remove(userId, categoryId);
  }
}

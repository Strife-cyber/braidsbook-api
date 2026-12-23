import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  AdminHairstyleDto,
  AdminHairstylePageDto,
  CreateHairstyleDto,
  HairstyleParamsDto,
  ListAdminHairstylesDto,
  UpdateHairstyleDto,
} from './admin-hairstyle.contracts.js';
import { AdminHairstyleService } from './admin-hairstyle.service.js';

@Roles('admin', 'super_admin')
@ApiTags('admin hairstyles')
@Controller('admin/hairstyles')
export class AdminHairstyleController {
  constructor(private readonly hairstyles: AdminHairstyleService) {}

  @Get()
  @ZodSerializerDto(AdminHairstylePageDto)
  @ApiOkResponse({ type: AdminHairstylePageDto })
  list(@Query() query: ListAdminHairstylesDto): Promise<AdminHairstylePageDto> {
    return this.hairstyles.list(query);
  }

  @Get(':hairstyleId')
  @ZodSerializerDto(AdminHairstyleDto)
  @ApiOkResponse({ type: AdminHairstyleDto })
  getById(@Param() { hairstyleId }: HairstyleParamsDto): Promise<AdminHairstyleDto> {
    return this.hairstyles.one(hairstyleId);
  }

  @Post()
  @ZodSerializerDto(AdminHairstyleDto)
  @ApiCreatedResponse({ type: AdminHairstyleDto })
  create(
    @CurrentUser() { userId }: CurrentUserData,
    @Body() body: CreateHairstyleDto,
  ): Promise<AdminHairstyleDto> {
    return this.hairstyles.create(userId, body);
  }

  @Put(':hairstyleId')
  @ZodSerializerDto(AdminHairstyleDto)
  @ApiOkResponse({ type: AdminHairstyleDto })
  update(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { hairstyleId }: HairstyleParamsDto,
    @Body() body: UpdateHairstyleDto,
  ): Promise<AdminHairstyleDto> {
    return this.hairstyles.update(userId, hairstyleId, body);
  }

  @Delete(':hairstyleId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { hairstyleId }: HairstyleParamsDto,
  ): Promise<void> {
    return this.hairstyles.remove(userId, hairstyleId);
  }
}

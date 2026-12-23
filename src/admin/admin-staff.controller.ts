import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  AdministratorDto,
  AdministratorPageDto,
  AdministratorParamsDto,
  CreateStaffDto,
  GrantAdminDto,
  ListAdministratorsDto,
} from './admin-staff.contracts.js';
import { AdminStaffService } from './admin-staff.service.js';

@Roles('super_admin')
@ApiTags('admin staff')
@Controller('admin/administrators')
export class AdminStaffController {
  constructor(private readonly staff: AdminStaffService) {}

  @Get()
  @ZodSerializerDto(AdministratorPageDto)
  @ApiOkResponse({ type: AdministratorPageDto })
  list(@Query() query: ListAdministratorsDto): Promise<AdministratorPageDto> {
    return this.staff.list(query);
  }

  @Post()
  @ZodSerializerDto(AdministratorDto)
  @ApiOkResponse({ type: AdministratorDto })
  create(
    @CurrentUser() actor: CurrentUserData,
    @Body() body: CreateStaffDto,
  ): Promise<AdministratorDto> {
    return this.staff.create(actor, body);
  }

  @Put(':userId')
  @ZodSerializerDto(AdministratorDto)
  @ApiOkResponse({ type: AdministratorDto })
  grant(
    @CurrentUser() actor: CurrentUserData,
    @Param() { userId }: AdministratorParamsDto,
    @Body() { level }: GrantAdminDto,
  ): Promise<AdministratorDto> {
    return this.staff.grant(actor, userId, level);
  }

  @Delete(':userId')
  @HttpCode(204)
  revoke(
    @CurrentUser() actor: CurrentUserData,
    @Param() { userId }: AdministratorParamsDto,
  ): Promise<void> {
    return this.staff.revoke(actor, userId);
  }
}

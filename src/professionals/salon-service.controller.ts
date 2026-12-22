import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { AddServiceDto, ChangeServiceDto, ServiceImagesDto } from './my-service.contracts.js';
import { SalonParamsDto } from './salon.contracts.js';
import {
  ManagedServiceDto,
  ManagedServiceListDto,
  SalonServiceParamsDto,
  SalonServiceStaffParamsDto,
  SalonStaffParamsDto,
  ServiceStaffDto,
  ServiceTermsDto,
  StaffServicesDto,
} from './salon-service.contracts.js';
import { SalonServiceService } from './salon-service.service.js';
import { SalonServiceStaffService } from './salon-service-staff.service.js';

@Roles('salon_owner')
@ApiTags('salon services')
@Controller('salons/:salonId')
export class SalonServiceController {
  constructor(
    private readonly services: SalonServiceService,
    private readonly staff: SalonServiceStaffService,
  ) {}

  @Roles('hairdresser', 'salon_owner')
  @Get('services/manage')
  @ZodSerializerDto(ManagedServiceListDto)
  @ApiOkResponse({ type: ManagedServiceListDto })
  list(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
  ): Promise<ManagedServiceListDto> {
    return this.services.list(user.userId, salonId);
  }

  @Post('services')
  @ZodSerializerDto(ManagedServiceDto)
  @ApiCreatedResponse({ type: ManagedServiceDto })
  add(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Body() input: AddServiceDto,
  ): Promise<ManagedServiceDto> {
    return this.services.add(user.userId, salonId, input);
  }

  @Put('services/:serviceId')
  @ZodSerializerDto(ManagedServiceDto)
  @ApiOkResponse({ type: ManagedServiceDto })
  change(
    @CurrentUser() user: CurrentUserData,
    @Param() target: SalonServiceParamsDto,
    @Body() input: ChangeServiceDto,
  ): Promise<ManagedServiceDto> {
    return this.services.change(user.userId, target, input);
  }

  @Put('services/:serviceId/images')
  @ZodSerializerDto(ManagedServiceDto)
  @ApiOkResponse({ type: ManagedServiceDto })
  setImages(
    @CurrentUser() user: CurrentUserData,
    @Param() target: SalonServiceParamsDto,
    @Body() input: ServiceImagesDto,
  ): Promise<ManagedServiceDto> {
    return this.services.setPictures(user.userId, target, input.fileIds);
  }

  @Delete('services/:serviceId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param() target: SalonServiceParamsDto,
  ): Promise<void> {
    return this.services.remove(user.userId, target);
  }

  @Put('services/:serviceId/hairdressers')
  @ZodSerializerDto(ManagedServiceDto)
  @ApiOkResponse({ type: ManagedServiceDto })
  setHairdressers(
    @CurrentUser() user: CurrentUserData,
    @Param() target: SalonServiceParamsDto,
    @Body() input: ServiceStaffDto,
  ): Promise<ManagedServiceDto> {
    return this.staff.setHairdressers(user.userId, target, input.hairdresserIds);
  }

  @Put('services/:serviceId/hairdressers/:hairdresserId')
  @ZodSerializerDto(ManagedServiceDto)
  @ApiOkResponse({ type: ManagedServiceDto })
  setTerms(
    @CurrentUser() user: CurrentUserData,
    @Param() target: SalonServiceStaffParamsDto,
    @Body() input: ServiceTermsDto,
  ): Promise<ManagedServiceDto> {
    return this.staff.setTerms(user.userId, target, input);
  }

  @Put('hairdressers/:hairdresserId/services')
  @ZodSerializerDto(ManagedServiceListDto)
  @ApiOkResponse({ type: ManagedServiceListDto })
  setServices(
    @CurrentUser() user: CurrentUserData,
    @Param() target: SalonStaffParamsDto,
    @Body() input: StaffServicesDto,
  ): Promise<ManagedServiceListDto> {
    return this.staff.setServices(user.userId, target, input.serviceIds);
  }
}

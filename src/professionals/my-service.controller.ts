import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  AddServiceDto,
  ChangeServiceDto,
  MyServiceDto,
  MyServiceListDto,
  ServiceImagesDto,
  ServiceParamsDto,
} from './my-service.contracts.js';
import { MyServiceService } from './my-service.service.js';
import { ServicePictureService } from './service-picture.service.js';

@Roles('hairdresser')
@ApiTags('my services')
@Controller('me/services')
export class MyServiceController {
  constructor(
    private readonly services: MyServiceService,
    private readonly pictures: ServicePictureService,
  ) {}

  @Get()
  @ZodSerializerDto(MyServiceListDto)
  @ApiOkResponse({ type: MyServiceListDto })
  list(@CurrentUser() user: CurrentUserData): Promise<MyServiceListDto> {
    return this.services.list(user.userId);
  }

  @Post()
  @ZodSerializerDto(MyServiceDto)
  @ApiCreatedResponse({ type: MyServiceDto })
  add(@CurrentUser() user: CurrentUserData, @Body() input: AddServiceDto): Promise<MyServiceDto> {
    return this.services.add(user.userId, input);
  }

  @Put(':serviceId')
  @ZodSerializerDto(MyServiceDto)
  @ApiOkResponse({ type: MyServiceDto })
  change(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ServiceParamsDto,
    @Body() input: ChangeServiceDto,
  ): Promise<MyServiceDto> {
    return this.services.change(user.userId, params.serviceId, input);
  }

  @Put(':serviceId/images')
  @ZodSerializerDto(MyServiceDto)
  @ApiOkResponse({ type: MyServiceDto })
  setImages(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ServiceParamsDto,
    @Body() input: ServiceImagesDto,
  ): Promise<MyServiceDto> {
    return this.pictures.set(user.userId, params.serviceId, input.fileIds);
  }

  @Delete(':serviceId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(@CurrentUser() user: CurrentUserData, @Param() params: ServiceParamsDto): Promise<void> {
    return this.services.remove(user.userId, params.serviceId);
  }
}

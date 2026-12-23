import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public, Roles } from '../auth/auth.decorators.js';
import { FileIdDto } from '../files/file.contracts.js';
import {
  GalleryItemDto,
  GalleryPageDto,
  GalleryQueryDto,
  HairdresserMediaParamsDto,
  SalonMediaParamsDto,
} from './gallery.contracts.js';
import { GalleryService } from './gallery.service.js';
import { HairdresserParamsDto } from './hairdresser.contracts.js';
import { SalonParamsDto } from './salon.contracts.js';

@ApiTags('galleries')
@Controller()
export class GalleryController {
  constructor(private readonly gallery: GalleryService) {}

  @Public()
  @Get('hairdressers/:hairdresserId/gallery')
  @ZodSerializerDto(GalleryPageDto)
  @ApiOkResponse({ type: GalleryPageDto })
  ofHairdresser(@Param() params: HairdresserParamsDto, @Query() query: GalleryQueryDto) {
    return this.gallery.ofHairdresser(params.hairdresserId, query);
  }

  @Roles('hairdresser')
  @Post('me/gallery')
  @ZodSerializerDto(GalleryItemDto)
  @ApiCreatedResponse({ type: GalleryItemDto })
  addToMine(
    @CurrentUser() user: CurrentUserData,
    @Body() input: FileIdDto,
  ): Promise<GalleryItemDto> {
    return this.gallery.add(user.userId, input.fileId);
  }

  @Roles('hairdresser')
  @Delete('hairdressers/:hairdresserId/gallery/:mediaId')
  @HttpCode(204)
  @ApiNoContentResponse()
  deleteFromHairdresser(
    @CurrentUser() user: CurrentUserData,
    @Param() params: HairdresserMediaParamsDto,
  ): Promise<void> {
    return this.gallery.deleteFromHairdresser(user.userId, params.hairdresserId, params.mediaId);
  }

  @Public()
  @Get('salons/:salonId/gallery')
  @ZodSerializerDto(GalleryPageDto)
  @ApiOkResponse({ type: GalleryPageDto })
  ofSalon(@Param() params: SalonParamsDto, @Query() query: GalleryQueryDto) {
    return this.gallery.ofSalon(params.salonId, query);
  }

  @Roles('hairdresser', 'salon_owner')
  @Post('salons/:salonId/gallery')
  @ZodSerializerDto(GalleryItemDto)
  @ApiCreatedResponse({ type: GalleryItemDto })
  addToSalon(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonParamsDto,
    @Body() input: FileIdDto,
  ): Promise<GalleryItemDto> {
    return this.gallery.addToSalon(user.userId, params.salonId, input.fileId);
  }

  @Roles('salon_owner')
  @Delete('salons/:salonId/gallery/:mediaId')
  @HttpCode(204)
  @ApiNoContentResponse()
  deleteFromSalon(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonMediaParamsDto,
  ): Promise<void> {
    return this.gallery.deleteFromSalon(user.userId, params.salonId, params.mediaId);
  }
}

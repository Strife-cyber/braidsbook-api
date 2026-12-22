import { Controller, Delete, Get, HttpCode, Param, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { FavoritesQueryDto } from './favorite.contracts.js';
import { FavoriteService } from './favorite.service.js';
import { HairdresserPageDto, HairdresserParamsDto } from './hairdresser.contracts.js';

@Roles('client')
@ApiTags('favorites')
@Controller('me/favorites')
export class FavoriteController {
  constructor(private readonly favorites: FavoriteService) {}

  @Get()
  @ZodSerializerDto(HairdresserPageDto)
  @ApiOkResponse({ type: HairdresserPageDto })
  list(
    @CurrentUser() user: CurrentUserData,
    @Query() query: FavoritesQueryDto,
  ): Promise<HairdresserPageDto> {
    return this.favorites.list(user.userId, query);
  }

  @Put(':hairdresserId')
  @HttpCode(204)
  @ApiNoContentResponse()
  add(@CurrentUser() user: CurrentUserData, @Param() params: HairdresserParamsDto): Promise<void> {
    return this.favorites.add(user.userId, params.hairdresserId);
  }

  @Delete(':hairdresserId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param() params: HairdresserParamsDto,
  ): Promise<void> {
    return this.favorites.remove(user.userId, params.hairdresserId);
  }
}

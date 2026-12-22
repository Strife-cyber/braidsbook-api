import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { HomeDto, SaveHomeDto } from './home.contracts.js';
import { HomeService } from './home.service.js';

@Roles('client')
@ApiTags('geography')
@Controller('me/home')
export class HomeController {
  constructor(private readonly homes: HomeService) {}

  @Get()
  @ZodSerializerDto(HomeDto)
  @ApiOkResponse({ type: HomeDto })
  read(@CurrentUser() user: CurrentUserData): Promise<HomeDto> {
    return this.homes.of(user.userId);
  }

  @Put()
  @ZodSerializerDto(HomeDto)
  @ApiOkResponse({ type: HomeDto })
  save(@CurrentUser() user: CurrentUserData, @Body() input: SaveHomeDto): Promise<HomeDto> {
    return this.homes.save(user.userId, input);
  }
}

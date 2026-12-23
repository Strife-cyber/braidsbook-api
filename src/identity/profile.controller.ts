import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { ProfileDto, UpdateProfileDto } from './profile.contracts.js';
import { ProfileService } from './profile.service.js';

@Roles('client', 'hairdresser', 'salon_owner', 'admin', 'super_admin')
@ApiTags('my profile')
@Controller('me/profile')
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  @ZodSerializerDto(ProfileDto)
  @ApiOkResponse({ type: ProfileDto })
  read(@CurrentUser() user: CurrentUserData): Promise<ProfileDto> {
    return this.profiles.of(user.userId);
  }

  @Put()
  @ZodSerializerDto(ProfileDto)
  @ApiOkResponse({ type: ProfileDto })
  update(
    @CurrentUser() user: CurrentUserData,
    @Body() input: UpdateProfileDto,
  ): Promise<ProfileDto> {
    return this.profiles.update(user.userId, input);
  }
}

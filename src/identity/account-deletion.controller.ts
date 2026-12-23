import { Body, Controller, Delete, Get, HttpCode } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { DeleteAccountDto, DeletionCheckDto } from './account-deletion.contracts.js';
import { AccountDeletionService } from './account-deletion.service.js';

@ApiTags('my profile')
@Controller('users/me')
export class AccountDeletionController {
  constructor(private readonly deletion: AccountDeletionService) {}

  @Get('deletion-check')
  @ZodSerializerDto(DeletionCheckDto)
  @ApiOkResponse({ type: DeletionCheckDto })
  deletionCheck(@CurrentUser() user: CurrentUserData): Promise<DeletionCheckDto> {
    return this.deletion.check(user.userId);
  }

  @Delete()
  @RateLimit('login')
  @HttpCode(204)
  @ApiNoContentResponse()
  deleteAccount(
    @CurrentUser() user: CurrentUserData,
    @Body() body: DeleteAccountDto,
  ): Promise<void> {
    return this.deletion.delete(user.userId, body);
  }
}

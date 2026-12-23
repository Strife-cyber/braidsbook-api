import { Body, Controller, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { StartUploadDto, UploadDto } from './file.contracts.js';
import { FileService } from './file.service.js';

@ApiTags('files')
@Controller('files')
export class FileController {
  constructor(private readonly files: FileService) {}

  @Roles('client', 'hairdresser', 'salon_owner', 'admin', 'super_admin')
  @RateLimit('upload')
  @Post('uploads')
  @ZodSerializerDto(UploadDto)
  @ApiCreatedResponse({ type: UploadDto })
  startUpload(
    @CurrentUser() user: CurrentUserData,
    @Body() input: StartUploadDto,
  ): Promise<UploadDto> {
    return this.files.start(user.userId, input);
  }
}

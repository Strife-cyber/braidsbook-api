import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import { AnnouncementListDto } from './announcement.contracts.js';
import { AnnouncementService } from './announcement.service.js';

@Public()
@ApiTags('announcements')
@Controller('announcements')
export class AnnouncementController {
  constructor(private readonly announcements: AnnouncementService) {}

  @Get()
  @ZodSerializerDto(AnnouncementListDto)
  @ApiOkResponse({ type: AnnouncementListDto })
  list(): Promise<AnnouncementListDto> {
    return this.announcements.listActive();
  }
}

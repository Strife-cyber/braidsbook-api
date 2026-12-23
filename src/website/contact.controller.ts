import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { ContactDto } from './contact.contracts.js';
import { ContactService } from './contact.service.js';

@Public()
@ApiTags('website')
@Controller('contact')
export class ContactController {
  constructor(private readonly contact: ContactService) {}

  @RateLimit('contact')
  @Post()
  @HttpCode(204)
  @ApiNoContentResponse()
  sendContactMessage(@Body() body: ContactDto): Promise<void> {
    return this.contact.receive(body);
  }
}

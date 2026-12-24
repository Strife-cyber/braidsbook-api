import { Controller, Get, Header, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { Public } from '../auth/auth.decorators.js';
import { languageOfRequest } from '../common/i18n/request-language.js';
import { JOIN_PATH, joinPage } from './join-page.js';

// A page for people, not for the apps.
@ApiExcludeController()
@Public()
@Controller(JOIN_PATH)
export class JoinPageController {
  @Get()
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('vary', 'accept-language')
  show(@Req() request: FastifyRequest): string {
    return joinPage(languageOfRequest(request));
  }
}

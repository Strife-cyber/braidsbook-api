import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { AuthResponseDto } from './login.contracts.js';
import {
  RegisterClientDto,
  RegisterHairdresserDto,
  RegisterSalonOwnerDto,
} from './registration.contracts.js';
import { RegistrationService } from './registration.service.js';

@Public()
@RateLimit('register')
@ApiTags('auth')
@Controller('auth/register')
export class RegistrationController {
  constructor(private readonly registration: RegistrationService) {}

  @Post('client')
  @HttpCode(201)
  @ZodSerializerDto(AuthResponseDto)
  @ApiCreatedResponse({ type: AuthResponseDto })
  registerClient(@Body() body: RegisterClientDto): Promise<AuthResponseDto> {
    return this.registration.registerClient(body);
  }

  @Post('hairdresser')
  @HttpCode(201)
  @ZodSerializerDto(AuthResponseDto)
  @ApiCreatedResponse({ type: AuthResponseDto })
  registerHairdresser(@Body() body: RegisterHairdresserDto): Promise<AuthResponseDto> {
    return this.registration.registerHairdresser(body);
  }

  @Post('salon-owner')
  @HttpCode(201)
  @ZodSerializerDto(AuthResponseDto)
  @ApiCreatedResponse({ type: AuthResponseDto })
  registerSalonOwner(@Body() body: RegisterSalonOwnerDto): Promise<AuthResponseDto> {
    return this.registration.registerSalonOwner(body);
  }
}

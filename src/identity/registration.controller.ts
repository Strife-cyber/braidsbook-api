import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import {
  RegisterClientDto,
  RegisterHairdresserDto,
  RegisterSalonOwnerDto,
  RegistrationResponseDto,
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
  @ZodSerializerDto(RegistrationResponseDto)
  @ApiCreatedResponse({ type: RegistrationResponseDto })
  client(@Body() body: RegisterClientDto): Promise<RegistrationResponseDto> {
    return this.registration.registerClient(body);
  }

  @Post('hairdresser')
  @HttpCode(201)
  @ZodSerializerDto(RegistrationResponseDto)
  @ApiCreatedResponse({ type: RegistrationResponseDto })
  hairdresser(@Body() body: RegisterHairdresserDto): Promise<RegistrationResponseDto> {
    return this.registration.registerHairdresser(body);
  }

  @Post('salon-owner')
  @HttpCode(201)
  @ZodSerializerDto(RegistrationResponseDto)
  @ApiCreatedResponse({ type: RegistrationResponseDto })
  salonOwner(@Body() body: RegisterSalonOwnerDto): Promise<RegistrationResponseDto> {
    return this.registration.registerSalonOwner(body);
  }
}

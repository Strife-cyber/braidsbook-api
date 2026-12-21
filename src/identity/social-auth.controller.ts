import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { AuthResponseDto } from './login.contracts.js';
import {
  SocialLoginDto,
  SocialRegisterClientDto,
  SocialRegisterHairdresserDto,
  SocialRegisterSalonOwnerDto,
} from './social.contracts.js';
import { SocialAuthService } from './social-auth.service.js';

@Public()
@ApiTags('auth')
@Controller('auth/social')
export class SocialAuthController {
  constructor(private readonly social: SocialAuthService) {}

  @Post()
  @RateLimit('login')
  @HttpCode(200)
  @ZodSerializerDto(AuthResponseDto)
  @ApiOkResponse({ type: AuthResponseDto })
  login(@Body() body: SocialLoginDto): Promise<AuthResponseDto> {
    return this.social.login(body.idToken);
  }

  @Post('register/client')
  @RateLimit('register')
  @HttpCode(201)
  @ZodSerializerDto(AuthResponseDto)
  @ApiCreatedResponse({ type: AuthResponseDto })
  client(@Body() body: SocialRegisterClientDto): Promise<AuthResponseDto> {
    return this.social.registerClient(body);
  }

  @Post('register/hairdresser')
  @RateLimit('register')
  @HttpCode(201)
  @ZodSerializerDto(AuthResponseDto)
  @ApiCreatedResponse({ type: AuthResponseDto })
  hairdresser(@Body() body: SocialRegisterHairdresserDto): Promise<AuthResponseDto> {
    return this.social.registerHairdresser(body);
  }

  @Post('register/salon-owner')
  @RateLimit('register')
  @HttpCode(201)
  @ZodSerializerDto(AuthResponseDto)
  @ApiCreatedResponse({ type: AuthResponseDto })
  salonOwner(@Body() body: SocialRegisterSalonOwnerDto): Promise<AuthResponseDto> {
    return this.social.registerSalonOwner(body);
  }
}

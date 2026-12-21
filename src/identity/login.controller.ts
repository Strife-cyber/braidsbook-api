import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { AuthResponseDto, LoginDto } from './login.contracts.js';
import { LoginService } from './login.service.js';
import { RefreshService } from './refresh.service.js';
import { RefreshDto } from './session.contracts.js';

@Public()
@RateLimit('login')
@ApiTags('auth')
@Controller('auth')
export class LoginController {
  constructor(
    private readonly loginService: LoginService,
    private readonly refreshService: RefreshService,
  ) {}

  @Post('login')
  @HttpCode(200)
  @ZodSerializerDto(AuthResponseDto)
  @ApiOkResponse({ type: AuthResponseDto })
  login(@Body() body: LoginDto): Promise<AuthResponseDto> {
    return this.loginService.login(body);
  }

  @Post('refresh')
  @HttpCode(200)
  @ZodSerializerDto(AuthResponseDto)
  @ApiOkResponse({ type: AuthResponseDto })
  refresh(@Body() body: RefreshDto): Promise<AuthResponseDto> {
    return this.refreshService.refresh(body.refreshToken);
  }

  @Public(false)
  @Post('logout')
  @HttpCode(204)
  @ApiNoContentResponse()
  logout(@CurrentUser() user: CurrentUserData, @Body() body: RefreshDto): Promise<void> {
    return this.refreshService.logout(user.userId, body.refreshToken);
  }
}

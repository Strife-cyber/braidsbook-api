import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { ProductDto, ProductPageDto, ProductParamsDto } from '../shop/product.contracts.js';
import { ProductReader } from '../shop/product-reader.service.js';
import {
  AdminSalonDto,
  AdminSalonPageDto,
  AdminSalonParamsDto,
  AdminUserDetailDto,
  AdminUserPageDto,
  AuditPageDto,
  ListAdminProductsDto,
  ListAdminSalonsDto,
  ListAuditDto,
  ListUsersDto,
  ProductStatusDto,
  ReasonDto,
  SalonStatusDto,
  SuspendUserDto,
  UserParamsDto,
} from './admin-moderation.contracts.js';
import { AdminProductService } from './admin-product.service.js';
import { AdminSalonService } from './admin-salon.service.js';
import { AdminUserService } from './admin-user.service.js';
import { AuditService } from './audit.service.js';

@Roles('admin', 'super_admin')
@ApiTags('admin moderation')
@Controller('admin')
export class AdminModerationController {
  constructor(
    private readonly users: AdminUserService,
    private readonly salons: AdminSalonService,
    private readonly products: AdminProductService,
    private readonly productReader: ProductReader,
    private readonly audit: AuditService,
  ) {}

  @Get('users')
  @ZodSerializerDto(AdminUserPageDto)
  @ApiOkResponse({ type: AdminUserPageDto })
  listUsers(@Query() query: ListUsersDto): Promise<AdminUserPageDto> {
    return this.users.list(query);
  }

  @Get('users/:userId')
  @ZodSerializerDto(AdminUserDetailDto)
  @ApiOkResponse({ type: AdminUserDetailDto })
  getUser(@Param() { userId }: UserParamsDto): Promise<AdminUserDetailDto> {
    return this.users.one(userId);
  }

  @Post('users/:userId/suspend')
  @HttpCode(200)
  @ZodSerializerDto(AdminUserDetailDto)
  @ApiOkResponse({ type: AdminUserDetailDto })
  suspendUser(
    @CurrentUser() actor: CurrentUserData,
    @Param() { userId }: UserParamsDto,
    @Body() body: SuspendUserDto,
  ): Promise<AdminUserDetailDto> {
    return this.users.suspend(actor, userId, body);
  }

  @Post('users/:userId/block')
  @HttpCode(200)
  @ZodSerializerDto(AdminUserDetailDto)
  @ApiOkResponse({ type: AdminUserDetailDto })
  blockUser(
    @CurrentUser() actor: CurrentUserData,
    @Param() { userId }: UserParamsDto,
    @Body() { reason }: ReasonDto,
  ): Promise<AdminUserDetailDto> {
    return this.users.block(actor, userId, reason);
  }

  @Post('users/:userId/reactivate')
  @HttpCode(200)
  @ZodSerializerDto(AdminUserDetailDto)
  @ApiOkResponse({ type: AdminUserDetailDto })
  reactivateUser(
    @CurrentUser() actor: CurrentUserData,
    @Param() { userId }: UserParamsDto,
  ): Promise<AdminUserDetailDto> {
    return this.users.reactivate(actor, userId);
  }

  @Get('salons')
  @ZodSerializerDto(AdminSalonPageDto)
  @ApiOkResponse({ type: AdminSalonPageDto })
  listSalons(@Query() query: ListAdminSalonsDto): Promise<AdminSalonPageDto> {
    return this.salons.list(query);
  }

  @Put('salons/:salonId/status')
  @ZodSerializerDto(AdminSalonDto)
  @ApiOkResponse({ type: AdminSalonDto })
  setSalonStatus(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { salonId }: AdminSalonParamsDto,
    @Body() body: SalonStatusDto,
  ): Promise<AdminSalonDto> {
    return this.salons.setStatus(userId, salonId, body);
  }

  @Get('products')
  @ZodSerializerDto(ProductPageDto)
  @ApiOkResponse({ type: ProductPageDto })
  listProducts(@Query() query: ListAdminProductsDto): Promise<ProductPageDto> {
    return this.productReader.all(query);
  }

  @Put('products/:productId/status')
  @ZodSerializerDto(ProductDto)
  @ApiOkResponse({ type: ProductDto })
  setProductStatus(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
    @Body() body: ProductStatusDto,
  ): Promise<ProductDto> {
    return this.products.setStatus(userId, productId, body);
  }

  @Get('audit')
  @ZodSerializerDto(AuditPageDto)
  @ApiOkResponse({ type: AuditPageDto })
  listAudit(@Query() query: ListAuditDto): Promise<AuditPageDto> {
    return this.audit.list(query);
  }
}

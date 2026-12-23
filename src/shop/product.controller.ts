import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public, Roles } from '../auth/auth.decorators.js';
import { MyProductService } from './my-product.service.js';
import {
  CreateProductDto,
  ListMyProductsDto,
  ListProductsDto,
  ProductCategoryListDto,
  ProductDto,
  ProductPageDto,
  ProductParamsDto,
  UpdateProductDto,
} from './product.contracts.js';
import { ProductReader } from './product-reader.service.js';

// Everyone may sell; the service only touches the caller's own products.
@Roles('client', 'hairdresser', 'salon_owner')
@ApiTags('products')
@Controller('products')
export class ProductController {
  constructor(
    private readonly reader: ProductReader,
    private readonly mine: MyProductService,
  ) {}

  @Public()
  @Get()
  @ZodSerializerDto(ProductPageDto)
  @ApiOkResponse({ type: ProductPageDto })
  list(@Query() query: ListProductsDto): Promise<ProductPageDto> {
    return this.reader.list(query);
  }

  @Public()
  @Get('categories')
  @ZodSerializerDto(ProductCategoryListDto)
  @ApiOkResponse({ type: ProductCategoryListDto })
  categories(): Promise<ProductCategoryListDto> {
    return this.reader.categories();
  }

  @Get('my-products')
  @ZodSerializerDto(ProductPageDto)
  @ApiOkResponse({ type: ProductPageDto })
  listMine(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ListMyProductsDto,
  ): Promise<ProductPageDto> {
    return this.reader.ofSeller(user.userId, query);
  }

  @Public()
  @Get(':productId')
  @ZodSerializerDto(ProductDto)
  @ApiOkResponse({ type: ProductDto })
  getById(@Param() { productId }: ProductParamsDto): Promise<ProductDto> {
    return this.reader.visible(productId);
  }

  @Post()
  @ZodSerializerDto(ProductDto)
  @ApiCreatedResponse({ type: ProductDto })
  create(
    @CurrentUser() user: CurrentUserData,
    @Body() body: CreateProductDto,
  ): Promise<ProductDto> {
    return this.mine.create(user.userId, body);
  }

  @Put(':productId')
  @ZodSerializerDto(ProductDto)
  @ApiOkResponse({ type: ProductDto })
  update(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
    @Body() body: UpdateProductDto,
  ): Promise<ProductDto> {
    return this.mine.update(user.userId, productId, body);
  }

  @Post(':productId/archive')
  @HttpCode(200)
  @ZodSerializerDto(ProductDto)
  @ApiOkResponse({ type: ProductDto })
  archive(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
  ): Promise<ProductDto> {
    return this.mine.setStatus(user.userId, productId, 'archived');
  }

  @Post(':productId/restore')
  @HttpCode(200)
  @ZodSerializerDto(ProductDto)
  @ApiOkResponse({ type: ProductDto })
  restore(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
  ): Promise<ProductDto> {
    return this.mine.setStatus(user.userId, productId, 'active');
  }

  @Delete(':productId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
  ): Promise<void> {
    return this.mine.remove(user.userId, productId);
  }
}

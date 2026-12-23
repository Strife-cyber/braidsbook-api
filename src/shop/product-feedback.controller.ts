import { Body, Controller, Delete, Get, HttpCode, Param, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public, Roles } from '../auth/auth.decorators.js';
import { ProductPageDto, ProductParamsDto } from './product.contracts.js';
import { ProductFavoriteService } from './product-favorite.service.js';
import {
  ProductReviewDto,
  ProductReviewPageDto,
  ShopPageQueryDto,
  WriteProductReviewDto,
} from './product-review.contracts.js';
import { ProductReviewService } from './product-review.service.js';

// What clients save and think of products.
@Roles('client')
@ApiTags('products')
@Controller('products')
export class ProductFeedbackController {
  constructor(
    private readonly favorites: ProductFavoriteService,
    private readonly reviews: ProductReviewService,
  ) {}

  @Get('me/favorites')
  @ZodSerializerDto(ProductPageDto)
  @ApiOkResponse({ type: ProductPageDto })
  listFavorites(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ShopPageQueryDto,
  ): Promise<ProductPageDto> {
    return this.favorites.list(user.userId, query);
  }

  @Put(':productId/favorite')
  @HttpCode(204)
  @ApiNoContentResponse()
  addFavorite(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
  ): Promise<void> {
    return this.favorites.add(user.userId, productId);
  }

  @Delete(':productId/favorite')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeFavorite(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
  ): Promise<void> {
    return this.favorites.remove(user.userId, productId);
  }

  @Public()
  @Get(':productId/reviews')
  @ZodSerializerDto(ProductReviewPageDto)
  @ApiOkResponse({ type: ProductReviewPageDto })
  listReviews(
    @Param() { productId }: ProductParamsDto,
    @Query() query: ShopPageQueryDto,
  ): Promise<ProductReviewPageDto> {
    return this.reviews.list(productId, query);
  }

  @Get(':productId/reviews/me')
  @ZodSerializerDto(ProductReviewDto)
  @ApiOkResponse({ type: ProductReviewDto })
  myReview(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
  ): Promise<ProductReviewDto> {
    return this.reviews.mine(user.userId, productId);
  }

  @Put(':productId/reviews/me')
  @ZodSerializerDto(ProductReviewDto)
  @ApiOkResponse({ type: ProductReviewDto })
  writeReview(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
    @Body() body: WriteProductReviewDto,
  ): Promise<ProductReviewDto> {
    return this.reviews.write(user.userId, productId, body);
  }

  @Delete(':productId/reviews/me')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeReview(
    @CurrentUser() user: CurrentUserData,
    @Param() { productId }: ProductParamsDto,
  ): Promise<void> {
    return this.reviews.remove(user.userId, productId);
  }
}

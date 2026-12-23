import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { AdminArticleService } from './admin-article.service.js';
import { AdminCityService } from './admin-city.service.js';
import {
  AdminArticleDto,
  AdminArticlePageDto,
  AdminCityDto,
  AdminCityListDto,
  ArticleParamsDto,
  CityParamsDto,
  ListAdminArticlesDto,
  SaveArticleDto,
  SaveCityDto,
} from './admin-website.contracts.js';

@Roles('admin', 'super_admin')
@ApiTags('admin website')
@Controller('admin')
export class AdminWebsiteController {
  constructor(
    private readonly cities: AdminCityService,
    private readonly articles: AdminArticleService,
  ) {}

  @Get('cities')
  @ZodSerializerDto(AdminCityListDto)
  @ApiOkResponse({ type: AdminCityListDto })
  listCities(): Promise<AdminCityListDto> {
    return this.cities.list();
  }

  @Post('cities')
  @ZodSerializerDto(AdminCityDto)
  @ApiCreatedResponse({ type: AdminCityDto })
  createCity(
    @CurrentUser() { userId }: CurrentUserData,
    @Body() body: SaveCityDto,
  ): Promise<AdminCityDto> {
    return this.cities.create(userId, body);
  }

  @Put('cities/:cityId')
  @ZodSerializerDto(AdminCityDto)
  @ApiOkResponse({ type: AdminCityDto })
  changeCity(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { cityId }: CityParamsDto,
    @Body() body: SaveCityDto,
  ): Promise<AdminCityDto> {
    return this.cities.update(userId, cityId, body);
  }

  @Delete('cities/:cityId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeCity(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { cityId }: CityParamsDto,
  ): Promise<void> {
    return this.cities.remove(userId, cityId);
  }

  @Get('articles')
  @ZodSerializerDto(AdminArticlePageDto)
  @ApiOkResponse({ type: AdminArticlePageDto })
  listArticles(@Query() query: ListAdminArticlesDto): Promise<AdminArticlePageDto> {
    return this.articles.list(query);
  }

  @Get('articles/:articleId')
  @ZodSerializerDto(AdminArticleDto)
  @ApiOkResponse({ type: AdminArticleDto })
  getArticle(@Param() { articleId }: ArticleParamsDto): Promise<AdminArticleDto> {
    return this.articles.one(articleId);
  }

  @Post('articles')
  @ZodSerializerDto(AdminArticleDto)
  @ApiCreatedResponse({ type: AdminArticleDto })
  createArticle(
    @CurrentUser() { userId }: CurrentUserData,
    @Body() body: SaveArticleDto,
  ): Promise<AdminArticleDto> {
    return this.articles.create(userId, body);
  }

  @Put('articles/:articleId')
  @ZodSerializerDto(AdminArticleDto)
  @ApiOkResponse({ type: AdminArticleDto })
  changeArticle(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { articleId }: ArticleParamsDto,
    @Body() body: SaveArticleDto,
  ): Promise<AdminArticleDto> {
    return this.articles.update(userId, articleId, body);
  }

  @Delete('articles/:articleId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeArticle(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { articleId }: ArticleParamsDto,
  ): Promise<void> {
    return this.articles.remove(userId, articleId);
  }
}

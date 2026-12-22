import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import {
  ArticleDto,
  ArticlePageDto,
  ArticleSlugDto,
  ListArticlesDto,
} from './article.contracts.js';
import { ArticleService } from './article.service.js';
import { CityDto, CityListDto, CitySlugDto, ListCitiesDto } from './city.contracts.js';
import { CityService } from './city.service.js';

@Public()
@ApiTags('website')
@Controller()
export class WebsiteController {
  constructor(
    private readonly cities: CityService,
    private readonly articles: ArticleService,
  ) {}

  @Get('cities')
  @ZodSerializerDto(CityListDto)
  @ApiOkResponse({ type: CityListDto })
  listCities(@Query() { countryCode }: ListCitiesDto): Promise<CityListDto> {
    return this.cities.list(countryCode);
  }

  @Get('cities/:slug')
  @ZodSerializerDto(CityDto)
  @ApiOkResponse({ type: CityDto })
  city(@Param() { slug }: CitySlugDto): Promise<CityDto> {
    return this.cities.one(slug);
  }

  @Get('articles')
  @ZodSerializerDto(ArticlePageDto)
  @ApiOkResponse({ type: ArticlePageDto })
  listArticles(@Query() query: ListArticlesDto): Promise<ArticlePageDto> {
    return this.articles.list(query);
  }

  @Get('articles/:slug')
  @ZodSerializerDto(ArticleDto)
  @ApiOkResponse({ type: ArticleDto })
  article(@Param() { slug }: ArticleSlugDto): Promise<ArticleDto> {
    return this.articles.one(slug);
  }
}

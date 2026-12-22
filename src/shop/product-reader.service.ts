import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, inArray, lte, or, type SQL, sql } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { moneySchema } from '../common/money/money.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  files,
  productCategories,
  productImages,
  products,
  roles,
  salons,
  userProfiles,
  users,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import type {
  ListMyProductsDto,
  ListProductsDto,
  ProductCategoryListDto,
  ProductDto,
  ProductPageDto,
} from './product.contracts.js';
import {
  avatar,
  averageRating,
  isOnSale,
  isSellersSalon,
  logo,
  reviewCount,
  sellerColumns,
} from './product.queries.js';

const NEWEST = [desc(products.createdAt), desc(products.id)];
const ORDERS: Record<ListProductsDto['sort'], SQL[]> = {
  newest: NEWEST,
  cheapest: [asc(products.price), ...NEWEST],
  priciest: [desc(products.price), ...NEWEST],
  rating: [sql`${averageRating} DESC NULLS LAST`, ...NEWEST],
};

type Row = Awaited<ReturnType<ProductReader['rows']>>[number];

@Injectable()
export class ProductReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
  ) {}

  categories(): Promise<ProductCategoryListDto> {
    return this.db.select().from(productCategories).orderBy(asc(productCategories.name));
  }

  list(query: ListProductsDto): Promise<ProductPageDto> {
    const { search, categoryId, sellerId, countryCode, minPrice, maxPrice } = query;
    const where = and(
      isOnSale(this.clock.now()),
      search
        ? or(contains(products.name, search), contains(products.description, search))
        : undefined,
      categoryId === undefined ? undefined : eq(products.categoryId, categoryId),
      sellerId ? eq(products.sellerId, sellerId) : undefined,
      countryCode ? eq(userProfiles.countryCode, countryCode) : undefined,
      minPrice === undefined ? undefined : gte(products.price, minPrice),
      maxPrice === undefined ? undefined : lte(products.price, maxPrice),
    );
    return this.page(where, ORDERS[query.sort], query);
  }

  // For administrators.
  all(query: ListMyProductsDto & { search?: string | undefined }): Promise<ProductPageDto> {
    const where = and(
      query.search ? contains(products.name, query.search) : undefined,
      query.status ? eq(products.status, query.status) : undefined,
    );
    return this.page(where, NEWEST, query);
  }

  ofSeller(sellerId: string, query: ListMyProductsDto): Promise<ProductPageDto> {
    const where = and(
      eq(products.sellerId, sellerId),
      query.status ? eq(products.status, query.status) : undefined,
    );
    return this.page(where, NEWEST, query);
  }

  // Those on sale among `ids`, a list or a subquery.
  onSale(where: SQL, query: PaginationQuery): Promise<ProductPageDto> {
    return this.page(and(where, isOnSale(this.clock.now())), NEWEST, query);
  }

  async visible(productId: string): Promise<ProductDto> {
    return this.first(and(eq(products.id, productId), isOnSale(this.clock.now())));
  }

  // Also while it is archived or blocked. Callers check first that it is theirs.
  one(productId: string): Promise<ProductDto> {
    return this.first(eq(products.id, productId));
  }

  rows(db: Db | Tx = this.db) {
    return db
      .select({
        id: products.id,
        name: products.name,
        description: products.description,
        price: products.price,
        currency: countries.currencyCode,
        stockQuantity: products.stockQuantity,
        status: products.status,
        category: { id: productCategories.id, name: productCategories.name },
        seller: sellerColumns,
        average: averageRating,
        reviews: reviewCount,
        createdAt: products.createdAt,
      })
      .from(products)
      .innerJoin(productCategories, eq(productCategories.id, products.categoryId))
      .innerJoin(users, eq(users.id, products.sellerId))
      .innerJoin(roles, eq(roles.id, users.roleId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .innerJoin(countries, eq(countries.code, userProfiles.countryCode))
      .leftJoin(avatar, eq(avatar.id, userProfiles.avatarFileId))
      .leftJoin(salons, isSellersSalon)
      .leftJoin(logo, eq(logo.id, salons.logoFileId));
  }

  async imagesOf(productIds: string[]): Promise<Map<string, ProductDto['images']>> {
    const images = new Map<string, ProductDto['images']>();
    if (productIds.length === 0) return images;
    const rows = await this.db
      .select({ productId: productImages.productId, id: files.id, storageKey: files.storageKey })
      .from(productImages)
      .innerJoin(files, eq(files.id, productImages.fileId))
      .where(inArray(productImages.productId, productIds))
      .orderBy(asc(productImages.productId), asc(productImages.position));
    for (const { productId, id, storageKey } of rows) {
      const image = { id, url: this.fileUrls.publicUrl(storageKey) };
      images.set(productId, [...(images.get(productId) ?? []), image]);
    }
    return images;
  }

  private async first(where: SQL | undefined): Promise<ProductDto> {
    const [product] = await this.present(await this.rows().where(where));
    if (!product) throw new AppError('common.not_found');
    return product;
  }

  private async page(
    where: SQL | undefined,
    order: SQL[],
    query: PaginationQuery,
  ): Promise<ProductPageDto> {
    const [rows, [counted]] = await Promise.all([
      this.rows()
        .where(where)
        .orderBy(...order)
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(this.rows().where(where).as('matches')),
    ]);
    return makePage(await this.present(rows), counted?.total ?? 0, query);
  }

  private async present(rows: Row[]): Promise<ProductDto[]> {
    const images = await this.imagesOf(rows.map((row) => row.id));
    return rows.map(({ price, currency, seller, average, reviews, createdAt, ...row }) => {
      const { avatarKey, ...person } = seller;
      return {
        ...row,
        price: { amount: price, currency: moneySchema.shape.currency.parse(currency) },
        images: images.get(row.id) ?? [],
        seller: { ...person, avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey) },
        rating: { average, count: reviews },
        createdAt: createdAt.toISOString(),
      };
    });
  }
}

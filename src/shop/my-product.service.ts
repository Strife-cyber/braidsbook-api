import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  orderItems,
  productCategories,
  productImages,
  products,
  userProfiles,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import type { CreateProductDto, ProductDto, UpdateProductDto } from './product.contracts.js';
import { ProductReader } from './product-reader.service.js';

// What a seller does with their own products; someone else's are "not found".
@Injectable()
export class MyProductService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly files: FileService,
    private readonly reader: ProductReader,
  ) {}

  async create(sellerId: string, input: CreateProductDto): Promise<ProductDto> {
    const { price, imageFileIds, ...fields } = input;
    const pictures = [...new Set(imageFileIds)];
    await this.files.requireUploaded(sellerId, pictures, ['image']);
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      await this.check(tx, sellerId, input);
      const createdAt = this.clock.now();
      await tx.insert(products).values({ ...fields, id, sellerId, price: price.amount, createdAt });
      await this.addPictures(tx, id, pictures);
    });
    return this.reader.one(id);
  }

  async update(sellerId: string, productId: string, input: UpdateProductDto): Promise<ProductDto> {
    const { price, imageFileIds, ...fields } = input;
    await this.db.transaction(async (tx) => {
      await this.lock(tx, sellerId, productId);
      await this.check(tx, sellerId, input);
      const changes = { ...fields, ...(price && { price: price.amount }) };
      if (Object.values(changes).some((value) => value !== undefined)) {
        await tx.update(products).set(changes).where(eq(products.id, productId));
      }
      if (imageFileIds) await this.setPictures(tx, sellerId, productId, imageFileIds);
    });
    return this.reader.one(productId);
  }

  // An administrator's block stays until they lift it.
  async setStatus(
    sellerId: string,
    productId: string,
    status: 'active' | 'archived',
  ): Promise<ProductDto> {
    await this.db.transaction(async (tx) => {
      const current = await this.lock(tx, sellerId, productId);
      if (current.status === 'blocked') throw new AppError('product.blocked');
      await tx.update(products).set({ status }).where(eq(products.id, productId));
    });
    return this.reader.one(productId);
  }

  // An ordered product stays in the orders, so it can only be archived.
  async remove(sellerId: string, productId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, sellerId, productId);
      const ordered = await tx
        .select({ id: orderItems.orderId })
        .from(orderItems)
        .where(eq(orderItems.productId, productId))
        .limit(1);
      if (ordered.length > 0) throw new AppError('product.already_ordered');
      const pictures = await this.picturesOf(tx, productId);
      await tx.delete(products).where(eq(products.id, productId));
      await this.files.release(tx, pictures);
    });
  }

  private async lock(tx: Tx, sellerId: string, productId: string) {
    const [product] = await tx
      .select({ status: products.status })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.sellerId, sellerId)))
      .for('update');
    if (!product) throw new AppError('common.not_found');
    return product;
  }

  // Prices are stored without a currency: it is the one of the seller's country.
  private async check(
    tx: Tx,
    sellerId: string,
    { price, categoryId }: Pick<UpdateProductDto, 'price' | 'categoryId'>,
  ): Promise<void> {
    if (price) {
      const [country] = await tx
        .select({ currency: countries.currencyCode })
        .from(userProfiles)
        .innerJoin(countries, eq(countries.code, userProfiles.countryCode))
        .where(eq(userProfiles.userId, sellerId));
      if (country?.currency !== price.currency) {
        throw new AppError('registration.currency_mismatch');
      }
    }
    if (categoryId === undefined) return;
    const known = await tx
      .select({ id: productCategories.id })
      .from(productCategories)
      .where(eq(productCategories.id, categoryId));
    if (known.length === 0) throw new AppError('product.unknown_category');
  }

  private async setPictures(tx: Tx, sellerId: string, productId: string, fileIds: string[]) {
    const wanted = [...new Set(fileIds)];
    const current = await this.picturesOf(tx, productId);
    const added = wanted.filter((id) => !current.includes(id));
    await this.files.requireUploaded(sellerId, added, ['image']);
    await tx.delete(productImages).where(eq(productImages.productId, productId));
    await this.addPictures(tx, productId, wanted);
    await this.files.release(
      tx,
      current.filter((id) => !wanted.includes(id)),
    );
  }

  private async addPictures(tx: Tx, productId: string, fileIds: string[]): Promise<void> {
    if (fileIds.length === 0) return;
    await tx
      .insert(productImages)
      .values(fileIds.map((fileId, position) => ({ productId, position, fileId })));
  }

  private async picturesOf(tx: Tx, productId: string): Promise<string[]> {
    const rows = await tx
      .select({ fileId: productImages.fileId })
      .from(productImages)
      .where(eq(productImages.productId, productId))
      .orderBy(asc(productImages.position));
    return rows.map((row) => row.fileId);
  }
}

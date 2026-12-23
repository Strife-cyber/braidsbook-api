import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneyFrom, moneySchema } from '../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { imageSchema, ratingSchema } from '../common/shared.contracts.js';
import { productStatus } from '../db/schema/index.js';

export const productStatusSchema = z.enum(productStatus.enumValues).meta({ id: 'ProductStatus' });

const minorUnits = z.coerce.number().int().min(0);

export const listProductsSchema = paginationQuerySchema
  .extend({
    search: z.string().trim().max(100).optional(),
    categoryId: z.coerce.number().int().optional(),
    sellerId: z.uuid().optional(),
    // Where the seller lives, which also sets the currency.
    countryCode: z
      .string()
      .length(2)
      .transform((value) => value.toUpperCase())
      .optional(),
    minPrice: minorUnits.optional(),
    maxPrice: minorUnits.optional(),
    sort: z
      .enum(['newest', 'cheapest', 'priciest', 'rating'])
      .meta({ id: 'ProductSort' })
      .default('newest'),
  })
  .refine(
    ({ countryCode, minPrice, maxPrice, sort }) =>
      countryCode !== undefined ||
      (minPrice === undefined &&
        maxPrice === undefined &&
        sort !== 'cheapest' &&
        sort !== 'priciest'),
    { path: ['countryCode'], message: 'prices are only compared within one country' },
  );

export const productCategorySchema = z
  .object({ id: z.number().int(), name: z.string() })
  .meta({ id: 'ProductCategoryDto' });

export const sellerSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(['client', 'hairdresser', 'salon']).meta({ id: 'SellerType' }),
    name: z.string(),
    avatarUrl: z.string().nullable(),
    salonId: z.uuid().nullable(),
  })
  .meta({ id: 'SellerDto' });

export const productSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    price: moneySchema,
    stockQuantity: z.number().int(),
    status: productStatusSchema,
    category: productCategorySchema,
    // The first one is the main picture.
    images: z.array(imageSchema),
    seller: sellerSchema,
    rating: ratingSchema,
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ProductDto' });

const productFields = z.object({
  name: z.string().trim().min(2).max(255),
  description: z.string().trim().max(5000),
  price: moneyFrom(1),
  categoryId: z.number().int().min(0).max(32_767),
  stockQuantity: z.number().int().min(0).max(1_000_000),
  // The whole list, in order: pictures left out are removed.
  imageFileIds: z.array(z.uuid()).max(10),
});

export class ListProductsDto extends createZodDto(listProductsSchema) {}
export class ListMyProductsDto extends createZodDto(
  paginationQuerySchema.extend({ status: productStatusSchema.optional() }),
) {}
export class ProductParamsDto extends createZodDto(z.object({ productId: z.uuid() })) {}
export class CreateProductDto extends createZodDto(
  productFields.extend({
    description: productFields.shape.description.default(''),
    imageFileIds: productFields.shape.imageFileIds.default([]),
  }),
) {}
export class UpdateProductDto extends createZodDto(productFields.partial()) {}
export class ProductDto extends createZodDto(productSchema) {}
export class ProductPageDto extends createZodDto(pageSchema(productSchema)) {}
export class ProductCategoryListDto extends createZodDto(z.array(productCategorySchema)) {}

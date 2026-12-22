import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { fulfillment, orderStatus } from '../db/schema/index.js';
import { placeInputSchema, placeSchema } from '../geography/place.contracts.js';
import { sellerSchema } from './product.contracts.js';

const orderItemSchema = z.object({
  productId: z.uuid(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  quantity: z.number().int(),
  unitPrice: moneySchema,
  total: moneySchema,
});

export const orderSchema = z.object({
  id: z.uuid(),
  status: z.enum(orderStatus.enumValues),
  fulfillment: z.enum(fulfillment.enumValues),
  deliveryPlace: placeSchema.nullable(),
  note: z.string(),
  items: z.array(orderItemSchema),
  total: moneySchema,
  // Phones are shared once the seller has confirmed.
  buyer: z.object({
    id: z.uuid(),
    firstName: z.string(),
    lastName: z.string(),
    avatarUrl: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  seller: sellerSchema.extend({ phone: z.string().nullable() }),
  createdAt: z.iso.datetime(),
});

export const createOrderSchema = z
  .object({
    items: z
      .array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(999) }))
      .min(1)
      .max(50)
      .refine((items) => new Set(items.map((item) => item.productId)).size === items.length, {
        message: 'each product appears once',
      }),
    fulfillment: z.enum(fulfillment.enumValues),
    deliveryPlace: placeInputSchema.optional(),
    note: z.string().trim().max(1000).default(''),
  })
  .refine((order) => (order.fulfillment === 'delivery') === (order.deliveryPlace !== undefined), {
    path: ['deliveryPlace'],
    message: 'a delivery has a place, a pickup has none',
  });

export type Order = z.infer<typeof orderSchema>;
export class CreateOrderDto extends createZodDto(createOrderSchema) {}
export class ListOrdersDto extends createZodDto(
  paginationQuerySchema.extend({ status: z.enum(orderStatus.enumValues).optional() }),
) {}
export class OrderParamsDto extends createZodDto(z.object({ orderId: z.uuid() })) {}
export class CancelOrderDto extends createZodDto(
  z.object({ reason: z.string().trim().max(500).default('') }),
) {}
export class OrderDto extends createZodDto(orderSchema) {}
export class OrderPageDto extends createZodDto(pageSchema(orderSchema)) {}

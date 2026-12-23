import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { contactPersonSchema } from '../common/shared.contracts.js';
import { fulfillment, orderStatus } from '../db/schema/index.js';
import { placeInputSchema, placeSchema } from '../geography/place.contracts.js';
import { sellerSchema } from './product.contracts.js';

const statusSchema = z.enum(orderStatus.enumValues).meta({ id: 'OrderStatus' });
const fulfillmentSchema = z.enum(fulfillment.enumValues).meta({ id: 'Fulfillment' });

const orderItemSchema = z
  .object({
    productId: z.uuid(),
    name: z.string(),
    imageUrl: z.string().nullable(),
    quantity: z.number().int(),
    unitPrice: moneySchema,
    total: moneySchema,
  })
  .meta({ id: 'OrderItemDto' });

export const orderSchema = z
  .object({
    id: z.uuid(),
    status: statusSchema,
    fulfillment: fulfillmentSchema,
    deliveryPlace: placeSchema.nullable(),
    note: z.string(),
    items: z.array(orderItemSchema),
    total: moneySchema,
    // Phones are shared once the seller has confirmed.
    buyer: contactPersonSchema,
    seller: sellerSchema.extend({ phone: z.string().nullable() }).meta({ id: 'OrderSellerDto' }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'OrderDto' });

export const createOrderSchema = z
  .object({
    items: z
      .array(
        z
          .object({ productId: z.uuid(), quantity: z.number().int().min(1).max(999) })
          .meta({ id: 'OrderItemInputDto' }),
      )
      .min(1)
      .max(50)
      .refine((items) => new Set(items.map((item) => item.productId)).size === items.length, {
        message: 'each product appears once',
      }),
    fulfillment: fulfillmentSchema,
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
  paginationQuerySchema.extend({ status: statusSchema.optional() }),
) {}
export class OrderParamsDto extends createZodDto(z.object({ orderId: z.uuid() })) {}
export class CancelOrderDto extends createZodDto(
  z.object({ reason: z.string().trim().max(500).default('') }),
) {}
export class OrderDto extends createZodDto(orderSchema) {}
export class OrderPageDto extends createZodDto(pageSchema(orderSchema)) {}

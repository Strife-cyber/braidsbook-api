import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneyFrom } from '../common/money/money.js';
import { hairstyleTypeSchema, imageSchema } from '../common/shared.contracts.js';
import { offeredServiceSchema } from './hairdresser.contracts.js';

export const serviceTerms = {
  price: moneyFrom(0),
  durationMinutes: z.number().int().min(5).max(1440),
};

const ownHairstyleSchema = z
  .object({
    name: z.string().trim().min(1).max(150),
    description: z.string().trim().max(2000).default(''),
    type: hairstyleTypeSchema.default('other'),
  })
  .meta({ id: 'OwnHairstyleDto' });

// A hairstyle of the catalogue, or one of their own.
export const addServiceFields = {
  ...serviceTerms,
  hairstyleId: z.uuid().optional(),
  hairstyle: ownHairstyleSchema.optional(),
};
export const isOneHairstyle = (body: { hairstyleId?: unknown; hairstyle?: unknown }) =>
  Boolean(body.hairstyleId) !== Boolean(body.hairstyle);
export const oneHairstyle = {
  path: ['hairstyleId'],
  message: 'give either hairstyleId or hairstyle',
};
export const addServiceSchema = z.object(addServiceFields).refine(isOneHairstyle, oneHairstyle);

export const myServiceSchema = offeredServiceSchema
  .extend({
    description: z.string(),
    type: hairstyleTypeSchema,
    isOfficial: z.boolean(),
    images: z.array(imageSchema),
  })
  .meta({ id: 'MyServiceDto' });

export class AddServiceDto extends createZodDto(addServiceSchema) {}
export class ChangeServiceDto extends createZodDto(
  z.object({ ...serviceTerms, hairstyle: ownHairstyleSchema.optional() }),
) {}
export class ServiceImagesDto extends createZodDto(
  z.object({ fileIds: z.array(z.uuid()).max(5) }),
) {}
export class MyServiceDto extends createZodDto(myServiceSchema) {}
export class MyServiceListDto extends createZodDto(z.array(myServiceSchema)) {}
export class ServiceParamsDto extends createZodDto(z.object({ serviceId: z.uuid() })) {}

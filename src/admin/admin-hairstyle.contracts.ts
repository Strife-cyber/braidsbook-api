import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { hairstyleSchema, listHairstylesSchema } from '../catalogue/hairstyle.contracts.js';
import { pageSchema } from '../common/pagination/pagination.js';
import { hairstyleType } from '../db/schema/index.js';

const total = z.number().int();

export const adminHairstyleSchema = hairstyleSchema.extend({
  images: z.array(z.object({ id: z.uuid(), url: z.string() })),
  // False: made by a professional, for their own services.
  isOfficial: z.boolean(),
  createdBy: z.object({ id: z.uuid(), firstName: z.string(), lastName: z.string() }),
  // Services of hairdressers and salons that offer it, and bookings ever made of it.
  services: total,
  reservations: total,
});

const fields = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2000),
  type: z.enum(hairstyleType.enumValues),
  // The whole list: pictures left out are removed.
  imageFileIds: z.array(z.uuid()).max(10),
});

export class ListAdminHairstylesDto extends createZodDto(
  listHairstylesSchema.extend({ official: z.stringbool().optional() }),
) {}
export class CreateHairstyleDto extends createZodDto(
  fields.extend({
    description: fields.shape.description.default(''),
    imageFileIds: fields.shape.imageFileIds.default([]),
  }),
) {}
export class UpdateHairstyleDto extends createZodDto(fields.partial()) {}
export class HairstyleParamsDto extends createZodDto(z.object({ hairstyleId: z.uuid() })) {}
export class AdminHairstyleDto extends createZodDto(adminHairstyleSchema) {}
export class AdminHairstylePageDto extends createZodDto(pageSchema(adminHairstyleSchema)) {}

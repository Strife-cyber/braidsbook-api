import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { placeInputSchema, placeSchema } from './place.contracts.js';

export class PlaceInputDto extends createZodDto(placeInputSchema) {}

// Null until the client gives an address.
export const homeSchema = z.object({ place: placeSchema.nullable() });
export class HomeDto extends createZodDto(homeSchema) {}

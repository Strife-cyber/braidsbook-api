import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';

export const countryListSchema = z.array(
  z
    .object({
      code: z.string().length(2),
      dialCode: z.string(),
      currency: moneySchema.shape.currency,
    })
    .meta({ id: 'CountryDto' }),
);

export class CountryListDto extends createZodDto(countryListSchema) {}

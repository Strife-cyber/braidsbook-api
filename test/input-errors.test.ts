import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { dayHoursSchema } from '../src/availability/hours.contracts.js';
import { moneyFrom } from '../src/common/money/money.js';

const errors = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).error?.issues.map(({ path, code }) => `${path.join('.')}: ${code}`);

describe('input errors', () => {
  it('reports a wrong amount and a wrong currency together', () => {
    const found = errors(moneyFrom(0), { amount: -1, currency: 'XXX' });
    expect(found).toEqual(expect.arrayContaining(['amount: too_small', 'currency: invalid_value']));
    expect(errors(moneyFrom(0), { amount: 0, currency: 'CAD' })).toBeUndefined();
    expect(errors(moneyFrom(0), null)).toEqual([': invalid_type']);
  });

  it('reports a malformed time and a missing time together', () => {
    expect(errors(dayHoursSchema, [{ startTime: '9:00' }])).toEqual(
      expect.arrayContaining(['0.startTime: invalid_format', '0.endTime: invalid_type']),
    );
    expect(errors(dayHoursSchema, [{ startTime: '12:00', endTime: '10:00' }])).toEqual([
      '0.endTime: custom',
    ]);
    expect(errors(dayHoursSchema, [{ startTime: '09:00', endTime: '10:00' }])).toBeUndefined();
  });
});

import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ERROR_CODES, type ErrorCode } from './error-codes.js';

const fieldProblemSchema = z
  .object({ field: z.string(), code: z.string(), message: z.string() })
  .meta({ id: 'FieldProblemDto' });

// What every failed request answers. Match on `code`; the texts are in the user's language.
export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string(),
  code: z.enum(Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]).meta({ id: 'ErrorCode' }),
  instance: z.string(),
  requestId: z.string(),
  // Only when the input is refused.
  errors: z.array(fieldProblemSchema).optional(),
});

export class ProblemDto extends createZodDto(problemSchema) {}
export type FieldProblem = z.infer<typeof fieldProblemSchema>;
export type Problem = z.infer<typeof problemSchema>;

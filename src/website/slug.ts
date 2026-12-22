import { z } from 'zod';

// The part of a web address that names a page: small letters, digits and single dashes.
export const slugSchema = z
  .string()
  .trim()
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'small letters, digits and dashes');
export const slugParamsSchema = z.object({ slug: z.string().max(120) });

import type { z } from 'zod';

export type Job<T> = { name: string; data: z.ZodType<T> };

// The name is also the pg-boss queue; the schema checks what comes back from the database.
export const defineJob = <T>(name: string, data: z.ZodType<T>): Job<T> => ({ name, data });

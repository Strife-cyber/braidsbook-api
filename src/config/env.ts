import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().url(),
    JWT_SECRET: z.string().min(32),
    // Path to the Firebase service-account JSON; needed for social sign-in and push.
    FIREBASE_SERVICE_ACCOUNT_PATH: z.string().min(1).optional(),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.FIREBASE_SERVICE_ACCOUNT_PATH, {
    path: ['FIREBASE_SERVICE_ACCOUNT_PATH'],
    message: 'Required in production',
  });

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().url(),
    JWT_SECRET: z.string().min(32),
    // Path to the Firebase service-account JSON; needed for social sign-in and push.
    FIREBASE_SERVICE_ACCOUNT_PATH: z.string().min(1).optional(),
    // SMTP (IONOS). Without SMTP_HOST, mails are printed to the console outside production.
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(465),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
    MAIL_FROM: z.string().min(3).optional(),
    // Shared counters and live events between API instances.
    REDIS_URL: z.url({ protocol: /^rediss?$/ }).default('redis://localhost:6379'),
    REDIS_KEY_PREFIX: z.string().min(1).default('braidsbook'),
    // False: this process saves jobs but runs none (tests, or a separate worker process).
    JOBS_WORKER: z.stringbool().default(true),
    // Where public pictures are read from (S3 bucket or CDN); storage keys are appended to it.
    FILES_PUBLIC_URL: z.url().default('http://localhost:9000/braidsbook'),
  })
  .refine(
    (env) => env.NODE_ENV !== 'production' || !env.FILES_PUBLIC_URL.startsWith('http://localhost'),
    { path: ['FILES_PUBLIC_URL'], message: 'Required in production' },
  )
  .refine(
    (env) => env.NODE_ENV !== 'production' || !env.REDIS_URL.startsWith('redis://localhost'),
    { path: ['REDIS_URL'], message: 'Required in production' },
  )
  .refine((env) => env.NODE_ENV !== 'production' || env.FIREBASE_SERVICE_ACCOUNT_PATH, {
    path: ['FIREBASE_SERVICE_ACCOUNT_PATH'],
    message: 'Required in production',
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD && env.MAIL_FROM),
    {
      path: ['SMTP_HOST'],
      message: 'SMTP_HOST, SMTP_USER, SMTP_PASSWORD and MAIL_FROM are required in production',
    },
  );

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

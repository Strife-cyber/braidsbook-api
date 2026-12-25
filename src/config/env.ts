import { z } from 'zod';

// The key of the local storage server (docker-compose.yml); it opens nothing else.
const LOCAL_STORAGE_KEY = 'GK000000000000000000000001';
const LOCAL_STORAGE_SECRET = '1'.padStart(64, '0');

// The key of a local LiveKit server; it opens nothing else.
const LOCAL_LIVEKIT_KEY = 'braidsbook-dev';
const LOCAL_LIVEKIT_SECRET = 'local-livekit-secret-local-livekit-secret';

// Exactly what a browser sends as its origin: no path and no final slash.
const isOrigin = (value: string) => URL.canParse(value) && new URL(value).origin === value;
const originsSchema = z
  .string()
  .default('')
  .transform((list) => list.split(',').flatMap((origin) => origin.trim() || []))
  .refine((origins) => origins.every(isOrigin), {
    message: 'Addresses like https://www.example.com, separated by commas',
  });

// A malformed address is left to the PUBLIC_URL check, which names the field.
const isReachable = (env: { PUBLIC_URL: string }) =>
  URL.canParse(env.PUBLIC_URL) && new URL(env.PUBLIC_URL).protocol === 'https:';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    // Where the internet reaches this API, for links in mails.
    PUBLIC_URL: z.url().default('http://localhost:3000'),
    // Proxies in front of the API (nginx: 1). Only their X-Forwarded-For entry is believed.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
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
    // Where public pictures are read from (bucket or CDN); storage keys are appended to it.
    FILES_PUBLIC_URL: z.url().default('http://braidsbook.localhost:9002'),
    // Any storage that speaks S3. Google: https://storage.googleapis.com, region auto, HMAC key.
    STORAGE_ENDPOINT: z.url().default('http://localhost:9000'),
    STORAGE_REGION: z.string().min(1).default('auto'),
    STORAGE_BUCKET: z.string().min(1).default('braidsbook'),
    // Never readable by the public: its files are opened with links that expire.
    STORAGE_PRIVATE_BUCKET: z.string().min(1).default('braidsbook-private'),
    STORAGE_ACCESS_KEY: z.string().min(1).default(LOCAL_STORAGE_KEY),
    STORAGE_SECRET_KEY: z.string().min(1).default(LOCAL_STORAGE_SECRET),
    // The call server; the app and the API reach it at the same address.
    LIVEKIT_URL: z.url({ protocol: /^wss?$/ }).default('ws://localhost:7880'),
    LIVEKIT_API_KEY: z.string().min(1).default(LOCAL_LIVEKIT_KEY),
    LIVEKIT_API_SECRET: z.string().min(32).default(LOCAL_LIVEKIT_SECRET),
    // The websites whose pages may call the API and the chat. Empty: none; the app needs no entry.
    WEB_ORIGINS: originsSchema,
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      env.WEB_ORIGINS.every((origin) => origin.startsWith('https://')),
    { path: ['WEB_ORIGINS'], message: 'Only https addresses in production' },
  )
  .refine((env) => env.NODE_ENV !== 'production' || env.PUBLIC_URL.startsWith('https://'), {
    path: ['PUBLIC_URL'],
    message: 'Must be the https address of this API in production',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.FILES_PUBLIC_URL.startsWith('https://'), {
    path: ['FILES_PUBLIC_URL'],
    message: 'Required in production',
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      (env.STORAGE_ENDPOINT.startsWith('https://') &&
        env.STORAGE_ACCESS_KEY !== LOCAL_STORAGE_KEY &&
        env.STORAGE_SECRET_KEY !== LOCAL_STORAGE_SECRET),
    {
      path: ['STORAGE_ENDPOINT'],
      message:
        'STORAGE_ENDPOINT, STORAGE_ACCESS_KEY and STORAGE_SECRET_KEY are required in production',
    },
  )
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      (env.LIVEKIT_URL.startsWith('wss://') &&
        env.LIVEKIT_API_KEY !== LOCAL_LIVEKIT_KEY &&
        env.LIVEKIT_API_SECRET !== LOCAL_LIVEKIT_SECRET),
    {
      path: ['LIVEKIT_URL'],
      message:
        'LIVEKIT_URL (wss), LIVEKIT_API_KEY and LIVEKIT_API_SECRET are required in production',
    },
  )
  // Reached over https, the API serves real people, whatever NODE_ENV says (staging included):
  // the local keys are public in this repository, and printed mails would put codes in the logs.
  .refine(
    (env) =>
      !isReachable(env) ||
      (env.STORAGE_ACCESS_KEY !== LOCAL_STORAGE_KEY &&
        env.STORAGE_SECRET_KEY !== LOCAL_STORAGE_SECRET),
    {
      path: ['STORAGE_SECRET_KEY'],
      message: 'The local storage key is public: set STORAGE_ACCESS_KEY and STORAGE_SECRET_KEY',
    },
  )
  .refine(
    (env) =>
      !isReachable(env) ||
      (env.LIVEKIT_API_KEY !== LOCAL_LIVEKIT_KEY &&
        env.LIVEKIT_API_SECRET !== LOCAL_LIVEKIT_SECRET),
    {
      path: ['LIVEKIT_API_SECRET'],
      message: 'The local call key is public: set LIVEKIT_API_KEY and LIVEKIT_API_SECRET',
    },
  )
  .refine((env) => !isReachable(env) || env.SMTP_HOST, {
    path: ['SMTP_HOST'],
    message: 'Required when PUBLIC_URL is https: without it, mails and their codes go to the logs',
  })
  .refine((env) => env.STORAGE_PRIVATE_BUCKET !== env.STORAGE_BUCKET, {
    path: ['STORAGE_PRIVATE_BUCKET'],
    message: 'Must be another bucket than STORAGE_BUCKET, which is public',
  })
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

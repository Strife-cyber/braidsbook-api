import { expect, test } from 'vitest';
import { loadEnv } from '../src/config/env.js';

// Staging runs with NODE_ENV=development, but real people reach it over https.
const reachable = {
  ...process.env,
  NODE_ENV: 'development',
  PUBLIC_URL: 'https://backend-staging.example.com',
  SMTP_HOST: 'smtp.example.com',
  STORAGE_ACCESS_KEY: 'own-access-key',
  STORAGE_SECRET_KEY: 'own-storage-secret',
  LIVEKIT_API_KEY: 'own-call-key',
  LIVEKIT_API_SECRET: 'own-call-secret-of-thirty-two-characters',
};

test('an API reached over https starts with its own keys and a mail server', () => {
  expect(() => loadEnv(reachable)).not.toThrow();
});

test('an API reached over https refuses the public local keys', () => {
  const without = (key: string) => ({ ...reachable, [key]: undefined });
  expect(() => loadEnv(without('LIVEKIT_API_SECRET'))).toThrow('LIVEKIT_API_SECRET');
  expect(() => loadEnv(without('LIVEKIT_API_KEY'))).toThrow('LIVEKIT_API_SECRET');
  expect(() => loadEnv(without('STORAGE_SECRET_KEY'))).toThrow('STORAGE_SECRET_KEY');
  expect(() => loadEnv(without('STORAGE_ACCESS_KEY'))).toThrow('STORAGE_SECRET_KEY');
});

test('an API reached over https does not print mails and their codes', () => {
  expect(() => loadEnv({ ...reachable, SMTP_HOST: undefined })).toThrow('SMTP_HOST');
  const upper = { ...reachable, PUBLIC_URL: 'HTTPS://backend-staging.example.com' };
  expect(() => loadEnv({ ...upper, SMTP_HOST: undefined })).toThrow('SMTP_HOST');
});

test('a local API keeps the local keys and printed mails', () => {
  const local = { ...process.env, NODE_ENV: 'development', PUBLIC_URL: 'http://localhost:3000' };
  expect(() =>
    loadEnv({ ...local, SMTP_HOST: undefined, LIVEKIT_API_SECRET: undefined }),
  ).not.toThrow();
});

test('a malformed public address is reported as such', () => {
  expect(() => loadEnv({ ...reachable, PUBLIC_URL: 'not a url' })).toThrow('PUBLIC_URL');
});

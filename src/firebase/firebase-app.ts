import { readFileSync } from 'node:fs';
import { Inject, Injectable } from '@nestjs/common';
import { type App, cert, getApps, initializeApp } from 'firebase-admin/app';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';

// One Firebase connection, opened on first use, for sign-in checks and pushes.
@Injectable()
export class FirebaseApp {
  private app: App | undefined;

  constructor(@Inject(ENV) private readonly env: Env) {}

  get(): App {
    if (this.app) return this.app;
    const path = this.env.FIREBASE_SERVICE_ACCOUNT_PATH;
    if (!path) throw new Error('FIREBASE_SERVICE_ACCOUNT_PATH is not set');
    this.app =
      getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(readFileSync(path, 'utf8'))) });
    return this.app;
  }
}

import { Global, Module } from '@nestjs/common';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';
import { ConsoleMailer, Mailer, SmtpMailer } from './mailer.js';

@Global()
@Module({
  providers: [
    SmtpMailer,
    ConsoleMailer,
    {
      provide: Mailer,
      inject: [ENV, SmtpMailer, ConsoleMailer],
      useFactory: (env: Env, smtp: SmtpMailer, console: ConsoleMailer): Mailer =>
        env.SMTP_HOST ? smtp : console,
    },
  ],
  exports: [Mailer],
})
export class MailModule {}

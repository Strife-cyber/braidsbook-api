import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { Mailer } from '../mail/mailer.js';
import { contactEmail } from '../mail/templates.js';
import { SettingsService } from '../settings/settings.service.js';
import { type ContactMessage, contactAddress, contactSchema } from './contact.contracts.js';

export const emailContact = defineJob('contact.email', contactSchema);

// The message is a mail and nothing else: it is not kept in a table.
@Injectable()
export class ContactService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly jobs: JobService,
    private readonly mailer: Mailer,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(emailContact, (message) => this.send(message));
  }

  async receive(message: ContactMessage): Promise<void> {
    if (!(await this.settings.get(contactAddress))) throw new AppError('contact.unavailable');
    await this.db.transaction((tx) =>
      this.jobs.schedule(tx, emailContact, message, this.clock.now()),
    );
  }

  private async send(message: ContactMessage): Promise<void> {
    const to = await this.settings.get(contactAddress);
    // Tried again later: the address may be back by then.
    if (!to) throw new Error('No contact address is set');
    try {
      await this.mailer.send({ to, replyTo: message.email, ...contactEmail(message) });
    } catch {
      // The mail server's own error may hold an address, and a failed job is stored.
      throw new Error('The contact mail was not sent');
    }
  }
}

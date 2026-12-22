import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import type { Setting } from '../settings/settings.service.js';

// Where the messages go. Null until an administrator sets it: the form is then refused.
export const contactAddress: Setting<string | null> = {
  key: 'contact.address',
  value: z.email().max(254).nullable(),
  fallback: null,
};

const line = z
  .string()
  .trim()
  .min(1)
  .regex(/^[^\r\n]*$/, 'one line');

export const contactSchema = z.object({
  name: line.max(120),
  email: z.email().max(254),
  phone: line.max(30).optional(),
  subject: line.max(150),
  message: z.string().trim().min(1).max(5000),
});

export class ContactDto extends createZodDto(contactSchema) {}
export type ContactMessage = z.infer<typeof contactSchema>;

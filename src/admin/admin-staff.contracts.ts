import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ADMIN_LEVELS, APP_ROLES } from '../auth/roles.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { language } from '../db/schema/index.js';

const level = z.enum(ADMIN_LEVELS);
const name = z.string().trim().min(1).max(100);

export const administratorSchema = z.object({
  // The user id.
  id: z.uuid(),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  // What they are in the app. Null for a staff account.
  role: z.enum(APP_ROLES).nullable(),
  level,
  grantedAt: z.iso.datetime(),
});
export type Administrator = z.infer<typeof administratorSchema>;

export class AdministratorDto extends createZodDto(administratorSchema) {}
export class AdministratorPageDto extends createZodDto(pageSchema(administratorSchema)) {}
export class ListAdministratorsDto extends createZodDto(paginationQuerySchema) {}
export class GrantAdminDto extends createZodDto(z.object({ level })) {}
export class CreateStaffDto extends createZodDto(
  z.object({
    email: z.email().max(254),
    firstName: name,
    lastName: name,
    countryCode: z
      .string()
      .length(2)
      .transform((value) => value.toUpperCase()),
    language: z.enum(language.enumValues).default('fr'),
    level,
  }),
) {}
export class AdministratorParamsDto extends createZodDto(z.object({ userId: z.uuid() })) {}

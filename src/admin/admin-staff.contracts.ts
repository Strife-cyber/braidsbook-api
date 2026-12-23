import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { adminLevelSchema, appRoleSchema } from '../auth/roles.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { languageSchema } from '../common/shared.contracts.js';

const level = adminLevelSchema;
const name = z.string().trim().min(1).max(100);

export const administratorSchema = z
  .object({
    // The user id.
    id: z.uuid(),
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    // What they are in the app. Null for a staff account.
    role: appRoleSchema.nullable(),
    level,
    grantedAt: z.iso.datetime(),
  })
  .meta({ id: 'AdministratorDto' });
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
    language: languageSchema.default('fr'),
    level,
  }),
) {}
export class AdministratorParamsDto extends createZodDto(z.object({ userId: z.uuid() })) {}

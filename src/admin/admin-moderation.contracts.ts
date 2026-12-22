import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ADMIN_LEVELS, APP_ROLES, ROLE_NAMES } from '../auth/roles.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { language, productStatus, salonStatus, userStatus } from '../db/schema/index.js';
import { personSchema } from '../professionals/salon.contracts.js';

const search = z.string().trim().max(100).optional();
// Told to the person, and kept in the audit log.
const reason = z.string().trim().max(500).default('');

export const adminUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  emailVerified: z.boolean(),
  firstName: z.string(),
  lastName: z.string(),
  phone: z.string(),
  avatarUrl: z.string().nullable(),
  // Null for a staff account.
  role: z.enum(APP_ROLES).nullable(),
  adminLevel: z.enum(ADMIN_LEVELS).nullable(),
  // A suspension that is over counts as active.
  status: z.enum(userStatus.enumValues),
  // Null for a suspension without an end.
  suspendedUntil: z.iso.datetime().nullable(),
  countryCode: z.string(),
  language: z.enum(language.enumValues),
  createdAt: z.iso.datetime(),
});

export const adminUserDetailSchema = adminUserSchema.extend({
  upcomingReservations: z.number().int(),
  openOrders: z.number().int(),
  liveSubscription: z.boolean(),
  activeSalon: z.boolean(),
});

export const adminSalonSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z.enum(salonStatus.enumValues),
  email: z.string(),
  phone: z.string(),
  address: z.string(),
  countryCode: z.string(),
  owner: personSchema.omit({ avatarUrl: true }),
  members: z.number().int(),
  createdAt: z.iso.datetime(),
});

export const auditEntrySchema = z.object({
  id: z.uuid(),
  // Null when the server did it by itself.
  actor: personSchema.omit({ avatarUrl: true }).nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  details: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
});

export class ListUsersDto extends createZodDto(
  paginationQuerySchema.extend({
    search,
    role: z.enum(ROLE_NAMES).optional(),
    status: z.enum(userStatus.enumValues).optional(),
  }),
) {}
export class ListAdminSalonsDto extends createZodDto(
  paginationQuerySchema.extend({ search, status: z.enum(salonStatus.enumValues).optional() }),
) {}
export class ListAdminProductsDto extends createZodDto(
  paginationQuerySchema.extend({ search, status: z.enum(productStatus.enumValues).optional() }),
) {}
export class ListAuditDto extends createZodDto(
  paginationQuerySchema.extend({
    actorId: z.uuid().optional(),
    action: z.string().trim().max(100).optional(),
    entityType: z.string().trim().max(50).optional(),
    entityId: z.string().trim().max(100).optional(),
  }),
) {}
export class SuspendUserDto extends createZodDto(
  // Without days, until an administrator lifts it.
  z.object({ days: z.number().int().min(1).max(3650).optional(), reason }),
) {}
export class ReasonDto extends createZodDto(z.object({ reason })) {}
export class SalonStatusDto extends createZodDto(
  z.object({ status: z.enum(salonStatus.enumValues), reason }),
) {}
export class ProductStatusDto extends createZodDto(
  z.object({ status: z.enum(['active', 'blocked']), reason }),
) {}
export class UserParamsDto extends createZodDto(z.object({ userId: z.uuid() })) {}
export class AdminSalonParamsDto extends createZodDto(z.object({ salonId: z.uuid() })) {}
export class AdminUserPageDto extends createZodDto(pageSchema(adminUserSchema)) {}
export class AdminUserDetailDto extends createZodDto(adminUserDetailSchema) {}
export class AdminSalonDto extends createZodDto(adminSalonSchema) {}
export class AdminSalonPageDto extends createZodDto(pageSchema(adminSalonSchema)) {}
export class AuditPageDto extends createZodDto(pageSchema(auditEntrySchema)) {}
export type AdminUser = z.infer<typeof adminUserSchema>;

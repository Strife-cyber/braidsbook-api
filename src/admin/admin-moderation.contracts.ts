import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { adminLevelSchema, appRoleSchema, roleNameSchema } from '../auth/roles.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { languageSchema, personNameSchema, salonStatusSchema } from '../common/shared.contracts.js';
import { userStatus } from '../db/schema/index.js';
import { productStatusSchema } from '../shop/product.contracts.js';

const userStatusSchema = z.enum(userStatus.enumValues).meta({ id: 'UserStatus' });

const search = z.string().trim().max(100).optional();
// Told to the person, and kept in the audit log.
const reason = z.string().trim().max(500).default('');

export const adminUserSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    emailVerified: z.boolean(),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    // Null for a staff account.
    role: appRoleSchema.nullable(),
    adminLevel: adminLevelSchema.nullable(),
    // A suspension that is over counts as active.
    status: userStatusSchema,
    // Null for a suspension without an end.
    suspendedUntil: z.iso.datetime().nullable(),
    countryCode: z.string(),
    language: languageSchema,
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AdminUserDto' });

export const adminUserDetailSchema = adminUserSchema.extend({
  upcomingReservations: z.number().int(),
  openOrders: z.number().int(),
  liveSubscription: z.boolean(),
  activeSalon: z.boolean(),
});

export const adminSalonSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    status: salonStatusSchema,
    email: z.string(),
    phone: z.string(),
    address: z.string(),
    countryCode: z.string(),
    owner: personNameSchema,
    members: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AdminSalonDto' });

export const auditEntrySchema = z
  .object({
    id: z.uuid(),
    // Null when the server did it by itself.
    actor: personNameSchema.nullable(),
    action: z.string(),
    entityType: z.string(),
    entityId: z.string(),
    details: z.record(z.string(), z.unknown()),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AuditEntryDto' });

export class ListUsersDto extends createZodDto(
  paginationQuerySchema.extend({
    search,
    role: roleNameSchema.optional(),
    status: userStatusSchema.optional(),
  }),
) {}
export class ListAdminSalonsDto extends createZodDto(
  paginationQuerySchema.extend({ search, status: salonStatusSchema.optional() }),
) {}
export class ListAdminProductsDto extends createZodDto(
  paginationQuerySchema.extend({ search, status: productStatusSchema.optional() }),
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
export class SalonStatusDto extends createZodDto(z.object({ status: salonStatusSchema, reason })) {}
export class ProductStatusDto extends createZodDto(
  z.object({
    status: z.enum(['active', 'blocked']).meta({ id: 'ModeratedProductStatus' }),
    reason,
  }),
) {}
export class UserParamsDto extends createZodDto(z.object({ userId: z.uuid() })) {}
export class AdminSalonParamsDto extends createZodDto(z.object({ salonId: z.uuid() })) {}
export class AdminUserPageDto extends createZodDto(pageSchema(adminUserSchema)) {}
export class AdminUserDetailDto extends createZodDto(adminUserDetailSchema) {}
export class AdminSalonDto extends createZodDto(adminSalonSchema) {}
export class AdminSalonPageDto extends createZodDto(pageSchema(adminSalonSchema)) {}
export class AuditPageDto extends createZodDto(pageSchema(auditEntrySchema)) {}
export type AdminUser = z.infer<typeof adminUserSchema>;

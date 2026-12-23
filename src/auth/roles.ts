import { z } from 'zod';

// What a person is in the app. A staff account has none.
export const APP_ROLES = ['client', 'hairdresser', 'salon_owner'] as const;
export type AppRole = (typeof APP_ROLES)[number];
export const appRoleSchema = z.enum(APP_ROLES).meta({ id: 'AppRole' });

// What a person may administer. It comes on top of the app role.
export const ADMIN_LEVELS = ['admin', 'super_admin'] as const;
export type AdminLevel = (typeof ADMIN_LEVELS)[number];
export const adminLevelSchema = z.enum(ADMIN_LEVELS).meta({ id: 'AdminLevel' });

// What a route can ask for.
export const ROLE_NAMES = [...APP_ROLES, ...ADMIN_LEVELS] as const;
export type RoleName = (typeof ROLE_NAMES)[number];
export const roleNameSchema = z.enum(ROLE_NAMES).meta({ id: 'RoleName' });

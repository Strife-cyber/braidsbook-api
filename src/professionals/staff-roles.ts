import { z } from 'zod';

// The rows of `staff_roles`. They say how experienced someone is; only the owner runs the salon.
export const STAFF_ROLES = ['apprentice', 'junior_stylist', 'stylist', 'senior_stylist'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export const staffRoleSchema = z.enum(STAFF_ROLES).meta({ id: 'StaffRole' });

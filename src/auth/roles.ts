export const ROLE_NAMES = ['client', 'hairdresser', 'salon_owner', 'admin', 'super_admin'] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

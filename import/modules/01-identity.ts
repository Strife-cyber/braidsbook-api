import { add, asDate, type Ctx, orNull, readAll, text } from '../lib.js';
import {
  countryFromAddress,
  countryFromPhone,
  countryFromPoint,
  countryFromTimezone,
} from '../shared.js';

const ROLE = { client: 1, hairdresser: 2, salon_owner: 3, admin: 4, super_admin: 5 } as const;

interface OldUser {
  id: number;
  firstname: string | null;
  lastname: string;
  created_date: Date | null;
  email: string;
  phone: string | null;
  pp_link: string | null;
  password: string;
  address: string | null;
  user_type: keyof typeof ROLE;
  status: 'inactive' | 'active' | 'blocked' | 'suspended';
  email_verified: number;
  country: string | null;
  suspended_until: Date | null;
  langue: string | null;
  timezone: string | null;
  lat: number | null;
  lng: number | null;
}

/** Module 1: users, their profile and avatar. Admins become users with an admin role. */
export const userCountry = new Map<number, string>();
export const userEmail = new Map<number, string>();

export async function importIdentity(ctx: Ctx) {
  userCountry.clear();
  userEmail.clear();
  const users = await readAll<OldUser>(
    ctx,
    `SELECT u.*, c.langue, c.timezone, l.lattitude AS lat, l.longitude AS lng FROM Utilisateur u
     LEFT JOIN Coiffeur c ON c.id_utlr = u.id LEFT JOIN Localisation l ON l.id_coifr = c.id ORDER BY u.id`,
    'Utilisateur',
  );

  const userRows: Record<string, unknown>[] = [];
  const profileRows: Record<string, unknown>[] = [];
  for (const u of users) {
    const id = ctx.ids.make('user', u.id, asDate(u.created_date));
    const hash = text(u.password);
    userRows.push({
      id,
      email: text(u.email),
      role_id: ROLE[u.user_type],
      email_verified: !!u.email_verified,
      // The "!demo-no-login" marker of the demo accounts means: cannot sign in.
      password_hash: hash.startsWith('$2') ? hash : null,
      status: u.status === 'inactive' ? 'active' : u.status,
      suspended_until: u.status === 'suspended' ? asDate(u.suspended_until) : null,
      created_at: asDate(u.created_date) ?? new Date(),
    });
    if (!hash.startsWith('$2'))
      ctx.report.guess('no usable password (demo accounts): imported without one');

    let country = u.country;
    if (!country) {
      country =
        countryFromPhone(u.phone) ??
        countryFromPoint(u.lat, u.lng) ??
        countryFromTimezone(u.timezone) ??
        countryFromAddress(u.address);
      if (country)
        ctx.report.guess('country inferred from phone prefix, position, timezone or address');
      else {
        country = 'CA';
        ctx.report.guess('country unknown: set to CA (nothing to go on)');
      }
    }
    if (!orNull(u.phone))
      ctx.report.guess('empty phone kept as empty text (phone is required in the new schema)');

    userCountry.set(u.id, country);
    userEmail.set(u.id, text(u.email));
    profileRows.push({
      user_id: id,
      first_name: text(u.firstname),
      last_name: text(u.lastname),
      phone: text(u.phone),
      country_code: country,
      language: ['ang', 'english', 'en'].includes(text(u.langue)) ? 'en' : 'fr',
      avatar_file_id: ctx.files.idFor(u.pp_link, asDate(u.created_date)),
    });
    ctx.report.keep('Utilisateur');
    if (u.user_type === 'client' && orNull(u.address))
      ctx.report.guess('client address not imported: text only, no coordinates, so no client home');
  }
  add(ctx, 'users', userRows);
  add(ctx, 'user_profiles', profileRows);
}

/** Admin table (own login) becomes users with role admin or super_admin. */
export async function importAdmins(ctx: Ctx) {
  const admins = await readAll<{
    id: string;
    firstname: string;
    lastname: string;
    created_date: Date | null;
    admin_type: string;
    password: string;
    email: string;
    status: string;
  }>(ctx, 'SELECT * FROM Admin', 'Admin');
  const rows: Record<string, unknown>[] = [];
  const profileRows: Record<string, unknown>[] = [];
  const taken = new Set([...userEmail.values()].map((e) => e.toLowerCase()));
  for (const a of admins) {
    if (taken.has(text(a.email).toLowerCase())) {
      ctx.report.drop(
        'Admin',
        'same email as a user: one email is one user, so no admin user was created',
      );
      ctx.report.guess(
        `admin ${text(a.email)} is also a regular user: needs its own admin email or a role change`,
      );
      continue;
    }
    const id = ctx.ids.make('admin', a.id, asDate(a.created_date));
    rows.push({
      id,
      email: text(a.email),
      role_id: a.admin_type.includes('root') ? ROLE.super_admin : ROLE.admin,
      email_verified: true,
      password_hash: text(a.password).startsWith('$2') ? text(a.password) : null,
      status: a.status === 'blocked' ? 'blocked' : 'active',
      suspended_until: null,
      created_at: asDate(a.created_date) ?? new Date(),
    });
    profileRows.push({
      user_id: id,
      first_name: text(a.firstname),
      last_name: text(a.lastname),
      phone: '',
      country_code: 'CA',
      language: 'fr',
      avatar_file_id: null,
    });
    ctx.report.keep('Admin');
  }
  add(ctx, 'users', rows);
  add(ctx, 'user_profiles', profileRows);
}

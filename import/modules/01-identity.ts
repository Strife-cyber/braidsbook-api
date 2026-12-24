import { add, asDate, type Ctx, orNull, readAll, text } from '../lib.js';
import {
  countryFromAddress,
  countryFromPhone,
  countryFromPoint,
  countryFromTimezone,
} from '../shared.js';

const ROLE = { client: 1, hairdresser: 2, salon_owner: 3 } as const;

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

/** Module 1: users, their profile and avatar. */
export const userCountry = new Map<number, string>();
export const userEmail = new Map<number, string>();
// The imported users rows by old id, so the admin step can see and change an account it grants.
const userRow = new Map<number, Record<string, unknown>>();

export async function importIdentity(ctx: Ctx) {
  userCountry.clear();
  userEmail.clear();
  userRow.clear();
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
    const row: Record<string, unknown> = {
      id,
      email: text(u.email),
      role_id: ROLE[u.user_type],
      email_verified: !!u.email_verified,
      // The "!demo-no-login" marker of the demo accounts means: cannot sign in.
      password_hash: hash.startsWith('$2') ? hash : null,
      status: u.status === 'inactive' ? 'active' : u.status,
      suspended_until: u.status === 'suspended' ? asDate(u.suspended_until) : null,
      created_at: asDate(u.created_date) ?? new Date(),
    };
    userRows.push(row);
    userRow.set(u.id, row);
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

    userCountry.set(u.id, country);
    userEmail.set(u.id, text(u.email));
    profileRows.push({
      user_id: id,
      first_name: text(u.firstname),
      last_name: text(u.lastname),
      phone: orNull(u.phone),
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

/**
 * Admin table (own login) becomes grants. Where the email already has an account, that account
 * gets the grant and keeps its own password; otherwise a staff account is made.
 */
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
  const accounts = new Map(
    [...userEmail].map(([oldId, email]): [string, number] => [email.toLowerCase(), oldId]),
  );
  for (const a of admins) {
    const createdAt = asDate(a.created_date) ?? new Date();
    const oldUserId = accounts.get(text(a.email).toLowerCase());
    const existing = oldUserId === undefined ? undefined : ctx.ids.get('user', oldUserId);
    const account = oldUserId === undefined ? undefined : userRow.get(oldUserId);
    if (existing && a.status === 'blocked') {
      ctx.report.drop('Admin', 'blocked admin with an app account: no access given');
      continue;
    }
    if (existing && account?.status !== 'active') {
      // Still mapped: the catalogue takes its author from it, which needs no access.
      ctx.ids.set('admin', a.id, existing);
      ctx.report.drop('Admin', 'admin whose app account is blocked or suspended: no access given');
      continue;
    }
    const id = existing ?? ctx.ids.make('admin', a.id, asDate(a.created_date));
    ctx.ids.set('admin', a.id, id);
    if (account && !account.email_verified) {
      // Anyone could have opened that app account with the admin's email. Without a password,
      // only the owner of the address gets in, by the reset code sent there.
      account.password_hash = null;
      ctx.report.guess('admin whose app account email was never verified: password reset needed');
    } else if (existing) {
      ctx.report.guess('admin who also uses the app: the app password is the one kept');
    } else {
      add(ctx, 'users', {
        id,
        email: text(a.email),
        role_id: null,
        email_verified: true,
        password_hash: text(a.password).startsWith('$2') ? text(a.password) : null,
        status: a.status === 'blocked' ? 'blocked' : 'active',
        suspended_until: null,
        created_at: createdAt,
      });
      add(ctx, 'user_profiles', {
        user_id: id,
        first_name: text(a.firstname),
        last_name: text(a.lastname),
        phone: '',
        country_code: 'CA',
        language: 'fr',
        avatar_file_id: null,
      });
    }
    add(ctx, 'administrators', {
      user_id: id,
      level: a.admin_type.includes('root') ? 'super_admin' : 'admin',
      granted_by: null,
      granted_at: createdAt,
    });
    ctx.report.keep('Admin');
  }
}

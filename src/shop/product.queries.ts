import { and, asc, eq, ne, or, type SQL, sql } from 'drizzle-orm';
import { alias, QueryBuilder } from 'drizzle-orm/pg-core';
import {
  files,
  productReviews,
  products,
  roles,
  salons,
  userProfiles,
  users,
} from '../db/schema/index.js';
import { isActiveUser } from '../professionals/hairdresser.queries.js';

export const avatar = alias(files, 'seller_avatar');
export const logo = alias(files, 'seller_logo');

// An owner sells in the name of their open salon.
const open = alias(salons, 'open_salon');
export const isSellersSalon = eq(
  salons.id,
  new QueryBuilder()
    .select({ id: open.id })
    .from(open)
    .where(and(eq(open.ownerId, users.id), eq(open.status, 'active')))
    .orderBy(asc(open.createdAt), asc(open.id))
    .limit(1),
);

export const sellerColumns = {
  id: users.id,
  type: sql<'client' | 'hairdresser' | 'salon'>`CASE ${roles.name}
    WHEN 'salon_owner' THEN 'salon' ELSE ${roles.name} END`,
  name: sql<string>`coalesce(${salons.name},
    trim(${userProfiles.firstName} || ' ' || ${userProfiles.lastName}))`,
  avatarKey: sql<string | null>`CASE WHEN ${salons.id} IS NULL THEN ${avatar.storageKey}
    ELSE ${logo.storageKey} END`,
  salonId: salons.id,
};

// On sale: not archived or blocked, by a seller who is active and, for an owner, whose salon is.
export const isOnSale = (now: Date): SQL | undefined =>
  and(
    eq(products.status, 'active'),
    isActiveUser(now),
    or(ne(roles.name, 'salon_owner'), sql`${salons.id} IS NOT NULL`),
  );

const about = (value: SQL) =>
  new QueryBuilder()
    .select({ value })
    .from(productReviews)
    .where(eq(productReviews.productId, products.id));
export const averageRating = sql<number | null>`${about(
  sql`round(avg(${productReviews.rating}), 1)::float8`,
)}`;
export const reviewCount = sql<number>`${about(sql`count(*)::int`)}`;

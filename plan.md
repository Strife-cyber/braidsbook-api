# Plan: moving the old backend to /api/v2, contract by contract

Rules for this plan are in [`CLAUDE.md`](CLAUDE.md). Short version: one API at `/api/v2`, no adapter,
no proxy, no legacy ids; each contract keeps what the new schema allows of the old shape and
changes only what the new design forces; the Flutter app is never edited from here, so every
change is written down in this file for the app's owner.

*Source of the contract list:* the endpoints the Flutter app calls today (about 175 call sites in
`../braidsbook_mobile/lib`, read on 2026-12-21) checked against the old routes
(`../braidsbook-backend/routes`, mounted at `/api/` and again at `/api/app-mobile/`). Before each
contract starts, re-read the old controller and the app's model for it: this plan names the
contracts, the exact old shape is captured then.

## 1. What changes in every contract

These are the same everywhere, so they are listed once and not repeated per contract.

| # | Old | New (`/api/v2`) |
|---|---|---|
| G1 | Integer ids (`id_coifr`, `id_client`, `id`) | UUIDv7 strings. A `hairdresserId` is the hairdresser's user id. |
| G2 | One user table split in `Utilisateur`, `Client`, `Coiffeur`, `Salon` ids that overlap | One `userId`. A client, hairdresser or salon owner is a role on it. The old trap (`id_client` was the client row id, not the user id) disappears. |
| G3 | French states (`attente`, `accepte`, `annule`, `termine`, ...) | English enums from the schema (`pending`, `accepted`, `cancelled`, `completed`, ...). Lists are documented in OpenAPI. |
| G4 | Money as bare numbers, sometimes decimals, currency in a side field | `{ amount, currency }` with integer minor units. XAF has no decimals; CAD and EUR have two. |
| G5 | Date and time as separate `date_dispo` + `h_rdv` strings in local time | One ISO 8601 UTC `startsAt` plus the place's `timezone` for display. |
| G6 | Mixed French/English snake_case field names | camelCase English names (`hairdresserId`, `startsAt`, `durationMinutes`). |
| G7 | Free-text errors in mixed wording, different shapes per route | RFC 9457 `problem+json` with a stable `code`, per-field errors, text in the user's language. |
| G8 | Lists sometimes bare arrays, sometimes `{ data }`, some paged | Paged lists are `{ items, total, hasNext }` with `offset` and `limit` (cap 200). Short fixed lists stay arrays. |
| G9 | Addresses as text; coordinates only for hairdressers | A `place` object `{ id, label, latitude, longitude, timezone, countryCode }`. |
| G10 | Old path names such as `/tools/dispo`, `/users/hdrs`, `/users/list/hdrs/hstl`, `/note-coment`, `galery` | Plain nouns (`/availability`, `/hairdressers`, `/reviews`, `/gallery`). Every rename is listed in its contract; each is one line for the app. |

## 2. How one contract moves

1. **Capture.** Read the old controller and service, the app's repository and model for it. Write the old
   request and response into the contract's section below (field by field, only what the app uses).
2. **Design.** Write the new zod request and response schemas. Keep names and structure that the
   schema allows; for each difference, add a line to the contract's "changes for the app" list and say
   whether it comes from G1 to G10 or from a schema difference.
3. **Build.** Branch `contract/<name>`; service on Drizzle; controller; `AppError` codes; fr/en
   messages; tests (integration per endpoint, unit for rules).
4. **Prove.** `pnpm lint`, `typecheck`, `test`, `build`, `openapi` with no diff, as in `CLAUDE.md`.
   Re-run the staging import only for the tables the contract touches.
5. **Hand over.** Merge, tick the box in section 8, and give the app's owner the changes list and the
   regenerated Dart client (in `generated/dart/`, kept in this repo).

A contract is not started while an earlier one in its wave is open, except where this plan says so.

## 3. Phase 0: foundations (before the first contract)

Nothing here is an endpoint, but every contract needs it. Each item is its own small PR.

- [x] Route prefix `/api/v2`; health at `/api/v2/health`.
- [x] `AppError`, the error code list, the problem+json filter, validation errors as per-field problems.
- [x] i18n: fr and en catalogs with typed keys, language resolution (profile, `Accept-Language`, `fr`).
- [x] `Clock` service; money helper (`Money`, `Intl` formatting per language and currency).
- [x] Pagination helper (`offset`, `limit`, `{ items, total, hasNext }`, whitelisted sort + id tiebreaker).
- [x] Auth plumbing: JWT access token, rotating refresh tokens, `@Roles()`, current-user decorator. Every route requires a user unless marked `@Public()`.
- [x] Throttler with limits read from the `settings` table.
- [x] Redis (decided 2026-12-22): shared rate limits, with a fallback in memory when Redis is down. Socket.IO
  between instances, presence and typing use it when the chat is built (E1).
- [x] Jobs (2026-12-22): pg-boss, saved in the same transaction as what they belong to. It keeps its own tables in the
  `pgboss` schema. `JOBS_WORKER=false` makes a process that saves jobs but runs none.
- [ ] Logging (pino, request ids, redaction), Sentry, OpenTelemetry.
- [ ] Dockerfile for the API, `docker-compose` for a VPS (API, Postgres/PostGIS, reverse proxy), health checks.
- [ ] CI: add the build, the openapi diff and the Dart client generation check.
- [ ] Seed script for development data (not the import: a tiny fixed set for tests and demos).
- [x] Email provider: **IONOS SMTP** through `nodemailer` (decided 2026-12-21, as in the old backend). Mails go through a `Mailer` interface, so the provider can change later. Without `SMTP_HOST` outside production mails are printed to the console. Known limits: IONOS caps about 500 mails an hour, and sending is inline (a failure is logged, not retried) until pg-boss jobs exist.
- [ ] Still to decide: S3 bucket layout, Firebase App Check handling.

## 4. Order of work (by app flow)

A user can do these things in this order in the app, so the contracts follow that order and the app
works end to end early. Wave letters are used in the table in section 8.

| Wave | What the user can do afterwards |
|---|---|
| A. Access | Register, sign in (password or social), stay signed in, verify email, reset password, delete the account |
| B. Browse | See hairstyles, hairdressers, salons, their photos and reviews; favourite |
| C. Book | Pick a time, book, see and change a booking, rate it, get coupons and referral credit |
| D. Work as a hairdresser | Manage own services, hours, photos and bookings |
| E. Talk and be told | Chat, push notifications, search for another hairdresser when nobody answers |
| F. Run a salon | Team, invitations, services, hours, time off, clients, dashboard |
| G. Pay for the app | Plans, subscription, promo codes |
| H. Shop | Products, orders, favourites, reviews |
| I. Later | Calls (LiveKit), admin panel, compliance and data erasure |

## 5. The contracts

Paths below are the *new* ones. "Old" lists the old routes the app calls. "Schema" names the tables
(from `src/db/schema/`). "Notes" lists what the app's owner must change beyond G1 to G10.

### Wave A. Access

**A1. Register a client** (built: `POST /api/v2/auth/register/client`)
- Old: `POST /auth/register`. New: `POST /api/v2/auth/register`.
- Schema: `users`, `user_profiles`, `verification_codes`, `login_sessions`, `referrals` (if a code is given).
- Decided 2026-12-24: a client sends `email`, `password`, `countryCode` and `language`. `firstName` and
  `lastName` are optional; without them the name starts as the first word of the email, until the app sends
  the real one with `PUT /me/profile`. `phone` is gone for clients (calls go through the app), so `UserDto.phone`,
  `AdminUserDto.phone`, the salon's client list and team contacts can be null.
- Notes: country and language are required (they drive currency and message language); the old
  `address` text is no longer part of registration (addresses become places, see C1). Response
  returns the session (access + refresh token) so the app does not need a second login call.

**A2. Register a hairdresser** (built: `POST /auth/register/hdrs` -> `POST /api/v2/auth/register/hairdresser`)
- Schema: as A1 plus `hairdressers`, `calendars`, `places`.
- Notes: the position becomes a `place` with coordinates and timezone; the service mode
  (`client_home`, `pro_place`, `both`) replaces `moblt` (`dom_utlr`, `dom_coifr`, `everywhere`).

**A3. Register a salon owner** (built: `POST /salons` called from the auth flow -> `POST /api/v2/auth/register/salon-owner`)
- Schema: `users`, `salons`, `calendars`, `places`.

**A4. Sign in** (built): `POST /api/v2/auth/login` with `{ email, password }`, replies `200` with the same `{ user, accessToken, refreshToken, expiresIn }` as registration. **Phone sign-in is dropped** (decided 2026-12-21): the old `phone` field no longer works, and the phone number is no longer unique. Failures per email are limited on top of the per-IP limit. Codes: `auth.invalid_credentials`, `auth.account_suspended`, `auth.account_blocked` (checked only after a correct password). Schema: `users`, `login_sessions`. Notes: wrong
password and unknown email return the same problem code; locked or blocked users get their own codes.

**A5. Social sign in** (built, Google and Apple): the app signs in with Firebase and sends the Firebase ID
token (as before). `POST /api/v2/auth/social` with `{ idToken }` returns `200` with the login body when the
provider is already linked, or links it to the account with the same verified email. When no account
exists it returns `404 auth.social_signup_required` and the app finishes sign-up with
`POST /auth/social/register/client`, `/hairdresser` or `/salon-owner`: the same body as A1 to A3 without
`email` and `password`, plus `idToken`. The email comes from the token, never from the body, and the
account starts with `emailVerified: true` and no password.
- **Differences from the old `POST /auth/social`:** no more `user_type` guess that created an empty
  account (the old flow made users with no phone, country or address); the sign-up is explicit and
  complete, so the old `PUT /users/hairdressers/setup` follow-up disappears. The provider token must have
  a verified email (`auth.social_email_unverified`). Only Google and Apple are accepted
  (`auth.social_provider_unsupported`); Facebook is in the schema enum but not offered. Invalid token:
  `auth.invalid_social_token` (401).
- **Config:** `FIREBASE_SERVICE_ACCOUNT_PATH` (required in production). The key file stays in
  `secrets/`, which is git-ignored.

**A6. Refresh and sign out** (built): `POST /api/v2/auth/refresh` with `{ refreshToken }` returns `200` with the
same body as login; the old token stops working. A blocked or suspended user is refused and the session
removed. `POST /auth/logout` with `{ refreshToken }` and the access token returns `204`, is idempotent and
only ends the caller's own session. The old logout also took a `deviceToken`; unregistering a device
moves to `DELETE /me/devices/{id}` (E2). **Decision (2026-12-21): no reuse detection.** A rotated-out
token is simply refused. Instead, every session of a user is revoked on password reset and password
change (`RefreshTokenService.revokeAll`, to be called from A8). Known, accepted gap: a stolen token
refreshed before its owner keeps working until that reset.

**A7. Email verification** (built): `GET /auth/verification-status` becomes `GET /api/v2/auth/me/verification`
(`{ emailVerified }`). `GET /auth/email-verification/request` becomes `POST` (it sends an email, `204`).
`POST /auth/email-verification/verify` takes `{ code }` (6 digits, the old flow used a longer token) and
returns `204`. Registration now sends the code itself (not for social accounts, which start verified).
Errors: `auth.verification_code_invalid` (wrong, expired or burnt code), `auth.email_already_verified`.
A code lives 30 minutes, five wrong attempts burn it, a new request replaces the old code, and the
limits come from the `verification_code` rate-limit policy.

**A8. Password reset** (built): `POST /api/v2/auth/password-reset/request` with `{ email }` always answers
`204`, whether or not the account exists. `POST /auth/password-reset/confirm` with `{ email, code,
newPassword }` returns `204`. The old backend sent a link to a web page; the app now enters the 6-digit
code (15 minutes, same five-attempt rule). A reset **signs the user out everywhere** (`revokeAll`).
Also works for a social account: it gains a password. Since 2026-12-27 a suspended or blocked account gets no code,
and a code it already had answers `auth.account_suspended` or `auth.account_blocked`.

**A9. Delete the account** (built): `DELETE /api/v2/users/me` with `{ password, confirmDeletion: true, reason?,
details? }` returns `204`; social accounts (no password) send only `confirmDeletion`.
`GET /users/me/deletion-check` (was `GET /auth/deletion-check`) returns `{ upcomingReservations,
openOrders, liveSubscription, activeSalon, lastSuperAdmin, canDelete, requiresPassword }`. `POST /auth/request-deletion`
(deletion without signing in) is **dropped**: use password reset, sign in, then delete.
- **Blocked (`409 account.deletion_blocked`)** while the user has an open reservation that is not over yet (as
  client, hairdresser or salon owner), an open shop order (as buyer or seller), or
  is the last super administrator (`lastSuperAdmin`, new 2026-12-27). A salon and a live subscription no
  longer block (decided 2026-12-28, as in the old backend): deleting an owner closes the salon, removes its team
  and pending invitations, erases its contact details and pictures, and ends the subscription. `activeSalon` and
  `liveSubscription` stay in the check so the app can warn. Nothing calls Stripe yet: the ids to stop there are
  in the audit entry `account.deleted` (`stripeSubscriptions`). To build with Stripe. A booking made at a
  salon can only be moved while the hairdresser still works there (`reservation.time_unavailable`).
- **Decision (2026-12-21): anonymise in place.** The user row stays (reservations, reviews and messages
  point at it) with status `deleted` (new value, migration `0004`). Email becomes
  `deleted-<id>@deleted.invalid` (the real email can register again), password, name and phone are
  emptied, and sessions, social links, codes, devices, notifications, reminders, favourites, referral
  code, unredeemed coupons, client home, hairdresser photos and bio, salon membership and avatar are
  deleted. The deleted user's active products are archived. Past reservations stay. A confirmation email
  goes to the old address. The reason is stored in `audit_log` (`account.deleted`).
- **Left for I3:** deleting the stored files from S3 (only the database rows go for now), the hairdresser's
  place (it may be their home), message content, the audit rows, and retention rules.
- Wrong password is `403 auth.password_incorrect` (not 401, so the app does not read it as an expired
  session). A deleted user's current access token keeps working until it expires (15 minutes).

#### Registration and account: old shapes (captured 2026-12-21)

Read from `../braidsbook-backend` (`routes/auth.router.js`, `controllers/users.controller.js`,
`middleware/checkFormat.js`, `controllers/salon.controller.js`) and the app's
`modules/auth/data/http/http_auth_repository.dart`.

| Old route | What it does | New |
|---|---|---|
| `POST /auth/register` | Client account. Body: `firstname`, `lastname`, `email`, `phone`, `password`, `address` (text, geocoded by Google), optional `username`, `bird_date`, `sex`, `referralCode`, `mobile {deviceToken, device_id, platform}`. Replies `{ value, message }`, **no tokens**: the app signs in afterwards. | A1 |
| `POST /auth/register/hdrs` | Hairdresser. Same as client plus `langue`, `moblt`, `dispo`, `montant_deplacement`, `descrt`, `activity_area`, `selectedHairstyles` (ids), `days_of_week`, `lat`/`lng`. Gives the free plan, copies the chosen hairstyles into the personal catalogue (capped by plan), writes weekly hours (default 08:00 to 18:00). | A2 |
| `POST /salons` (optional auth) | Salon owner. Body: owner (`firstname`, `lastname`, `email`, `password`) + salon (`name`, `description`, `address`, `phone`, `neq`, `openingHours[]`). If an owner without a salon is signed in or proves the password, the salon is attached to the existing account. Replies `{ data: salon }`. | A3 (new account) and F1 (existing owner) |
| `POST /auth/login` | Email **or** phone + password. | A4 |
| `POST /auth/social` | Body `{ idToken, user_type }`. Creates or finds the account. | A5 |
| `POST /auth/refresh-token`, `POST /auth/logout` | Refresh, sign out (the app also sends `deviceToken` to unregister it). | A6 |
| `GET /auth/verification-status`, `GET/POST /auth/email-verification/...` | Email verification. | A7 |
| `POST /users/reset-password-request`, `POST /users/reset-password` | Password reset. | A8 |
| `DELETE /auth/delete-account`, `GET /auth/deletion-check`, `POST /auth/request-deletion` | Delete the account, list what blocks it, ask for deletion without signing in. | A9 and I3 |
| `POST /users/hairdressers/setup` | Finishes a hairdresser created by Google or Apple (hairstyles, weekdays). | A5 follow-up: `PUT /me/hairdresser/setup` |
| `POST /auth/simplified-client-create` | Creates a client from name and email only, with a temporary password, for a booking without an account. | Not planned; decide with C3 |
| `GET /users/check-username` | Username availability. | Dropped: no usernames |
| `GET/PUT /users/me/tours`, `/users/:id/identity...` | Onboarding tours and identity documents. | Tours: the app keeps them on the phone. Identity documents: with I3 |

Changes for the app in registration (beyond G1 to G10):
- Registration replies with the session (`accessToken`, `refreshToken`, `user`) so the app does not sign in again.
- `username`, `sex`, `bird_date`, `pp_link`, `cover_link`, `activity_area`, `debut_exp`/`fin_exp` are gone: the schema has no column for them.
- `address` text becomes a `place` the app picked from search (label, coordinates, country); the API no longer geocodes.
- `mobile {deviceToken...}` leaves registration; the app calls `PUT /me/devices` (E2) after it.
- NEQ is no longer stored on a salon.
- `referralCode` stays, an invalid code never blocks registration.

Built shapes (camelCase, all return `201 { user, accessToken, refreshToken, expiresIn }`, rate limit
policy `register`):
- **Client:** `email`, `password` (8 to 128), `countryCode` (must exist in `countries`), `language` (`fr` or
  `en`), optional `firstName`, `lastName` and `referralCode`.
- **Hairdresser:** `email`, `password`, `firstName`, `lastName`, `countryCode`, `language`, optional `phone`
  (E.164; nobody needs one since 2026-12-24, calls go through the app), plus `serviceMode`, `place { label, latitude, longitude,
  countryCode, googlePlaceId? }`, optional `travelFee` (Money), `bio`, `weeklyHours [{ weekday,
  startTime, endTime }]`, `services [{ hairstyleId, price (Money), durationMinutes }]`.
- **Salon owner:** the hairdresser's personal fields plus `salon { name, description?, phone?, email?, place,
  openingHours [{ weekday, startTime, endTime }], services? }`. A salon without an email shows none:
  the owner's stays private. `services` are those of a hairdresser, so the salon goes live with them.
- Errors: `auth.email_taken` (409), `registration.country_unsupported`,
  `registration.unknown_hairstyle`, `registration.currency_mismatch` (422), `plan.limit_reached` (403),
  `common.validation_failed` with per-field errors (422), `common.too_many_requests` (429).
- Everything is written in one transaction. The timezone of a place is computed from its coordinates.
- More changes for the app: `selectedHairstyles` (ids) becomes `services` with a price and a
  duration, because the new hairstyle catalogue has no average price or time to copy; `selectedDays`
  (ints) and `days_of_week` become `weeklyHours` with weekday names; the minimum password is 8, not 6;
  prices must use the currency of the place's country; the hairdresser starts on the free plan
  without any row (there is no subscription until they pay).
- Not done yet in registration: the welcome email and the email-confirmation code (A7, needs the
  email provider), loyalty points for registering and the referral reward (C7 and C8).

**A10. My profile** (built 2026-12-22): `PUT /users` and `PUT /users/image` -> `GET` and `PUT /api/v2/me/profile`.
- Profile: `{ id, email, firstName, lastName, phone, countryCode, language, role, emailVerified, avatarUrl, hairdresser }`;
  `hairdresser` is `{ serviceMode, travelFee, bio, place }`, null for the other roles.
- `PUT` takes only what changes: `firstName`, `lastName`, `phone`, `language`, `avatarFileId`, `hairdresser { serviceMode,
  travelFee, bio, place }`. It answers the whole profile.
- The picture is uploaded first (D4), then its `fileId` is sent as `avatarFileId`; `null` removes it. One request, no longer two.
- The address of a client is `PUT /me/home` (C1). The email and the country cannot be changed here.
- A workplace stays in its currency (`profile.currency_change`), because the prices are in it.
- After a language change, error messages follow at the next token refresh; emails and pushes follow at once.

### Wave B. Browse

**B1. Reference data** (built): `GET /api/v2/hairstyles` and `GET /api/v2/countries`, both public (sign-up
needs them before an account exists). Schema: `hairstyles`, `hairstyle_images`, `files`, `countries`.

Old shape (captured 2026-12-22): `GET /hairstyles?page&limit&nom` replied `{ data: [{ id, nom, prix_moy,
temps_moy, description, images }], currentPage, totalPages, totalElements, ... }`.
- `GET /hairstyles?offset&limit&search&type` replies `{ items: [{ id, name, description, type, images }],
  total, hasNext }`, sorted by name, official hairstyles only. `nom` becomes `search`; `page` becomes
  `offset` (G8). `type` is new: `braided`, `unbraided` or `other` (was `TypeCoiffure`). `images` is still a
  list of URLs.
- **`prix_moy` and `temps_moy` are gone:** the schema gives an official hairstyle no price or duration;
  those belong to a hairdresser's service. The app shows the average price in
  `discover_hairstyle_picker.dart` and must hide it.
- The old filters `prix_min`, `prix_max`, `temps_min`, `temps_max` are gone for the same reason. The app
  never sent them. `GET /hairstyles/all` and `GET /hairstyles/{id}` are dropped: the app never calls them.
- `GET /countries` (new) replies `[{ code, dialCode, currency }]`. The app has this list in its code
  (`shared/util/country.dart`), including the **US, which the API refuses at registration** (section 7,
  question 6).
- **No `GET /places/search`:** the app never calls `/cities` or `/autocomplete`; it asks Google Places
  directly and sends the chosen place (A2). Add it only if the Google key must leave the app.
- **Picture URLs:** public pictures are `FILES_PUBLIC_URL` + storage key; imported pictures keep their old
  absolute URL until they are copied. Private files will need signed URLs instead.
- **`GET /hairstyles/usual-prices?countryCode=`** (new, public, 2026-12-24): `[{ hairstyleId, price, durationMinutes }]`,
  the median of what hairdressers and salons of that country ask, rounded to 5.00 (500 XAF) and 15 minutes. It
  fills in the prices at sign-up, in place of `prix_moy` and `temps_moy`. Hairstyles nobody offers are left out,
  and people who left or closed salons do not count.

**B2. Hairdressers list and search** (built): `GET /api/v2/hairdressers`, public. One route replaces
`GET /users/hairdressers`, `/users/list/hdrs`, `/users/list/hdrs/hstl` and the three home feeds
`/users/hairdressers/recommended`, `/trending` and `/new`.

| Old (captured 2026-12-22) | New |
|---|---|
| `/users/hairdressers?nom&hairstyle&date_dispo&mobility&lat&lng&distance` | `search`, `hairstyleId`, `availableOn`, `mode`, `latitude`, `longitude`, `radiusKm` (default 20) |
| `/users/list/hdrs` (used for a count) | `total` in every page |
| `/users/list/hdrs/hstl?id` | `hairstyleId=...&includeSalonStaff=true`; `services` then holds only that hairstyle, with its price |
| `.../recommended`, `.../trending`, `.../new` | `sort=recommended`, `sort=popular`, `sort=newest` |

- Also new: `minRating`, `countryCode`, `salonId` (one salon's team), `sort=distance` and `sort=rating`.
  Each item has `hasPaidPlan` (trialing or active), so the app can mix it with `GET /salons`.
- **Salons are no longer mixed into this list** (`result_type` is gone): call `GET /salons` (B5) next to it.
- `hairstyle` was a name, `hairstyleId` is an id. `mobility` becomes `mode` (`client_home`, `pro_place`);
  a hairdresser who does both now matches either.
- `address` (free text) is dropped: the old backend ignored it. The country is no longer guessed from the
  IP; send `countryCode`.
- Kept rules: browsing shows independents with at least one service and hours to come; `search` (by name)
  skips that rule; salon staff are found through their salon.
- `availableOn` means "works that day" (hours, days off, approved time off). It does not look at bookings:
  free times are C1.
- "Recommended" puts paid plans first, then most completed bookings. The old feed showed *only* paid plans.
- "New" has no 14-day limit; use `joinedAt`. "Trending" may include people with no booking yet.
- Item: `{ id, firstName, lastName, avatarUrl, serviceMode, travelFee, place, distanceKm, rating:
  { average, count }, completedReservations, joinedAt, salon, serviceCount, services (first 5) }`.
  `average` is `null` without reviews (was 0). Salon staff show the place and prices of the salon.
- Gone, not in the schema: `username`, `cover_link`, `sex`, `bird_date`, `exp_years`, `activity_area` (use
  `place.label`), `is_pro`. **`email` and `phone` are no longer public.**
- No indexes were added for these queries (a migration needs approval); fine at today's size.

**B3. Hairdresser profile** (built): `GET /api/v2/hairdressers/{hairdresserId}` replaces `/users/hdrs?id`,
`/users/hairdressers/{username}` and the public use of `/tools/coiffure/list?id`;
`GET /hairdressers/{hairdresserId}/services/{serviceId}` replaces `/users/hairdressers/{id}/hairstyles/{styleId}`.
- The profile is the B2 item plus `bio`, `language`, `bookable` (has a service and hours; replaces
  `total_future_dispo > 0`), `weeklyHours` and **all** services.
- The second path part is the **service** id, not the hairstyle id. Lookup by username is gone.
- Blocked, suspended and deleted users, and staff of a closed or suspended salon, are `404`.

**B4. Gallery** (built): `GET /api/v2/hairdressers/{hairdresserId}/gallery` (was `/users/hairdressers/{id}/galery`)
and `GET /salons/{salonId}/gallery`, public, paged, oldest first. `DELETE .../gallery/{mediaId}` for the
hairdresser themself or the salon's owner (`204`; `403 auth.forbidden` for anyone else).
- Both galleries have the same item: `{ id, type: image | video, url, mimeType, uploadedAt }`. `fileUrl`
  and `image_url` become `url`; `createdDate` and `created_at` become `uploadedAt`.
- Gone, not in the schema: `fileName`, `caption`, `uploaded_by`, `uploader_name`, `sort_order`.
- Deleting removes the picture from the gallery, and erases the file unless something else uses it (D4).
- Uploading is the S3 presigned flow (D4).

**B5. Salons** (built): `GET /api/v2/salons`, `GET /salons/{salonId}` (was `/salons/{id}/public`) and
`GET /salons/{salonId}/services` (was `/salons/{id}/catalog`), all public.
- The list takes the B2 filters that make sense for a salon: `search`, `latitude`, `longitude`, `radiusKm`,
  `countryCode`, `hairstyleId`, `minRating`, and `sort` (`rating` by default, `recommended`: paid plans
  first, then the best rated, `distance`, `newest`, `name`). It replaces the salon rows that were mixed into `/users/hairdressers`.
- Item: `{ id, name, logoUrl, coverUrl, place, distanceKm, hasPaidPlan, rating, serviceCount, services (first 5) }`.
  `hasPaidPlan` is about the owner's plan. `pp_link` becomes `logoUrl`, `cover_link` becomes `coverUrl`. The rating was always `null` in the old
  search; it is now computed from the reviews of the salon's bookings.
- Profile: the item plus `description`, `phone`, `email`, `openingHours`, `hairdressers` and all `services`.
  `openingHours` is one row per open period (`{ weekday, startTime, endTime }`, two rows for a lunch
  break); a day without a row is closed. The old `{ day, is_closed, hours }` text is gone.
- `hairdressers[].available` is gone (free times are C1). `specialties` are the names of the services the
  hairdresser does in this salon.
- Services are a flat list: **categories are gone** (section 7, question 3). `basePrice` becomes `price`;
  each hairdresser has their own `price` and `durationMinutes`.
- Closed and suspended salons, and salons whose owner is blocked, are `404`.

**B6. Reviews, read side** (built): `GET /api/v2/hairdressers/{hairdresserId}/reviews` (was
`/note-coment/hairdresser?id`), `GET /salons/{salonId}/reviews` and `GET /salons/{salonId}/reviews/summary`,
all public. The lists are paged, newest first, with an optional `rating` filter (1 to 5).
- Both lists have the same item: `{ id, rating, comment, createdAt, client: { firstName, lastName,
  avatarUrl }, hairdresser: { id, firstName, lastName }, hairstyleName, reply: { body, repliedAt } | null }`.
  `note` becomes `rating`, `commentaire` becomes `comment`, `service_name` becomes `hairstyleName`.
- **The client's email, username and id are no longer public.** A deleted client has an empty name: the app
  should show its own "deleted user" text.
- The average is not in the lists (`note`, `avg_note`): it is `rating` on the profile, or the summary.
- Summary: `{ average, total, distribution: { "1": n, ... "5": n } }` (`average_rating` becomes `average`,
  `null` without reviews).
- The review id is its reservation id. A review belongs to one finished reservation; the old data had many
  reviews with no booking (not imported), and the new API never allows one without a booking.
- A hairdresser's reviews include those from salon bookings; a salon's are only its own bookings.
- `/salons/{id}/reviews/manage` and the reply are wave F.

**B7. Favourites** (built): `GET /api/v2/me/favorites` (was `GET /tools/favorite`), `PUT /me/favorites/{hairdresserId}`
(was `PUT /tools/favorite/add`) and `DELETE /me/favorites/{hairdresserId}` (was `PUT /tools/favorite/remove`),
for clients only. Schema: `hairdresser_favorites` (new, migration `0005`, decided 2026-12-22).
- The list is a page of B2 items, by name (was a bare array). `cover_link` and `email` are gone, as in B2.
- `PUT` and `DELETE` take no body, answer `204`, and can be repeated safely. Saving an unknown or hidden
  hairdresser is `404`.
- A hairdresser who is blocked is left out of the list and comes back when unblocked. Deleting an account
  removes its favourites on both sides (A9).
- Only hairdressers can be saved, not salons, as before.
- **For the import:** old favourites are in `Client.fav_list`, a comma-separated list of user ids. The import
  reads them; those of people who are not imported hairdressers are left out.

**B8. Announcements** (built): `GET /api/v2/announcements` (was `/annonces/all`), public. Still a bare array:
the active announcements, newest first, at most 50.
- Item: `{ id, title, body, closingText, createdAt, images }`. `content` becomes `body`, `endMessage`
  becomes `closingText`, `createdDate` becomes `createdAt`. `images` is still a list of URLs, in order.

**B9. Style recommendations** (built 2026-12-26, no schema change): `GET /api/v2/recommendations/hairstyles`, clients only. New:
the old backend had nothing like it.
- Query: `latitude` and `longitude` (together), `radiusKm` (default 20), `limit` (default 10, at most 50). Without a point it
  looks around the client's home, then in their whole country; `area` says which (`point`, `home`, `country`).
- Answer: `{ area, items }`, best first, each hairstyle once: `{ id, name, type, images, bookedBefore, reasons, basedOn,
  hairdresserCount, bestOffer }`. `reasons` are codes, the app writes the sentence; `basedOn` is the past hairstyle behind it.
- Not a page: no `offset`, no `total`. Paid plans change nothing here.
- Left out: services longer than every working period (hairdresser and salon hours together), staff of a salon whose owner is
  blocked or suspended, and hairdressers whose latest rating from this client was 1 or 2 stars, however old. Free slots are
  not checked: someone fully booked is still shown.

### Wave C. Book

**C1. Client home places.** New contract, needed because the old API took a text address:
`GET/PUT /me/home` (client_homes). The app sends a place picked from search (coordinates and label).
- Built 2026-12-22. `PUT` takes `{ label, latitude, longitude, countryCode, googlePlaceId? }`; both answer
  `{ place }`, where `place` is null until the client gives an address. The server works out the timezone.

**C2. Availability, read side** (`GET /tools/dispo` as read by clients,
`GET /salons/{id}/availability/merged`, `.../merged/dates` -> `GET /hairdressers/{id}/availability?from&to&hairstyleId`,
`GET /salons/{id}/availability?...`).
- Schema: `calendars`, `calendar_weekly_hours`, `calendar_days_off`, `calendar_special_hours`,
  `reservations`, `time_off`.
- Notes: the app no longer receives stored slots; the API returns the free start times computed from
  weekly hours, days off, special hours, time off and existing bookings, for the hairstyle's duration.
  This is the biggest change in the whole move. Weekday numbering is never exposed (names only).
- Built 2026-12-22. `GET /hairdressers/{id}/availability?hairstyleId&from&to` answers
  `{ timezone, durationMinutes, days: [{ date, times: ["...Z"] }] }`; `GET /salons/{id}/availability` takes an
  optional `hairdresserId` and its times are `{ startsAt, hairdresserIds }`. Dates are those of the place, 92 days
  at most, and days with no free time are left out. `.../merged/dates` is gone: the same answer gives the dates.
- Start times are one hour apart from the start of each shift, as in the app today, but the server decides now.
- Salon staff work their own hours while the salon is open. Staff without hours follow the salon's. The salon's
  days off close everybody.
- A new time proposed for a booking (C5) is kept free for it.

**C3. Create a reservation** (`POST /tools/reservation` -> `POST /reservations`). Schema: `reservations`,
`coupon_redemptions`, `promo_code_redemptions`, `conversations` (one chat per reservation).
- Built 2026-12-22. Body: `{ hairstyleId, hairdresserId?, salonId?, startsAt, mode, couponCode?, promoCode? }`.
  Price and duration come from the service, never from the request.
- With only `salonId`, the salon's free hairdresser with the fewest bookings that day gets it (as before). The old
  fallback that invented a slot outside the staff's hours is gone.
- A home visit goes to the address saved with `PUT /me/home`; the app sends no address and no `placeId`.
- The answer is the whole reservation (same shape as C4), with `conversationId`. The booking, its discount, its chat
  and the hairdresser's notification are saved together or not at all.
- Errors: `reservation.overlap`, `.time_unavailable`, `.hairdresser_full` (monthly limit of the plan, counted in the
  month of the appointment; salon staff use the salon owner's plan), `.mode_unavailable`, `.home_required`,
  `.home_too_far`, `discount.invalid`, `discount.minimum_not_reached`.
- A promo code works once per client. Booking without an account (website only, never in the app) is not moved.
- The hairdresser gets a push and an email (E2).

**C4. My reservations** (`GET /tools/reservation`, `GET /salons/{id}/reservations`,
`.../today`, `.../{id}` -> `GET /reservations` with filters, `GET /reservations/{id}`;
salon views stay under `/salons/{id}/reservations`).
- Notes: statuses follow G3. Old "awaiting payment" no longer exists (no payments). `updated` becomes
  the `rescheduling` flow (C5).
- Built 2026-12-22. `GET /reservations` serves clients, hairdressers and salon owners: the role decides which bookings.
  Filters: `status` (several, comma-separated), `from`, `to` (instants), `order` (`desc` by default), `offset`, `limit`.
  `GET /salons/{id}/reservations` adds `hairdresserId`; `.../today` is the same call with `from` and `to`, and
  `/salons/{id}/reservations/{id}` is `GET /reservations/{id}`.
- Each side sees the other's name, picture and phone. Email addresses are no longer sent. `hairdresser.phone` is null
  until the booking is accepted (and again once refused or cancelled), and is the salon's number for a salon booking (2026-12-22).
- Someone else's booking answers 404.

**C5. Change a reservation:** accept, refuse, cancel, complete, mark no-show, propose a new time, accept
or refuse the proposal (`PUT /salons/{id}/reservations/{id}/status` and the hairdresser calls in
`/tools/reservation`). New: `POST /reservations/{id}/accept`, `/refuse`, `/cancel`, `/complete`,
`/no-show`, `POST /reservations/{id}/reschedule-proposal`, `POST .../reschedule-proposal/accept`,
`.../refuse`. Schema: `reschedule_proposals`, `reservation_cancellations`.
- Notes: **check-in and check-out are removed** (the app calls `.../check-in` and `.../check-out`; they
  have no contract). A cancellation records who cancelled and why; a system cancellation (nobody
  answered) has no user and feeds the penalty rule.
- Built 2026-12-22. Every action answers the whole reservation. `/cancel` takes `{ reason? }`, `/reschedule-proposal`
  takes `{ startsAt, reason }`; the others take no body.
- Hairdresser and salon owner: accept or refuse while `pending`; complete or no-show once an `accepted` appointment
  has started; propose a new time while `accepted` (a new proposal replaces the last). Client: accept or refuse
  the proposal. Both sides can cancel until the end. The wrong moment answers `reservation.status_conflict`,
  `.already_started` or `.not_started`.
- A proposed time must now be free and inside working hours. Refusing a proposal ends the booking as `refused`, as
  before.
- A refused or cancelled booking gives its coupon or promo code back (new).
- By themselves (2026-12-22): a request nobody answered is cancelled by the system at the time of the appointment; a
  new time the client never answered becomes `refused`; an accepted appointment completes 24 h after its start
  (`reservation.auto_complete_hours`).
- Three requests in a row without an answer suspend the hairdresser for 7 days (`penalty.unanswered`), as before. The
  count is read from the bookings, not stored, and starts again after a suspension.
- Appointment reminders: see E2.

**C6. Rate a reservation** (`POST /note-coment/by-reservation` -> `PUT /reservations/{id}/review`).
Schema: `reviews`. One review per finished reservation, rating 1 to 5.
- Built 2026-12-22. Body `{ rating, comment? }`, answers the review. Sending it again replaces it (new: before, each call
  added one more), and keeps its date and the reply. Only a `completed` booking: otherwise `reservation.status_conflict`.
- The link in the review email that worked without signing in is not moved.

**C7. Coupons and loyalty** (`GET /coupons/my-coupons`, `POST /coupons/check-generate` -> `GET /me/coupons`,
`GET /me/loyalty`, `POST /me/loyalty/rewards/{id}/redeem`). Schema: `loyalty_rewards`,
`loyalty_point_entries`, `coupons`, `coupon_redemptions`. Notes: the points balance is computed from
entries, not stored.
- Built 2026-12-22. `GET /me/coupons` lists the usable ones, in pages. A coupon has `discountType`, `percentOff` or
  `amountOff`, `minAmount`, `maxDiscount`, `validFrom`, `validUntil`. No more `clientId`, `couponRuleId`, `isUsed`.
- `GET /me/loyalty`: `{ points, rewards }`. The client chooses a reward and **pays with points** (new: coupons used to be
  created by themselves and cost nothing, so the same points gave coupons again and again). `check-generate` is gone.
- Points (`loyalty.points` in `settings`): 15 for registering, 10 for a completed booking, 5 for a review.
- `loyalty_rewards` starts empty. The old rules were 100, 200, 300, 500 and 1000 points.
- Coupons, promo codes and rewards have a `currency_code` (decided 2026-12-22). Only a plain percentage may leave it
  empty and works everywhere; anything with an amount works for bookings in its currency, otherwise
  `discount.wrong_currency`. A client is only offered the rewards of their country's currency.

**C8. Referral** (`GET /referral/my-code`, `/my-stats`, `/verify` -> `GET /me/referral`,
`GET /referral-codes/{code}`). Schema: `referral_codes`, `referrals`.
- Built 2026-12-22. `GET /me/referral`: `{ code, referredCount, rewardedCount }`. The list of recent events is gone.
- `GET /referral-codes/{code}`: `{ isValid }`, without signing in. Codes no longer expire or run out, so no `reason`.
- The sponsor gets 20 points when the person they referred completes a first booking (`loyalty.points`). Before, the rule
  existed but the points were never given.

### Wave D. Work as a hairdresser

**D1. Own services** (`GET /tools/coiffure/list`, `DELETE /tools/coiffure?id=` and the app's create/update
calls -> `GET/POST /me/services`, `PUT/DELETE /me/services/{id}`). Schema: `hairdresser_services`,
`hairstyles` (custom ones). Notes: price and duration are required (no more empty durations).
- Built 2026-12-22. `POST` takes `{ price, durationMinutes }` with either `hairstyleId` (catalogue) or
  `hairstyle: { name, description?, type? }` (their own). `PUT` takes the same without `hairstyleId`; the name of a
  catalogue hairstyle cannot change (before, it could). Pictures have their own call (D4).
- As before: salon staff cannot add services (`service.managed_by_salon`), no two services with one name
  (`service.already_offered`), the plan limits how many (`plan.limit_reached`, resource `services`).
- Deleting a service keeps past bookings, and the hairstyle they show.

**D2. Own availability** (`GET/POST/PUT/DELETE /tools/dispo`, `POST /tools/dispo/weekly` ->
`GET/PUT /me/availability/weekly`, `POST/DELETE /me/availability/days-off`,
`POST/DELETE /me/availability/special-hours`). Notes: weekly hours no longer expire, and dated slots
become special hours; the app edits rules, not thousands of generated slots.
- Built 2026-12-22. `GET /me/availability`: `{ timezone, weeklyHours, daysOff, specialHours }`. Changes are
  `PUT /me/availability/weekly` (the whole week), and `PUT` or `DELETE` on `/me/availability/days-off/{date}` and
  `/me/availability/special-hours/{date}`: the date is the key, there are no ids. Each answers the whole availability.
- On one date, a day off wins over special hours, which replace the weekly ones. Bookings already made stay.
- Hours of one day may not overlap. This now also applies when registering.

**D3. Own bookings** is C4/C5 seen from the hairdresser side (same endpoints, role decides the view).

**D4. Uploads:** `POST /files/uploads` returns a presigned S3 URL and creates the `files` row;
`POST /me/gallery`. Replaces `/upload` and the old multipart routes.
- Built 2026-12-22. Three steps for the app: `POST /files/uploads` `{ mimeType, sizeBytes, visibility? }` ->
  `{ fileId, uploadUrl, headers, expiresAt }`; `PUT` the bytes to `uploadUrl` with those headers within 10 minutes;
  then give the `fileId` to the call that uses it.
- JPEG, PNG, WebP up to 10 MB, MP4 and MOV up to 100 MB (setting `upload.max_bytes`). HEIC, GIF, AVIF and SVG are
  refused: the app converts first. It should also strip the GPS position from photos; the server never sees the bytes.
- `POST /me/gallery` `{ fileId }` returns the gallery item. The plan limits how many (resource `photos`; for salon
  staff the plan of the salon counts). Deleting stays `DELETE /hairdressers/{id}/gallery/{mediaId}` (B4).
- `PUT /me/services/{serviceId}/images` `{ fileIds }` (up to 5) sets the pictures of their own hairstyle; those left
  out are removed. In `/me/services`, `images` is `[{ id, url }]`.
- Errors: `file.too_large`, `file.wrong_type`, `file.not_uploaded`, `plan.limit_reached`.
- A file nothing uses is erased from the storage: a day after its upload, or right after it was removed.
- Files stay on Google Cloud Storage, reached with the S3 protocol (decided 2026-12-22), so moving needs settings only.
  **Before going live:** a bucket with public reading, an HMAC key, and one real upload and delete against it.
- **Imported pictures** still live in the old bucket. Their row stays when nothing uses them, also after an account is
  deleted, because it is the only record of what to erase there. Finish this when the old pictures are copied.

**D5. Stats** (`GET /tools/stats/overview` -> `GET /me/stats`): computed from reservations and reviews.
- Built 2026-12-22. `?period=week|month|year`. Same content as before, plus the rating of the period. Amounts are money
  objects, `trendPct` is `trendPercent`, `reservations` has `byStatus`, `datetime` is `startsAt`.
- Days follow the timezone of the place, weeks start on Monday, and discounts are taken off the revenue.
- Paid plans only, as before: `plan.upgrade_required` (was `PRO_ONLY`). For salon staff the plan of the salon counts.

### Wave E. Talk and be told

**E1. Chat** (`/chat/conversations`, `.../messages`, `.../read` kept, plus Socket.IO for live messages).
Schema: `conversations`, `conversation_participants`, `messages`, `message_attachments`. Notes:
conversations are per reservation; unread counts are computed from `last_read_at`; attachments (images,
audio) go through the upload flow.
- Built 2026-12-22 (REST part). The push came with E2.
- `POST /chat/conversations` is gone: every booking has its chat, its id is `conversationId` on the reservation. One
  chat per reservation; before, one per client and hairdresser. The salon owner takes part in salon bookings, as before.
- `GET /chat/conversations` (paged, latest first, only chats with a message) and `GET /chat/conversations/{id}`:
  `{ id, reservation: { id, status, startsAt, timezone, hairstyleName }, participants: [{ id, firstName, lastName,
  avatarUrl, lastReadAt }], lastMessage, unreadCount, createdAt }`. `unreadCount` is the caller's own number.
- Message: `{ id, conversationId, senderId, body, attachments, sentAt }`. `content` is `body`, `createdAt` is `sentAt`. No `status` or
  `readAt`: a message is read by someone when `sentAt <= lastReadAt` of that participant.
- `GET .../messages?before={messageId}&limit=` answers `{ items, hasNext }`, newest first. It has no `offset` or `total`,
  because new messages would shift the pages. `POST .../messages` takes `{ body?, fileIds? }`; the sender is who is signed in.
- Attachments: up to 10 images or videos a message, uploaded first (D4) with `visibility: 'private'`. They are read as
  `[{ id, type, mimeType, url, expiresAt }]`. The link works for an hour and changes each time, so the app caches by `id`
  and asks for the messages again when it expired. Before, a picture was a message of type `image` with a link as text.
- Chat files are in a second bucket without public reading (`STORAGE_PRIVATE_BUCKET`; create it before going live).
  Deleting the message erases them. Audio is not accepted yet.
- **Live events** (Socket.IO, same address as the API, path `/api/v2/socket.io`). The access token goes in the handshake's
  `auth: { token }`, no longer in the address, where logs would keep it. Give `auth` as a function that reads the current
  token: the server drops the connection when the token expires, and the client reconnects with the new one.
  A refused token is a `connect_error` with the message `auth.unauthenticated`.
- The server sends `chat:message` (the message, to all participants, the sender's other devices too),
  `chat:message-deleted` `{ conversationId, messageId }`, `chat:read` `{ conversationId, userId, lastReadAt }` and
  `chat:typing` `{ conversationId, userId }`. Gone: `chat:new-message`, `chat:message-sent`, `chat:error`, `chat:conversations-update`.
- The app sends only `chat:typing` `{ conversationId }` (at most one a second counts). Sending and reading go through the API,
  so there is one set of rules. Events can be lost: load the chat again after every reconnection.
- `PUT .../read` takes `{ lastMessageId }`, the newest message on screen. `GET /chat/unread` gives the badge number.
- `DELETE /chat/conversations/{id}` hides it for the caller until a new message; `DELETE /chat/messages/{id}` removes
  one's own message. Someone else's chat is `common.not_found`.

**E2. Devices and notifications** (`POST /notification/initialize` -> `PUT /me/devices`;
`GET /notifications`, `PUT /notifications/{id}/read`). Schema: `devices`, `notifications`,
`profile_reminders`. FCM sends in the recipient's language; dead tokens are removed.

*Part 1, built 2026-12-22: phones, pushes, the list.*
- `PUT /me/devices` `{ deviceId, platform: android | ios | web, pushToken }` after sign-in and whenever Firebase gives a
  new token; `DELETE /me/devices/{deviceId}` before signing out. A phone belongs to whoever signed in on it last.
- `GET /notifications` (paged, newest first): `{ id, kind, reservationId, title, body, createdAt, readAt }`, written in the
  user's language. `GET /notifications/unread`, `PUT /notifications/{id}/read`, `PUT /notifications/read` (all),
  `DELETE /notifications/{id}`, `DELETE /notifications` (all). The app kept this list on the phone; now it follows the user.
- A push carries `data: { type, notificationId, reservationId }`, where `type` is the `kind`; for a chat message
  `{ type: 'chat_message', conversationId, messageId }`. The app opens the screen from `type`. `action`, `notification_type`,
  `offer_id` and the whole reservation as JSON are gone.
- Kinds: `appointment_requested`, `_accepted`, `_refused`, `_cancelled`, `_reminder`, `reschedule_proposed`,
  `service_ended`, `offer_received`, `offer_accepted`, `offer_chosen`, `search_closed`.
- An open app also gets the live event `notification:new` with the same item; match by `id` to not show it twice.
- Chat pushes leave after 5 seconds and only to those who have not read the message, so `chat:viewing` is gone. A newer
  message replaces the older one of the same chat on the phone.
- No price, phone number, family name or address in a push: it shows on a locked phone.

*Part 2, built 2026-12-22: what is sent by itself, and emails.*
- Appointment reminder to both, 6 h before (`reservation.reminder_hours`). If that is at night it goes at 22:00 the evening
  before (before: at 2 in the morning for an 8 o'clock appointment). A moved or cancelled appointment is not reminded.
- An unanswered request is pushed again after 1 h and 3 h, as before; an accepted offer the client has not looked at, after
  10 and 20 min (before: every 5 min, six times). `reservation.nudge_minutes`. A nudge has the same `notificationId`.
- The client is told of the first yes only. For the next ones the open app gets `search:changed` `{ reservationId }`.
- Quiet hours (`notification.quiet_hours`, 22 to 7 at the place): searches and nudges wait for the morning unless that is
  too late. What a person does (a request, an answer, a message) is always told at once.
- Emails with the same text: request, confirmed, refused, cancelled, new time, reminder, review, chosen. Whoever acted gets
  none (before: the hairdresser was mailed their own acceptance). An offer is mailed after 10 min if it still waits, only to
  a confirmed address.
- Gone: "confirm the end of the service", one hour after the start; appointments complete by themselves.

*Images, built 2026-12-22.*
- Notifications have `imageUrl` (or null): the hairstyle's picture, in the list, the push and the email. A chat push shows
  the sender's profile picture, never a picture sent in the chat, because it shows on a locked phone.
- **For the app.** Android shows the picture by itself when the app is closed. iPhone needs a *Notification Service
  Extension* in the Xcode project (Firebase documents it); without it the text shows alone. With the app open, pass
  `imageUrl` to the local notification (`bigPicture`). `aps.category` is the `type`, for action buttons later.
- Pushes use the app's `basic_channel` on Android. Phones refuse pictures over about 1 MB and iPhones refuse WebP.

*Part 3, built 2026-12-22: about the account, not a booking.*
- Pushed and mailed, but not in `GET /notifications`. The push has only `data.type`: `welcome`, `account_suspended`,
  `account_reactivated`, `profile_incomplete` (the app opens the profile).
- Welcome: 2 minutes after registration, so the app has time to send `PUT /me/devices`.
- Suspension for unanswered requests: now also a push. When it ends: told, unless an administrator changed it.
- Incomplete profile (picture, services, hours, gallery): Mondays 09:00 UTC, every 21 days, five times at most, as before;
  new: also pushed, and salon team members are left out because the salon manages their services. `profile.reminders`.
- The "nag" pushes of the old marketing job are replaced by this one reminder.

*Still to do,* with their waves: salon team (F), subscriptions, identity checks, orders.

**E3. Search for another hairdresser** (the old "broadcast", reassignment of a booking). **Built right after
C5** (decided 2026-12-22), because it is part of what happens to a booking. Schema: `reservation_searches`,
`search_offers`, `reservation_cancellations`; no schema change needed.

*What it does, kept from the old backend.* A client books one hairdresser. If she does not answer in time, nearby
hairdressers who do the same hairstyle and are free at that time get an offer. The client sees only those who
accepted, picks one, and the others are told it is taken. The search widens from 5 to 30 km in steps of 5, even
after a first yes, so the client has a real choice. A hairdresser is never penalised for declining or ignoring an
offer; only the original one can be, for not answering. Only independents and official hairstyles take part.

*What changes, and why.*

| Old | New |
|---|---|
| Timers in the memory of one process, rebuilt at each start: only one server can run | pg-boss jobs saved in PostgreSQL **in the same transaction as the booking**: they survive a restart and run once with any number of servers |
| Choosing = reserve the offer, create the booking, then a second transaction, with retries and repairs for half-done choices | One transaction: lock the search, cancel the original booking, create the new one as `accepted`, move the coupon, close the search. It all happens or nothing does |
| Overlap checked by queries, which could miss some double bookings | The `reservations_no_overlap` rule decides. If the slot was taken meanwhile, that offer closes and the client picks another |
| A refusal is not a reason to start a search | A refusal starts the search at once instead of waiting for the delay |
| Distance from the original hairdresser, even for a home visit | Distance from where the appointment happens (`reservations.place_id`): the client's home for a home visit |
| All times read as Toronto time | UTC instants; quiet hours use the timezone of the place |
| Settings copied onto each search so a change cannot disturb it | Each job carries its own radius, planned when the search opens. Same protection, no extra columns |
| Live messages carry data and a revision number | A live message only says "this search changed"; the app reads the current state |

*Timing* (one `settings` row, `reservation_search`; defaults are the old ones): start 4 h after the booking, or at
once when the appointment is too close; never later than 2 h before the appointment; search for 40 min; at most 10
open offers per search and 3 per hairdresser; no push between 22:00 and 07:00 unless waiting would miss the
deadline. A decline frees a place, which is given to the next nearest. The search ends early when nobody is left.

*Jobs:* `search.open`, `search.widen` (one per step), `search.close`, `offer.email` (10 min, if unanswered). Each
one checks the current state first and does nothing when it no longer applies, so running twice is harmless.

*Who wins a race:* every change locks the reservation row first. If the original hairdresser accepts while the
client is choosing, the first to commit wins and the other gets a clear error code.

*Endpoints* (old `/reservation/broadcasts`, `/reservation/broadcast-offers/...`):
`GET /reservations/{id}/search` and `POST /reservations/{id}/search/choose` for the client;
`GET /me/search-offers`, `POST /me/search-offers/{reservationId}/accept` and `/decline` for the hairdresser.
`seen` and the reminder counters are gone (not stored).

*Built 2026-12-22:*
- `POST /reservations/{id}/search/stop` was added: the client ends the search and keeps waiting for the first
  hairdresser.
- `choose` takes `{ hairdresserId }` and answers the new reservation, which has its own id and its own chat. The old
  one becomes `cancelled` by the system, or stays `refused`. Choosing the same person twice gives the same booking.
- After a refusal the discount stays with the booking while the search runs. It then moves to the new booking, worked
  out again on its price, or goes back to the client.
- An invited hairdresser sees the client's first name, the distance and their own price; the address and the family
  name come once they are chosen. The same time cannot be promised to two clients.
- New codes: `search.closed`, `search.already_answered`, `search.offer_unavailable`.
- Pushes, quiet hours and offer emails: see E2.

### Wave F. Run a salon

**F1. Salon profile and onboarding** (`GET /salons/my-salon`, `PUT /salons/{id}`) -> `GET /me/salon`, `PUT /salons/{id}`.
- Built 2026-12-22. `GET /me/salon` answers the owner and the team: the salon, its `status`, `openingHours` and
  `access { isOwner, role, memberStatus }` (was `access { role, level, is_owner, hdrs_id }`). No salon is `common.not_found`.
- `PUT /salons/{id}`, owner only: any of `name`, `description`, `phone` (E.164), `email`, `place`, `logoFileId`,
  `coverFileId` (`null` removes it). The address is a `place` picked from search, no longer a text. It replaces
  `POST /salons/{id}/photo/{logo|cover}`: upload with D4, then send the `fileId`. Opening hours move to F5.
- A salon cannot move to a country with another currency (`salon.currency_change`). Bookings keep the place they had.
- `POST /salons/{id}/gallery` `{ fileId }`, by the owner or an active member, as before; the owner's plan limits how many
  (new). Only the owner deletes (before: members deleted their own). Captions and reordering are gone.

**F2. Team and roles** (`/salons/{id}/hairdressers`, `.../role`, `.../approve`, `DELETE ...`, `/roles`, `/leave`).
- Built 2026-12-22 in `src/salon-team/`. **Only the owner manages a salon** (decided): the roles are the four of
  `staff_roles` (`apprentice`, `junior_stylist`, `stylist`, `senior_stylist`) and give no rights. `manager` and
  `receptionist` are gone; the import turns them into `junior_stylist`. `GET /salons/{id}/roles` is gone: the list is fixed.
- `GET /salons/{id}/hairdressers?status&role&search&offset&limit` and `.../{hairdresserId}`: owner and active members.
  `contact { email, phone }` and `reservations { completed, noShow, upcoming }` (at this salon) are `null` unless the
  caller is the owner or that member. Revenue comes with F6. `professional_title`, years of experience, `source`,
  `username` and notes are gone; `specialties` are the names of the salon services they do.
- Owner: `POST .../approve` (the member then gets every salon service at its default price), `.../suspend`,
  `.../reactivate`, `PUT .../role { role, reason }`, `DELETE ...` (also turns down a pending one). A wrong status is
  `salon.member_status_conflict`. The `team_members` limit of the owner's plan counts active members (`plan.limit_reached`).
- `POST /salons/{id}/leave` for the member. Leaving and removing answer `{ cancelledReservations }`: their bookings to come
  at the salon become `cancelled` (was `refuse`), discounts go back and the clients are told. Their other bookings stay.
- A suspended or pending member keeps working on their own account, as before.
- New: push and mail to the member (approved, suspended, reactivated, removed) and to the owner (left). Every change is
  kept in `audit_log` for F8.
- `POST /salons/{id}/employees` `{ firstName, lastName, email, phone?, language?, role? }` (built 2026-12-22) answers the
  member, active at once. No `temp_password` nor `welcome_email_sent`: the mail tells the employee to use "forgot
  password" with their address, so only they know the password. `pp_link` and `notes` are gone. The country and place are
  the salon's. A phone number may be shared, as at registration; a known email is `auth.email_taken` (invite them, F3).
- A password reset now also confirms the email address, since the code came by mail.

**F3. Invitations** (`/invitations/...`): `salon_invitations`; only pending ones exist; expiry applies.
- Built 2026-12-22. An invitation has no id nor token: it is a salon and a hairdresser.

| Old | New |
|---|---|
| `POST /invitations/salons/{id} { hairdresserId }` | `POST /salons/{id}/invitations { hairdresserId }` (a UUID) |
| `GET /invitations/salons/{id}` | `GET /salons/{id}/invitations`: `{ hairdresser, expiresAt }`, owner only |
| cancel by the owner | `DELETE /salons/{id}/invitations/{hairdresserId}` |
| `GET /invitations/my-invitations` (bare array) | `GET /me/salon-invitations`: a page of `{ salon, expiresAt }` |
| `POST /invitations/{id}/accept`, `/reject` | `POST /me/salon-invitations/{salonId}/accept`, `/decline` (204) |

- Answered and expired invitations are not listed (`status` is gone). They last 7 days (`salon.invitation_days`).
- Whoever accepts is in the team at once (decided 2026-12-24; before, the owner approved them): the owner chose them by
  inviting them. Accepting drops their other invitations.
- `salon.already_invited`, `salon.already_in_a_team`; anything else that is not theirs or has expired is `404`.
- Invitable people are found by name with `GET /hairdressers?search=`; searching by email or username is gone.
- New: the owner is told of the answer, by push and mail like the invitation itself.
- **By email** (built 2026-12-24): the owner types an email, nothing else. The mail holds a link with a code in
  it; the person brings their own name and password, or the hairdresser account they have. `email_invitations`.
  - Owner: `POST /salons/{id}/email-invitations { email }` (again for the same email: a new code), `GET` (a page of
    `{ id, email, expiresAt }`), `DELETE .../{invitationId}`. A client's or an owner's email is `auth.email_taken`.
  - Whoever has the code: `POST /email-invitations/find { code }` answers `{ salon, email, hasAccount }`; then
    `POST /email-invitations/register { code, firstName, lastName, password, language }` (a session, like F1 sign-up, with
    the email confirmed) or, logged in as a hairdresser, `POST /email-invitations/accept { code }`.
  - A wrong, used or expired code is `salon.invitation_invalid`; a team that is full when they join is `salon.team_full`.
  - The link is `PUBLIC_URL/api/v2/join#CODE`: a small page that opens the app (`braidsbookpro://open/join/invitation#CODE`).
    Nobody types the code (2026-12-24), so production does not start without `PUBLIC_URL`.

**F4. Salon services** (`/salons/{id}/services`, `.../services/{id}/hairdressers`, pricing, `/catalog`):
`salon_services`, `salon_service_hairdressers`.
- Built 2026-12-22. Same bodies and rules as D1 (own services); the owner changes, the active team only reads.

| Old | New |
|---|---|
| `GET /salons/{id}/services` (team) | `GET /salons/{id}/services/manage`: the whole list. The public one stays `GET .../services` (B5) |
| `POST`, `PUT /salons/{id}/services[/{id}]` (multipart) | the same paths, JSON: `{ hairstyleId or hairstyle, price, durationMinutes }` |
| the `image` of a service, `DELETE .../image` | `PUT .../services/{id}/images { fileIds }` (up to 5, uploaded with D4) |
| `DELETE .../services/{id}` (hid it) | deletes it. Bookings already made stay |
| `PUT .../services/{id}/hairdressers { hairdresser_ids }` | the same path, `{ hairdresserIds }`: the whole list |
| `PUT .../hairdressers/{id}/services { service_ids }` | the same path, `{ serviceIds }`: the whole list |
| `POST .../hairdressers/{id}/services/{id}/pricing` | `PUT .../services/{serviceId}/hairdressers/{hairdresserId} { price, durationMinutes }` |
| `GET .../services/{id}/hairdressers`, `.../hairdressers/{id}/services` | in `services/manage`: `hairdressers [{ id, status, price, durationMinutes, ... }]` |

- Every hairdresser has a price of their own, as before. Those still at the salon's price or duration follow it when it
  changes; `price_source` is gone. To go back to the salon's price, send it.
- A new service has nobody: it cannot be booked until the owner says who does it (as before).
- Gone: categories a salon makes for itself (the hairstyle `type` replaces them), order, `subcategory`, `is_active`,
  `requires_consultation`. The plan limit (`services`) now refuses the next one instead of hiding the extra ones.

**F4b. Services proposed by the team** (`/service-submissions`, `/modification-request`): `service_proposals` (approved and
built 2026-12-22, migration 0007).

| Old | New |
|---|---|
| `POST /salons/{id}/service-submissions` (multipart) | `POST /salons/{id}/service-proposals { hairstyleId or hairstyle, price, durationMinutes, note, fileIds }` |
| `POST /salons/{id}/services/{id}/modification-request` | the same `POST`, with the `hairstyleId` of the service. Send both the price and the duration |
| `GET /salons/{id}/service-submissions?status` | `GET /salons/{id}/service-proposals`: only those waiting; a member sees their own (replaces `my-submissions`) |
| `POST .../{id}/approve { override_price, override_duration, admin_notes }` | `POST .../{id}/approve { price?, durationMinutes? }`; it answers the service |
| `POST .../{id}/reject { reason }` | the same; it answers nothing (204) |

- `current` is null for a new service; otherwise it has the price and duration of today (was `type`).
- An answered proposal is deleted: the answer and the reason go to the hairdresser by push and mail. `admin_notes` is gone.
- New: `DELETE .../{id}` takes a proposal back. One waiting proposal per hairstyle: `service.already_proposed`.
- Approving a new service counts in the plan limit (`plan.limit_reached`), and the hairstyle then belongs to the owner.

**F5. Salon hours, time off, availability** (`/opening-hours`, `/schedule`, `/time-off`, approve/reject):
`calendar_*`, `time_off`.
- Hours built 2026-12-22. A salon, and everyone in its team, has the same calendar as in D2 and the same calls: `GET`,
  `PUT .../weekly`, `PUT` and `DELETE .../days-off/{date}` and `.../special-hours/{date}`, each answering the whole.

| Old | New |
|---|---|
| `GET`, `PUT /salons/{id}/opening-hours`, `/opening-hours/overrides[/{id}]` | `/salons/{id}/opening-hours/...`: the team reads, the owner changes |
| `GET`, `PUT /salons/{id}/hairdressers/{id}/schedule` (weeks, months, days) | `.../schedule/...`: the owner, for active members. The member reads it there or uses `/me/availability` |
| `POST /salons/{id}/schedules/bulk` | one `PUT` for each hairdresser |
| `GET /salons/{id}/roster?date`, `/roster/week?start_date`, `/schedules` | `GET /salons/{id}/roster?from&to` (31 days at most) |

- A roster day has, for every active member, `shifts` (real working hours: own hours while the salon is open),
  `isAway` (approved time off), `bookings`, `bookedMinutes` and `workingMinutes`; the app computes the rates.
- The member is told by push and mail that the owner changed their hours, once for changes within 15 minutes
  (replaces `notify_hairdresser`). `/schedules/validate` is gone: hours outside those of the salon simply do not count.
  `/shift-templates` never existed on the server.
- Time off built 2026-12-22.

| Old | New |
|---|---|
| `GET`, `POST /salons/{id}/hairdressers/{id}/time-off` by the member | `GET`, `POST /me/time-off`; `DELETE /me/time-off/{id}` takes back a request (new) |
| the same `POST` by the owner (waited for an approval) | `POST /salons/{id}/hairdressers/{id}/time-off`: approved at once |
| `GET /salons/{id}/time-off`, `/time-off/pending` | `GET /salons/{id}/time-off?status&hairdresserId&from&to`, paged |
| `PUT .../time-off/{id}/approve`, `/reject { reason }` | `POST`, same paths; the reason is sent to the member, not kept |

- Fields: `{ type, fromDate, toDate, reason }`. Types are `vacation`, `sick`, `personal`, `other` (were `sick_day`,
  `personal_day`, `bereavement`, `training`).
- `conflictingReservations` counts the bookings to come on those days (was a list of working days, `scheduling_conflicts`).
  Approving does not cancel them: the owner or the member handles each one.
- Approved time off now really stops new bookings. An approved one can still be rejected. Two absences may not overlap
  (`time_off.overlap`). Without a salon it is `time_off.no_salon`: use days off (D2).
- New: push and mail to the owner (request) and to the member (answer, or added by the owner).

**F6. Salon reservations and dashboard** (`/salons/{id}/reservations`, `/dashboard/summary`,
`/analytics/revenue`, `/analytics/hairdressers/performance`): computed on read; no commission.
- `GET /salons/{id}/reservations` was built with C4. The rest was built 2026-12-22, for the owner only (active members
  could open the summary before, with the revenue of everyone).

| Old | New |
|---|---|
| `GET /salons/{id}/dashboard/summary` | same path, new shape (below) |
| `GET /salons/{id}/analytics/revenue?period`, `/bookings`, `/clients`, `/hairdressers/performance` | `GET /salons/{id}/stats?period=week\|month\|year` |

- Stats have the shape of `/me/stats` (D5) without `upcoming`, plus `timeline` (a point per day, or per month for a year)
  and `hairdressers` (reservations, revenue, change, rating). Shares in percent are for the app to compute.
- Summary: `today` (`total_appointments` is `reservations`, without refused and cancelled ones; `byStatus` has them all),
  `yesterday`, `sameDayLastWeek`, `week` and `month` each have `{ reservations, revenue, newClients }`; the app computes
  the changes. Occupancy is `bookedMinutes` over `workingMinutes`. `upcoming` holds full reservations.
- `current_status` is `state`: `away` (time off), `busy` (an accepted appointment is going on), `available`, `off`.
- A new client is one served for the first time (was: one who booked). Days follow the timezone of the salon.
- Hours of the day, days of the week, lapsed clients and the list of best clients are not moved: the app does not use them.
**F7. Reviews management** (`/reviews/manage`, `/reviews/{id}/reply`): `review_replies`.
- Built 2026-12-22. `GET /salons/{id}/reviews/manage` is gone: `GET /salons/{id}/reviews` (B) already has the replies and
  takes `?rating&hairdresserId&hasReply`.
- `POST /salons/{id}/reviews/{reviewId}/reply { reply }` is `PUT` with `{ body }`; it answers the review. Sending it again
  replaces the text and keeps the date. Owner only.
- New: push and mail to the client at the first reply.

**F8. Audit** (`/audit/role-changes` -> `GET /salons/{id}/audit`): reads `audit_log`.
- Built 2026-12-22. `?action&hairdresserId`, paged, newest first, owner only. `action=role_changed` gives the old list.
- It now holds every change in the team: `created`, `joined`, `approved`, `suspended`, `reactivated`, `removed`, `left`,
  `role_changed`. `hairdresser` and `actor` are people (were a name and an id), `old_role` and `new_role` are role names,
  `changed_at` is `createdAt`. A person who deleted their account has empty names.

**F9. Salon clients** (`/salons/{id}/clients`, `.../{clientId}`, `.../booking-history`): computed from the bookings.
- Built 2026-12-22, owner only. `GET /salons/{id}/clients?search&sort=lastVisit|visits|totalSpent` (paged, highest or
  latest first): `{ id, firstName, lastName, avatarUrl, phone, visits, totalSpent, firstVisitAt, lastVisitAt,
  cancellations, noShows }`, about this salon only. `id` is the user id. Search is by name or phone.
- A visit is an appointment that took place (before, every booking counted, also cancelled ones). `cancellations` are
  those the client made. The average per visit is for the app to compute.
- `GET /salons/{id}/clients/{clientId}` adds `favoriteHairdresser` and `favoriteHairstyle` (were `preferred_...`).
- The history is `GET /salons/{id}/reservations?clientId=`, with the filters of C4.
- Gone: notes, tags, email, address, birth date and the loyalty tier of a client. People who deleted their account are left out.

### Small copies of photos (decided 2026-12-22, not started)

Photos may be 10 MB, but phones ignore notification pictures over about 1 MB, iPhones refuse WebP there, and lists
load slowly. A job makes a small JPEG of every public photo after its upload, with the package `sharp` (approved).
To settle first: how a file records its copy (a small schema change, to be shown before it is applied). Then the
pushes (E2), emails and lists use the copy, and `file.remove_unused` removes both.

### Wave G. Pay for the app

**Stripe is blocked (decided 2026-12-22): it needs the validation of the developer who first implemented it, in the old
backend. No Stripe code, table or account setup before that.** It holds back G-2, G-3, the platform commission and booking
without an account (J4). To validate with them: the proposal under G-3, and the two points to check there.

Until then, nobody can subscribe through this API, so everyone is on
the free plan. The plans and their limits still have to be entered: until then nothing is limited.

**G-1. Plans and limits** (`/subscriptions/plans`, `/plan-limits`): `plans`, `plan_limits`.
- Built 2026-12-22. `GET /subscriptions/plans`: `[{ id, code, price, limits }]`, a null limit means none. `name` is `code`;
  names, descriptions and features are for the app to write in its languages. Prices are per month.
- `GET /subscriptions/plan-limits`: `{ plan, isPaid, limits }`, also for salon owners. `is_free` is `isPaid` reversed,
  `catalog` is `services`, `gallery` is `photos`, `monthly_reservations` is `monthlyReservations` with `resetsAt`, and
  `teamMembers` is new. For salon staff, the plan is the one of the salon.
- The refusal is always `plan.limit_reached` (were three codes); a paid feature is `plan.upgrade_required`.

**G-2. My subscription** (`my-subscription`, `history`, `invoices`, `cancel`, `create-portal-session`): waits for Stripe.
`subscriptions`, `billing_customers`; Stripe is the source for invoices.
**G-3. Subscribe** (`create-payment-intent`, `payment-status/{id}`): waits for Stripe. What the old backend did, read
2026-12-22: the app pays once for 30 days (`create-payment-intent`) and never renews; only the website makes a real
subscription. Proposed: the Stripe-hosted page for both, with idempotent webhooks. Check first: Apple's rules on paying
outside the App Store, and one-time payers, who need a Stripe subscription before the import (the old repo has a script).

**G-4. Promo codes** (`POST /promo-codes/validate`): `promo_codes`, `promo_code_redemptions`.
- Built 2026-12-22. Same path: `{ promoCode, total, salonId? }` with `total` as money; answers `{ discount, total }`.
  It is for bookings, and uses the same rules; the code is only used by the booking.
- An unusable code is an error with its reason (`discount.invalid`, `discount.wrong_currency`,
  `discount.minimum_not_reached`), not a 400 with `INVALID_PROMO_CODE`.

### Wave H. Shop

**H1. Products** (`/products`, `/products/my-products`, categories, images, archive/restore):
`products`, `product_categories`, `product_images`.
- Built 2026-12-22. Same paths. Lists answer `{ items, total, hasNext }`; a product is
  `{ id, name, description, price, stockQuantity, status, category, images, seller, rating, createdAt }`. The first
  picture is the main one. `seller` is `{ id, type, name, avatarUrl, salonId }`, with the user id as `id`.
- `GET /products`: `search`, `categoryId`, `sellerId`, `countryCode`, `minPrice`, `maxPrice` (minor units), and `sort`
  (`newest`, `cheapest`, `priciest`, `rating`). Prices are only compared within one country, so they need `countryCode`.
  The old API guessed the country from the visitor's address: the app must send it, or it mixes three currencies.
- Creating and changing take JSON; pictures are uploaded first and sent as `imageFileIds`, the whole list in order. This
  replaces the three `/images` routes. Changing sends only what changes. Up to 10 pictures.
- The currency is the one of the seller's country, and `price` must be in it. Stock is required (it could be empty).
- Archive and restore are `POST`. A blocked product stays blocked (`product.blocked`); an ordered one can be archived but
  not deleted (`product.already_ordered`).
- Not moved: the distance filter (salons only, unused by the app), `seller_type`, `isFavorited` (the list is public; the
  app has the favourites list) and `visitor-country`.
- Migration 0008 enters seven categories (decided 2026-12-22), in French only: Shampoing, Après-shampoing, Soin,
  Accessoires, Extensions, Outils, Autre. Products of the old four-category list need a match when they are imported.

**H2. Orders** (`/products/orders/...`): `orders`, `order_items`; no online payment, pickup or delivery only.
- Built 2026-12-22. `POST /products/orders`: `{ items: [{ productId, quantity }], fulfillment, deliveryPlace?, note? }`.
  `delivery_method` is `fulfillment`. The delivery address is a place picked from search, not text, in the seller's
  country (the old API compared the visitor's country instead, also for a pickup).
- An order is `{ id, status, fulfillment, deliveryPlace, note, items, total, buyer, seller, createdAt }`, the same for both
  sides. The total leaves out delivery, as before: the two sides settle it. Phones are shared once the seller confirms
  (the seller saw the buyer's at once; the buyer never saw the seller's).
- `GET .../my` and `.../incoming` keep their paths. `PATCH .../status` is now `POST .../confirm`, `/ready` and `/deliver`, and
  cancelling, for either side, `POST .../cancel` with `{ reason? }`. The app's `confirm-receipt`, which the old API never
  had, is `/deliver`, open to both sides.
- The buyer cancels until the seller confirms, the seller until it is ready. Stock comes back once, whoever cancels.
- The reason is sent to the other side in the notice, not kept. The name of an item is the product's current name.
- Each step is a push and an email with the picture of a product, the amount and the reason; the push carries `orderId`,
  with the type `order_...` (was `marketplace_order_new` and `marketplace_order_status`). The buyer cancelling is now told too.
- Errors: `order.product_unavailable`, `order.out_of_stock`, `order.several_sellers`, `order.own_product` (new),
  `order.other_country`, `order.status_conflict`.

**H3. Favourites and reviews**: `product_favorites`, `product_reviews`.
- Built 2026-12-22. `GET /products/me/favorites` answers products, the newest first. Saving is `PUT .../favorite` (was
  `POST`), answered 204 like removing. A product taken off sale leaves the list, and comes back with it.
- `GET /products/{id}/reviews`: `{ rating, comment, createdAt, author }`; the average is on the product.
  `GET`, `PUT` and `DELETE .../reviews/me` keep their paths. One review per client and product.
- Only someone who received the product may review it (`product.not_received`); the old API let any client do so. The app
  should offer it from a delivered order. Old reviews without a delivered order cannot be imported.

### Wave I. Later

**I1. Calls (LiveKit)** (`/chat/conversations/{id}/calls`, `/chat/calls/{id}`): `calls`. New: the old API had none.
- Built 2026-12-22. Audio or video between two people of a booking's chat. One call per chat at a time.
- `POST /chat/conversations/{id}/calls` `{ kind: audio | video }` rings the others; `POST /chat/calls/{id}/answer` takes the
  call. Both answer `{ call, url, token }`: give `url` and `token` to the LiveKit client at once (the token opens the call
  for 10 minutes; LiveKit renews it inside). An audio call cannot turn the camera on.
- `POST /chat/calls/{id}/end` hangs up, gives up or refuses, whichever applies. Call it before leaving the LiveKit room.
- Call: `{ id, conversationId, kind, status, caller: { id, firstName, lastName, avatarUrl }, startedAt, answeredAt, endedAt }`,
  `status` is `ringing`, `in_progress`, `finished` or `missed`. `GET /chat/calls/{id}` reads one,
  `GET /chat/conversations/{id}/calls` the history (paged, newest first).
- It rings for 45 seconds. In a salon chat the hairdresser and the owner both ring; the first to answer has the call, and one
  refusing does not stop it for the other.
- Live events: `call:ringing` (the call, to the others), `call:answered` `{ callId, conversationId, userId }` (stop ringing on
  the other devices) and `call:ended` `{ callId, conversationId, reason }`: `hung_up`, `cancelled`, `declined`, `no_answer`
  or `disconnected`. The reason is not kept: a refused call is `missed` in the history.
- Pushes: `data: { type: 'incoming_call' | 'missed_call', callId, conversationId, kind }`. The missed call replaces the ringing
  one. When opened from a push, read the call first: it may be over.
- Errors: `call.in_progress`, `call.already_answered`, `call.ended`, and `call.unavailable` (503) when LiveKit is down.
- An iPhone shows a normal notification, not the full-screen ringing: that needs Apple's VoIP push. Not built.
- The LiveKit server needs `room.auto_create: false` and a webhook to `/api/v2/webhooks/livekit`, so a crashed app ends its
  call. Set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`.

**I2. Admin panel API** (users, salons, products, announcements, settings, audit)
- Built 2026-12-22 under `/admin`, for `admin` and `super_admin`. They sign in like everyone, with `/auth/login`.
- `GET /admin/users` (`search`, `role`, `status`), `/admin/users/{id}`; `POST .../suspend` `{ days?, reason? }`, `/block`
  `{ reason? }` and `/reactivate`. Only a `super_admin` moderates an `admin`; nobody moderates a `super_admin` or themselves.
  The person is signed out and told by push and mail, with the reason. An access token already given works for up to 15
  minutes. Their bookings are not cancelled: the detail counts the upcoming ones.
- `GET /admin/salons`, `PUT /admin/salons/{id}/status`; `GET /admin/products`, `PUT /admin/products/{id}/status`
  (`active` or `blocked`; `removed` is gone). `GET /admin/audit` lists who did what.
- Administrators (built 2026-12-22, table `administrators`, migration `0012`): being one is a grant on an account, on
  top of its app role. `admin` and `super_admin` are no longer roles. **Changes for the app:** `user.role` is `null` for a
  staff account (one that only administers), and users carry `adminLevel` (`admin`, `super_admin` or `null`).
- For `super_admin` only: `GET /admin/administrators`; `POST` `{ email, firstName, lastName, countryCode, language?,
  level }` creates a staff account, whose owner sets the password from the reset mail; `PUT /{userId}` `{ level }` gives
  an existing account access or changes it; `DELETE /{userId}` takes it away. Nobody changes their own access. A token
  already given keeps the access for up to 15 minutes. All of it is in the audit log (`admin.*`).
- The first one, without an import: `pnpm admin:create <email> <first name> <last name> [country] [language]` on the
  server (in a built image: `node dist/cli/create-super-admin.js`).
- A staff account's email cannot register in the app; grant access to an app account instead.
- `/admin/announcements` (list, read, create, change, delete) with up to 10 pictures sent through `/files/uploads`, which
  administrators may now use. The old link, button text, promo code and push to an audience are gone: no columns for them.
- `GET /admin/settings` lists every setting with its value; only a `super_admin` changes one (`PUT /admin/settings/{key}`
  `{ value }`) or puts the default back (`DELETE`). `POST|PUT|DELETE /admin/product-categories`; one in use cannot be deleted.
- `/admin/promo-codes` (list with `search`, `active`, `salonId`; read, create, change, delete) and `.../{id}/uses`, who used it.
  A discount is `percentOff` or `amountOff`, with `minAmount` and `maxDiscount` (null for none, never 0); all amounts in one
  currency. The code is kept in capitals and never changes. A used one is switched off, not deleted (`promo_code.in_use`).
  Clients may type a code in small letters (fixed, as before). `description` and several uses per client are gone.
- `/admin/loyalty-rewards` (were `coupon-rules`): `{ name, pointsCost, validDays, active }` and a discount. Coupons already
  given do not change with the reward.
- `/admin/plans`: `{ code, price, limits, stripePriceId, active }`, with `subscribers`; only a `super_admin` changes them. The plan with
  the code `free` is the one of everyone without a subscription: enter it first, its limits count at once.
- For these three, a change (`PUT`) sends the whole object.
- `/admin/hairstyles` (was `default-hairstyle` and `custom-hairstyle`): every hairstyle, with `official`, `type` and `search`, who made
  it, how many `services` offer it and how many `reservations` it had. Only official ones are created, changed or deleted
  (`{ name, description, type, imageFileIds }`, the whole list of pictures); one in use cannot be deleted, a name exists once.
- `GET /admin/reservations` (filters `status`, `from`, `to`, `hairdresserId`, `clientId`, `salonId`) and `/{id}`, in the shape of C4.
  Read only: forcing a status by hand is gone, it skipped every rule and told nobody.
- `GET /admin/stats?from&to&groupBy=day|month|year`: bookings by status, how many took place, revenue per period, top ten
  hairdressers and hairstyles. Revenue is a list with one amount per currency (before, euros, dollars and francs were added up).
- Not built from the old panel: the bulk price recalculation and the repair of final amounts (they fixed old data); cities;
  identity documents.

**I3. Compliance and data erasure** (needs its own schema design first).

### Wave J. The website (decided 2026-12-22)

What the website needs beyond the contracts of the app. Approved: `WEB_ORIGINS`, `cities`, `city_intros` and `articles`.

**J1. Calls from a browser.** Built 2026-12-22. `WEB_ORIGINS` lists the websites that may call the API and the chat socket
(`https://www.example.com`, separated by commas, no final slash). Empty, no website may. The app is not concerned.
- The website sends its token in `Authorization`, as the app does. The API sets and reads no cookie.
- To do at deployment: pictures go straight from the browser to the storage bucket, which has its own list of allowed
  websites (CORS of the bucket, set in the Google console).

**J2. Browser push.** Nothing to build: `PUT /me/devices` already takes `platform: web`. To check once with a real browser.

**J3. City pages** (`GET /cities`, `GET /cities/{slug}`, `/admin/cities`). Built 2026-12-22, tables `cities` and `city_intros`.
- `GET /cities?countryCode`: `[{ slug, name, region, countryCode, latitude, longitude, radiusKm, imageUrl, hairdressers }]`, by name.
  It replaces `/cities/slugs` too. The country is asked for, no longer guessed from the visitor's IP address.
- `GET /cities/{slug}` adds `intros: { fr, en }`. The list of the page is `GET /hairdressers?latitude&longitude&radiusKm`, and
  `hairdressers` is its total, counted on read.
- A city with fewer than 5 hairdressers (setting `city.min_hairdressers`) is not listed and answers 404, even published.
- `/admin/cities` lists all of them; a change (`PUT`) sends the whole object. Publishing needs both texts.
- Gone: the nightly job that suggested new cities, and the number of salons. The 17 old cities and their texts come with the import.

**J4. Booking without an account** (`POST /reservations/guest`). No new table. Creates a client without a password and the
booking in one transaction, then answers like a registration, with the booking. As before: only where the hairdresser (or the
salon) has a paid plan, and an email that already has an account must sign in.
- Changed: no temporary password is mailed; the person chooses one with the password reset. The phone becomes required
  (`user_profiles.phone` always has a value, and the hairdresser needs it). A home visit needs an address in the request.
- Decided: built after Stripe (G-2, G-3), as no professional has a paid plan before.

**J5. Contact form** (`POST /contact`). Built 2026-12-22, no table: the message is a mail, sent by a job.
- `{ name, email, phone?, subject, message }` answers 204. An answer to the mail goes to the visitor (`Reply-To`).
- The mail goes to the setting `contact.address`, which a `super_admin` must set first; until then `503 contact.unavailable`.
- At most 5 messages an hour per IP address (setting `rate_limit.contact`).
- The old `Contact` table was only a copy of the mails and is not imported.

**J6. Articles** (`GET /articles`, `GET /articles/{slug}`, `/admin/articles`). Built 2026-12-22, table `articles`.
- `GET /articles?language` (paged, latest first): `{ slug, language, title, summary, coverUrl, author, publishedAt }`; one article
  adds `body`. The API does not read or clean `body`: the website decides its format and must display it safely.
- `/admin/articles`: drafts too, with `search`, `language` and `published`. A change (`PUT`) sends the whole object.
- Only administrators write. Before, anyone signed in could, change or delete any article, and it went public by itself after
  24 hours. The free `tag` is gone. A text in two languages is two articles.
- Only the cover is a managed picture: an uploaded picture that is only linked inside `body` is removed after a day.

**J7. Comments on articles**: dropped 2026-12-22, no table.

## 6. Things in the app that have no new contract

The new schema removed these on purpose, so they get no endpoint. The app's screens for them stay
dead until the app's owner removes them:

- Check-in and check-out of a reservation.
- Commission structure, earnings, payouts and hairdresser performance by commission (parked).
- Shift templates, rosters and bulk schedules (replaced by weekly hours, days off and special hours).
- Payment status of a booking (no payments).

## 7. Schema questions to settle before their contract

These are the only places where the app needs something the schema does not have. None is built
until you decide (schema changes need your yes).

1. ~~Favourite hairdressers (B7)~~: settled 2026-12-22, `hairdresser_favorites` was added.
2. ~~Salon client notes and tags~~: dropped 2026-12-22, no table. The client list, a client's details and their booking
   history stay, read-only, computed from the bookings (F9).
3. **Service categories** (`/salons/{id}/service-categories`): settled. The hairstyle `type` replaces them (F4), and
   proposals have their table (F4b).
4. **Salon service catalog approval flow** (hairdressers proposing services to the salon): same as 3.
5. **What `salon_created` hairdressers mean in the app** (still open).
6. ~~Country list~~: the United States was added 2026-12-22 (migration `0011`), with CM, CA and FR.
   Changes for the app: `currency` can be `USD`; `+1` is shared by Canada and the United States, so the country
   cannot be read from the dial code.

### Decisions on what the old backend still has (2026-12-22)

Compared with `staging` (7ff82b5, 2026-12-16), which contains all of `production`.

- **Built:** the salon's client list (F9); in the admin panel (I2), promo codes, loyalty rewards, plans and limits, the
  hairstyle catalogue, reservations and statistics.
- **Planned:** the website will use this API (wave J).
- **After Stripe:** the platform commission (10 % on the free plan, and promo code discounts paid back to the
  professional). It needs tables, to be shown first.
- **With I3:** identity documents and their verification.
- **Dropped:** answering an offer from an email link without signing in; salon alerts and downloadable reports.
- **For the import:** a maximum discount of 0 in the old codes and coupons means no maximum, so it becomes null.

## 8. Status

Tick when merged and handed over. Phase 0 first.

| Wave | Contract | Status |
|---|---|---|
| 0 | Foundations (section 3) | [ ] |
| A | A1 to A10 | A1 to A10 built (wave A done) |
| B | B1 to B8 | B1 to B8 built (wave B done) |
| C | C1 to C8 | C1 to C8 built (wave C done) |
| D | D1 to D5 | [x] |
| E | E1 to E3 | [x] |
| F | F1 to F9 | F1 to F9 built (wave F done) |
| G | G-1 to G-4 | G-1 and G-4 built; G-2 and G-3 blocked: Stripe needs its first developer's validation |
| H | H1 to H3 | H1 to H3 built (wave H done) |
| I | I1 to I3 | I1 and I2 built; I3 needs its design first |
| J | J1 to J6 | J1, J3, J5 and J6 built; J2 needs nothing; J4 waits for Stripe |

## 9. Cutover

Imported passwords are bcrypt hashes. The API accepts them and stores an argon2 hash at the next sign-in
(`bcryptjs`, decided 2026-12-22), so nobody has to reset a password.

Not decided. The old backend keeps serving the old app until the app's owner switches a contract (or
the whole app) to `/api/v2`. The one-time data import (`import/`) runs once, at the end, on a
fresh database, after a final dry run on the real production data. It empties the target database first, and
ends with a report of every old table: what was kept, what was left behind and why. Subscriptions are not
imported until Stripe is validated.

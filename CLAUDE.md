# Braidsbook API — standards for people and agents

The backend of Braidsbook (a booking app for hairdressers and salons). It replaces the old
Express/MySQL backend (`../braidsbook-backend`) with a clean one. The Flutter app lives in
`../braidsbook_mobile` and **is never modified from this repo or by agents working here**; it is
read-only reference. This file records decisions; change it only when a decision changes.

## Stack (decided)

TypeScript (strict, pinned to 5.x), NestJS on Fastify, nestjs-zod + zod 4, Drizzle ORM,
PostgreSQL 17 + PostGIS, pg-boss (jobs), Redis (`@redis/client`), Socket.IO (chat), argon2 + short-lived JWT + stored
rotating refresh tokens, Vitest + Testcontainers, Biome, pnpm. Calls: self-hosted LiveKit (own
TURN), our own chat. No payments or deposits between client and hairdresser, ever; Stripe is only
for hairdresser/salon subscriptions.

External services: Resend or Postmark for email (typed React Email templates), Firebase for push
(FCM), sign-in token verification and App Check, Google Cloud Storage for files, through the S3
protocol (presigned upload URLs, the app uploads directly). No SMS or WhatsApp. Observability: pino JSON logs, Sentry for errors,
OpenTelemetry traces and metrics. Runs in Docker on a VPS with docker compose.

## Architecture

- **Feature modules.** `src/<feature>/` holds its controller, service, zod contracts and tests. One
  feature per schema module area (identity, geography, professionals, catalogue, availability,
  booking, reviews, marketing, messaging, notifications, subscriptions, shop, admin).
  `src/common/` holds only what several features need (errors, i18n, money, clock, pagination).
- **Services call Drizzle directly.** No repository classes. A complex query becomes a small named
  function in the feature folder.
- **One API: `/api/v2`.** No v1 in this codebase, no proxy to the old backend, no adapter, no legacy
  integer ids. The old backend keeps serving the old app until a contract has moved.
- **Contracts are zod schemas** in the feature folder; they feed validation, OpenAPI and the
  generated Dart client (kept in this repo, never pushed into the app). `openapi.json` is committed and CI fails if it differs from the code.
  See "API docs" below for how to name them.
- Dependencies point one way: controller → service → Drizzle. A feature uses another feature only
  through its exported service.

- **Redis holds only what may be lost** and what several API instances must share: rate-limit counters,
  Socket.IO events between instances, presence and typing, short caches. PostgreSQL is the only source of
  truth. Jobs stay in pg-boss, so a job and the booking it belongs to commit together. Double bookings are
  prevented by the database, never by a Redis lock. The API must start and keep working without Redis.

## API conventions

- JSON fields are **camelCase**; database columns stay snake_case, mapped in the service.
- Ids are UUIDv7 strings. Timestamps are ISO 8601 UTC. A booking's wall-clock time is shown in the
  timezone of its place (`places.timezone`); never store local times as UTC guesses.
- **Money**: integer minor units plus ISO code, always `{ amount: 4500, currency: 'CAD' }`
  (XAF has no decimals, CAD, EUR and USD have two). The server formats amounts with `Intl` in the
  user's language inside emails, pushes and error messages. Never use floats for money.
- **Language**: the user's profile language, then `Accept-Language`, then `fr`. Messages for
  errors, emails and pushes live in typed fr/en catalogs: a missing translation fails the build.
  Jobs with no request use the profile language of the recipient.
- **Errors**: RFC 9457 `application/problem+json` with our machine code (`reservation.overlap`) and
  per-field errors, text in the user's language. Services `throw new AppError(code, params)`; one
  global filter renders it. Tests and the app match on the code, never on the wording.
- **Pagination**: `offset` and `limit` (default 50, hard cap 200), response
  `{ items, total, hasNext }`. Every sort ends with a unique tiebreaker (the id) so pages never skip
  or repeat rows; sortable fields are a whitelist per endpoint.
- **Uploads**: the API checks the user and file type, returns a short-lived presigned S3 URL and
  creates the `files` row. Bytes never pass through the server.
- **Rate limits**: throttler per IP and per user, strict on login, password reset and verification
  codes. Limits come from the `settings` table, not from constants.
- **Authorization**: `@Roles()` on the route, plus a visible ownership check in the service for every
  record ("is this reservation yours?"). A route without either is a bug.

## API docs (OpenAPI)

The apps generate their Dart client from `openapi.json`, so a name here is a class or method name there.
Fix a bad name here, never in the apps. `test/openapi.test.ts` checks the rules marked (tested).

- **Name every object and enum** (tested). A request or response is a `createZodDto` class and takes the class
  name. Anything nested in it needs `.meta({ id: 'PlaceDto' })`. Objects and lists end in `Dto`, enums do not
  (`BookingMode`).
- **Reuse before you add.** Look in `src/common/shared.contracts.ts` and `common/money` first (`PersonDto`,
  `RatingDto`, `ImageDto`, `MoneyDto`...). A shape several features need goes there. Two different shapes
  never share a name.
- **Put `.meta` last**, on the object and not on its last field. `.extend()`, `.pick()` and `.omit()` drop the
  name, so the result needs its own.
- **Stricter input, same type**: add the check with `.superRefine()` on the shared schema, which keeps its
  name. Pass `when: () => true` so it also runs when another field is wrong (see `moneyFrom`). Several checks
  go in one `.check()` call (see `hoursChecks`): chained, the docs repeat the whole object. Responses are
  validated too: never tighten a schema that is also returned.
- **Method names** are unique within their tag (tested) and say what they do: `list`, `getById`,
  `registerClient`, never `one`. No Dart keyword (`hide`, `new`, `default`). One `@ApiTags` per controller; the tag is
  the client's name in the app (`my salon` is `api.mySalon`), and admin tags start with `admin`.
- **Public routes** use `@Public()`; the docs read it. Tokens and errors (`ProblemDto`) are added to every
  operation by `src/openapi/document.ts`, so do not repeat them on a route.
- **Renaming breaks the apps' code** at their next generation. Say so in the pull request.
- Run `pnpm openapi` and commit `openapi.json`. Never edit it by hand.

## Database

- `src/db/schema/` (one file per module, enums in `enums.ts`) is the source of truth. Change it,
  run `pnpm db:generate`, read the SQL, then `pnpm db:migrate`. Never edit an applied migration.
- Hand-written migrations (`generate --custom`) for what drizzle cannot express: extensions, the
  no-overlap exclusion constraint, reference data, table comments.
- Every table states one sentence (its predicate); no table mixes two subjects, no unused columns, no
  nullable column without a real "empty" meaning. Derived values (totals, averages, balances, unread
  counts) are computed on read, never stored. Tables stay in BCNF.
- Primary keys UUIDv7 (smallint for tiny lookup tables), `timestamptz`, snake_case plural table names,
  explicit `ON DELETE`, Postgres enums for short fixed lists, jsonb only for real JSON.
- Use a transaction (`db.transaction`) for any use case that writes more than one row.
- **Time**: never call `new Date()` in features; inject `Clock`. Tests freeze or move it.

## Code style

- English identifiers, files and comments. `kebab-case` files, `PascalCase` classes, named exports.
- Functions about 40 lines, files about 300. Split, or give a one-line reason.
- Comments are few and short, only for non-obvious logic. No commented-out code.
- No `any`, no non-null `!`, no default exports, no barrel files except `schema/index.ts`.
- Never log passwords, tokens, codes or email addresses; log user ids.
- Secrets only from environment variables, validated at boot in `src/config/env.ts`.

## Testing and "done"

A contract is done only when all of this passes:

1. An **integration test per endpoint** against a real PostGIS container: success, validation error,
   wrong role, someone else's record, not found.
2. **Unit tests for rules**: booking overlap, penalties, loyalty points, currency and language
   formatting, expiry.
3. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm openapi` with no diff.
4. The contract's change list in `plan.md` is up to date, so whoever owns the app knows exactly what
   differs from the old shape.

**Every bug fix comes with a regression test.** Write a test that shows the bug and see it fail for the right
reason, fix the cause, then see it pass. The test stays for good, named after what must be true. Look for the
same mistake elsewhere.

A test that sometimes fails is a bug: fix it, never retry or skip it. Judge a check by its exit code, never by
the end of its output.

## Working agreement

- Branch per contract (`contract/auth-login`), small PRs, conventional commits
  (`feat(auth): ...`). Move order follows the app flow, not the schema order (see `plan.md`).
- Agents may write code and tests and run checks without asking. They **ask first** before changing
  the database design, migrations, tooling or config files, adding a dependency (say what it does, its
  size and maintenance, and what we would write instead), committing or pushing.
- Each contract keeps what the schema allows of the old shape and changes only what the new design
  forces (UUID ids, English statuses, money, localized errors). Every change to the old shape is
  written down in `plan.md`, for the app's owner to apply.
- Questions to the user are asked one decision at a time, with the idea explained first.

## Commands

| Command | What it does |
|---|---|
| `pnpm db:up` | Starts the development PostGIS database, Redis, file storage and LiveKit |
| `pnpm db:generate` / `pnpm db:migrate` | Writes / applies drizzle migrations |
| `pnpm dev` | Runs the API with reload on `http://localhost:3000`, docs at `/docs` |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` / `pnpm build` | The checks above |
| `pnpm openapi` | Regenerates `openapi.json` |

## Known gaps against these standards

The route prefix, `AppError`/problem+json filter, i18n catalog, `Clock`, money helper and
pagination helper are in place. There is no pino/Sentry/OpenTelemetry setup, or
Dockerfile yet. The `import/` folder is the one-time migration of the old data and is parked.

## Still open

Hosting details beyond "a VPS with docker compose", the exact email provider (Resend or Postmark),
how the Flutter app proves Firebase App Check to the API, the compliance and data-erasure module,
and what `salon_created` hairdressers mean in the app.

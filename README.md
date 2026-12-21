# Braidsbook API

The backend of Braidsbook, a booking app for hairdressers and salons. It replaces the old
Express/MySQL backend with a clean TypeScript one: NestJS (Fastify), PostgreSQL 17 with PostGIS,
Drizzle ORM, zod contracts and generated OpenAPI.

- How we build: [`CLAUDE.md`](CLAUDE.md) (standards and decisions, read it first)
- What we build and in which order: [`plan.md`](plan.md) (contract by contract, old to new)
- How to contribute: [`CONTRIBUTING.md`](CONTRIBUTING.md)
- Reporting a security problem: [`SECURITY.md`](SECURITY.md)

The API lives at `/api/v2`. The scaffold still answers on `/v1`; moving it is the first task in
`plan.md` (phase 0). The Flutter app is a separate repository and is never changed from here.

## Requirements

Node 22+, pnpm, Docker (for the development database and for the tests).

## Run it

```sh
pnpm install
cp .env.example .env
pnpm db:up          # PostGIS in Docker (docker-compose.yml)
pnpm db:migrate     # applies the migrations in drizzle/
pnpm dev            # http://localhost:3000, docs at /docs
```

## Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm test` | Starts a throwaway PostGIS container, migrates it, runs the API and database tests |
| `pnpm lint` / `pnpm typecheck` | Biome and `tsc --noEmit` |
| `pnpm build` / `pnpm start` | Compile with swc into `dist/` and run it |
| `pnpm db:generate` | After editing `src/db/schema/`, writes the next migration into `drizzle/` |
| `pnpm db:migrate` | Applies new migrations (`DATABASE_URL`) |
| `pnpm openapi` | Writes `openapi.json`, the input of the generated Dart client |

## The database

The files in `src/db/schema/` (one per module, enums in `enums.ts`) are the source of truth. Edit them,
run `pnpm db:generate` (drizzle-kit writes the next SQL file in `drizzle/`), read that file, then
`pnpm db:migrate`. Never edit a migration that has been applied; add a new one.

What drizzle cannot express goes in a hand-written migration (`pnpm db:generate --custom --name x`):
the extensions, the rule that a hairdresser cannot have two overlapping live bookings
(`0001_no_overlap_rule.sql`), the starting lookup rows, and the table comments. Every table has its
sentence as a database comment (`\d+ table` in psql).

drizzle-kit quirks already handled in `0000_init.sql`: it does not create extensions and it quotes
the `geography(Point,4326)` type name.

## Layout

```
src/app.module.ts      root module (validation pipe, serializer)
src/db/schema/         the tables, one file per module
src/db/                db module and custom column types
src/health/            first endpoint
src/openapi/           openapi.json generator
drizzle/               migrations (drizzle-kit, plus a few hand-written)
import/                one-time import of the old MySQL data (parked, see below)
test/                  vitest + Testcontainers
```

New features go in `src/<feature>/` (identity, professionals, booking, ...), each with its own Nest
module, controller, service, zod contracts and tests.

## Importing the old data (parked)

`pnpm import:staging` empties the application tables and imports the old MySQL staging data from a
local MySQL container (`MYSQL_URL`, default `mysql://root:import@localhost:33069/braidsbook_staging`)
into `DATABASE_URL`, in one transaction (`--dry-run` rolls it back). It is safe to run again and
prints, per old table, how many rows were read, kept and dropped and why, plus a list of guesses.
It covers identity, professionals, catalogue, availability and booking so far.

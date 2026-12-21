# Contributing

Thanks for helping. Read [`CLAUDE.md`](CLAUDE.md) (the standards) and [`plan.md`](plan.md) (what is
being built) first. This file is the practical routine.

## Set up

See "Run it" in the README. `pnpm test` needs Docker running.

## Work on a contract

1. Pick the next unticked contract in `plan.md` (section 8). Do not start one from a later wave.
2. Branch from `main`: `contract/<name>`, for example `contract/auth-login`. Other work uses
   `fix/<what>`, `chore/<what>` or `docs/<what>`.
3. Capture the old shape and write the new one in `plan.md` before coding (section 2 of the plan).
4. Build it in `src/<feature>/`: controller, service, zod contracts, tests.
5. Open a small pull request. Fill in the template. One contract per pull request.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/): `feat(auth): add refresh rotation`,
`fix(booking): refuse overlapping live bookings`, `docs: ...`, `chore: ...`, `test: ...`.
Write what changed and why in the body when it is not obvious. Never commit secrets or `.env`.

## Before you open the pull request

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm openapi
git diff --exit-code openapi.json   # must be clean: commit the regenerated file
```

CI runs the same. A contract is done only when it meets "Testing and done" in `CLAUDE.md`: an
integration test per endpoint (success, validation, wrong role, someone else's record, not found), unit
tests for rules, and the contract's change list in `plan.md` kept up to date.

## Code rules in short

English names, camelCase JSON, UUID ids, money as `{ amount, currency }` in minor units, errors as
`AppError` with a code, time from the injected `Clock`, functions about 40 lines and files about 300,
few short comments. The full list is in `CLAUDE.md`.

## Ask first

Open an issue or ask before: changing the database design or a migration, adding a dependency (say
what it does, its size and maintenance, and what we would write instead), changing tooling or config
files. Schema changes are never mixed into a feature pull request.

## The mobile app

The Flutter app is a separate repository and is not changed from here. When a contract differs from the
old shape, write the difference in `plan.md`; the app's owner applies it.

## Reviewing

Check the contract against `plan.md`, the tests against the list above, that every route has a role and
an ownership check, that no log line holds a password, token, code or email, and that messages exist in
both fr and en.

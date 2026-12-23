## Contract

<!-- plan.md reference, e.g. A4 Sign in. One contract per pull request. -->

## What changed for the app

<!-- The differences from the old shape (G1 to G10 are already covered in plan.md; list the rest). -->

## Checklist

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` pass
- [ ] `pnpm openapi` run and `openapi.json` committed
- [ ] Integration test per endpoint (success, validation, wrong role, someone else's record, not found)
- [ ] Unit tests for the rules
- [ ] Bug fix: a regression test that fails without the fix
- [ ] Every route has `@Roles()` and an ownership check in the service
- [ ] Messages exist in fr and en; no secret, token, code or email in logs
- [ ] `plan.md` change list and status updated
- [ ] No schema, migration, config or dependency change (or it was agreed first)

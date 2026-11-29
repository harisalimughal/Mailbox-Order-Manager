# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this is

Mailbox Order Manager: customers order pre-warmed Google Workspace / Microsoft
365 mailboxes, a background worker provisions them through mocked providers,
admins monitor and retry failures. Next.js App Router + strict TypeScript,
PostgreSQL via Prisma, Vitest. Design and trade-offs: `docs/ARCHITECTURE.md`.

## Commands

```bash
docker compose up -d --wait   # Postgres on host port 5433
npm run setup                 # migrate + seed users and demo orders (idempotent)
npm run dev                   # web app
npm run worker                # provisioning worker (run alongside dev)
npm test                      # all tests, against mailbox_orders_test
npm run typecheck             # tsc --noEmit, must stay at zero errors
npx prisma migrate dev --name <change>   # new migration after a schema edit
```

## Where code goes

| Layer | Path | Rule |
|---|---|---|
| Route handlers | `app/api/**/route.ts` | Session, zod parsing, call one service, map to HTTP. No business logic. |
| Services | `lib/services/` | All business rules, including RBAC and ownership checks. |
| Repositories | `lib/repositories/` | Prisma queries only. No decisions. |
| State machine | `lib/state-machine/` | The only place order transitions are defined. Pure. |
| Providers | `lib/providers/` | Strategy: one `MailboxProvider` per provider, picked by the registry. |
| Worker | `lib/worker/`, `worker/index.ts` | Claim, provision, finish. |
| Client logic | `lib/client/` | API calls, polling, idempotency keys. Components only render. |
| UI | `components/`, `app/(app)/` | Presentational. No fetch calls or rules inside components. |

## Rules that must not be broken

- **Every order status change** goes through `transition()` and writes an
  `AuditLog` row in the same transaction.
- **Authorization lives in the services.** Middleware and page layouts only
  redirect for UX; never rely on them for access control. Customers are
  scoped by the session's user id, never by an id from the request.
  Another customer's order is a 404, not a 403.
- **Worker writes are fenced:** every write after a claim must check
  `claimToken` (see `order-claim-repository.ts`). Never add an unfenced
  worker write.
- **Order creation is idempotent** on `(customerId, Idempotency-Key)`. Keep
  the unique constraint as the real guard; app-level checks alone race.
- Errors leave the API as `{ error: { code, message } }` via `AppError`
  subclasses in `lib/errors.ts`. Unknown errors become a generic 500.
- `claimToken` and `leaseExpiresAt` never leave the server (`order-views.ts`).

## Testing

- Write the failing test first. Tests hit a real Postgres test database
  (`mailbox_orders_test`, set up by `tests/global-setup.ts`); don't mock Prisma.
- For safety code (locking, fencing, idempotency, RBAC), also check that the
  test **fails** when the protection is removed, then restore it.
- Use `tests/helpers/` (`createTestUser`, `forceOrderState`,
  `ScriptedProvider`, `cookieHeaderFor`) instead of new fixtures.

## Working agreements

- Explain the approach and concerns before a phase; stop for review after it.
- Small commits with a short subject and a body that says why. Ask before
  committing.
- Plain, human wording in docs. No em dashes.
- No new dependencies without a stated reason.

## Gotchas

- Don't run `next build` while `next dev` is running: they share `.next`.
  Build in a separate copy instead.
- Prisma blocks `migrate reset` when run by an AI agent. Don't bypass it;
  `tests/global-setup.ts` uses `migrate deploy` plus a guarded truncate.
- `SESSION_SECRET` must be 32+ characters; production refuses the
  `.env.example` placeholder.
- On Windows, the worker script uses `tsx --env-file=.env` (Node 20.6+).

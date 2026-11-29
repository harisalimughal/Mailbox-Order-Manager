# Architecture: Mailbox Order Manager

## Intent

Internal tool for a company selling pre-warmed Google/Microsoft mailboxes.
Customers create orders. A background worker provisions them through a
mocked provider. Admins monitor and retry failures. Built in a 3 to 4
hour window with Claude Code, so every choice below favors something that
is cheap to build, easy to test, and easy to explain in a follow-up call
over something that merely looks more "production-grade."

## Goals

- Correct, auditable order state machine (`PENDING → PROVISIONING → ACTIVE|FAILED`, admin `FAILED → PENDING` retry).
- A worker that is safe to run twice, or run as two instances, without double-provisioning anything.
- Idempotent order creation (a resubmitted/duplicated request never creates a second order).
- Clean layering: route handlers and components contain no business logic.
- Small, reviewable commits with tests for the riskiest parts (state machine, order creation).

## Non-goals

- Real Google/Microsoft API integration (provider calls are mocked).
- Production auth (OAuth, password reset, session store). Seeded users only.
- A real message queue / horizontal worker scaling.
- Payments, billing, email delivery.

## Anti-goals (would make this a failure even if it "works")

- One giant commit.
- Business logic living in `app/api/**/route.ts` or React components.
- A worker that can double-provision mailboxes if run twice.
- A README that doesn't work on a clean clone.

## Constraints

- Next.js App Router + strict TypeScript, PostgreSQL, Prisma, `docker-compose.yml` for Postgres only, `.env.example`.
- 3 to 4 hour hard cap on build time.
- Claude Code is the only AI coding tool; every part must be explainable afterward.

## Key decision: how the worker stays safe

**Chosen: Postgres-native claim, no extra infra.**
The worker is a standalone Node script (`npm run worker`) that polls on an
interval. Each cycle it claims work inside one transaction:

```sql
SELECT id FROM "Order" WHERE status = 'PENDING'
ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1;
-- then, same transaction:
UPDATE "Order" SET status = 'PROVISIONING' WHERE id = $1;
```

Because the row lock and status flip happen atomically, a second worker
(or the same worker on its next tick) can never pick up an order that's
already been claimed. There's nothing left in `PENDING` to find. This is
the **Competing Consumers** pattern implemented directly on Postgres, no
Redis or job-queue library involved.

**Rejected alternative: BullMQ + Redis.** Gives retry/backoff and queue
visibility for free, but adds a Redis container, a new dependency, and
real setup time for a mocked provider that only needs "a few seconds per
call." The marginal safety/visibility gain doesn't justify the time spent
plumbing it in a 3 to 4 hour task.

Per-mailbox resumability means a retried order doesn't re-provision
mailboxes that already succeeded: each `Mailbox` row has its own status.
The worker only (re)processes mailboxes not already `ACTIVE`. An order's
outcome is derived after processing: all mailboxes `ACTIVE` means order
`ACTIVE`; any mailbox `FAILED` means order `FAILED`. Every order status
change is written to `AuditLog` in the same transaction as the change
itself.

### Worker crash recovery

A worker that dies mid-order leaves it stuck in `PROVISIONING` unless
something reclaims it. Rather than adding worker IDs/leases, this reuses
pieces already in the design:

- Each mailbox result is committed as its own transaction and touches the
  parent `Order.updatedAt`, a heartbeat that falls out of work already
  being done, not a new mechanism.
- The claim query grabs `PENDING` orders **or** `PROVISIONING` orders whose
  `updatedAt` is older than a timeout (2 minutes, comfortably past one
  order's worst-case processing time):
  `WHERE status = 'PENDING' OR (status = 'PROVISIONING' AND "updatedAt" < now() - interval '2 minutes')`.
  The same `FOR UPDATE SKIP LOCKED` claim makes reclaiming race-safe even if
  two workers reach for the same stale order at once.
- Reclaiming resumes rather than restarts: only mailboxes not already
  `ACTIVE` are reprocessed, the same resumability the admin-retry path
  uses. The reclaim itself writes its own `AuditLog` entry, so a crash
  recovery is visible in the trail, not silent.
- Mailboxes for one order are provisioned with bounded concurrency (not
  strictly sequential), so a 50-mailbox order can't approach the timeout
  just from queue depth.

**Rejected alternative:** worker heartbeats with a `workerId`/lease table.
Gives cleaner ownership semantics but is real infrastructure for a problem
a reused timestamp already solves within the time budget.

## Key decision: idempotent order creation

**Chosen: client-supplied `Idempotency-Key`.** The create-order form
generates one key (`crypto.randomUUID()`) per submission attempt and sends
it as a header. `Order` has a unique constraint on
`(customerId, idempotencyKey)`. On a unique-constraint violation, the
service returns the existing order instead of erroring, the same pattern
Stripe's API uses, straightforward to unit/integration test.

**Rejected alternative:** dedupe on `(customerId, domain, provider)` while
an order is active. Simpler (no header), but it would silently block a
legitimate second order for the same domain/provider once the first
settles, which isn't actually what "idempotent creation" is asking for.

## Layering (Repository / Service / Strategy)

```
app/api/**/route.ts   → parse + validate (zod), call a service, map result to HTTP. No logic.
lib/services/*        → business rules: OrderService.create/retry/list, orchestrates
                         repositories + the state machine + the provider.
lib/repositories/*     → Prisma queries only. No business rules.
lib/state-machine/*   → pure function: transition(current, event) → next | throws.
                         Unit-tested directly, no DB involved.
lib/providers/*       → Strategy pattern: MailboxProvider interface, GoogleProvider
                         and MicrosoftProvider mock implementations, selected by a
                         factory keyed on Order.provider.
worker/index.ts       → polling loop, calls OrderService directly (no HTTP hop).
lib/auth/*            → signed httpOnly session cookie (jose), bcrypt password check.
                         Middleware redirects pages by role (UX only); services
                         enforce RBAC on every call (see below): that's the real boundary.
```

**Rejected alternative for auth:** NextAuth/Auth.js. Handles OAuth
providers and session stores we don't need. Two seeded roles and a
login form don't justify the boilerplate.

## Key decision: where RBAC is enforced

**Chosen: the service layer checks the role on every call, not just
middleware.** Middleware only runs for the page routes it's configured to
match. It's fine for UX (redirect an unauthenticated visitor to `/login`,
redirect a customer away from `/admin` pages), but it is not a security
boundary. Nothing stops a customer from reading their session cookie and
firing `POST /api/admin/orders/:id/retry` straight from Postman, bypassing
every page entirely.

So every route handler resolves the session once (`getSession(request)` →
`{ userId, role }`) and passes the acting user into the service call.
Each service function checks authorization itself:

- `OrderService.retry(orderId, actingUser)` throws `ForbiddenError` (→ 403)
  unless `actingUser.role === 'ADMIN'`.
- `OrderService.list(actingUser, filters)`: an admin gets all orders with
  the requested filters; a customer gets their own orders only, scoped by
  `actingUser.userId` from the session, **never** by a customer-supplied
  `customerId` in the query string or body.
- `OrderService.getById(orderId, actingUser)`: a customer fetching another
  customer's order by guessing/incrementing an ID gets 403/404, not the
  order.

This makes the route handlers and the UI irrelevant to the security
guarantee: the check holds even if middleware is misconfigured, skipped,
or the request never touches a page at all. It's also directly unit
testable (`retry() called by a CUSTOMER role throws`), independent of any
HTTP layer.

**Rejected alternative: middleware-only gating.** What this doc originally
implied. Simpler to state, but it only protects navigation, not the API
surface itself, which is exactly the hole a direct API call exploits.

## Data model

- `User(id, email, passwordHash, role[CUSTOMER|ADMIN], createdAt)`
- `Order(id, customerId, domain, provider[GOOGLE|MICROSOFT], mailboxCount, status, idempotencyKey, createdAt, updatedAt)`,
  unique on `(customerId, idempotencyKey)`
- `Mailbox(id, orderId, index, emailAddress?, status[PENDING|ACTIVE|FAILED], createdAt, updatedAt)`
- `AuditLog(id, orderId, fromStatus, toStatus, actorUserId?, createdAt)`. `actorUserId` null means the worker made the change.

## Error responses

Every API error returns `{ error: { code, message } }` with an appropriate
HTTP status, so the frontend has one shape to handle everywhere.

## Testing

- Unit: `order-state-machine.test.ts`. Every valid transition succeeds,
  every invalid one throws, admin-only transitions are rejected for
  non-admin callers.
- Integration: order creation. Same `Idempotency-Key` submitted twice
  results in exactly one `Order` row.

## What's left to decide during implementation

Exact zod schemas, exact component breakdown, test runner (leaning
Vitest), pagination defaults (page=1, pageSize=10). These are
implementation details, not architectural forks, and will be made as
small, visible commits rather than called out here in advance.

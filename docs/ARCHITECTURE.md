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

## Design patterns

| Pattern | Where | Why | Rejected alternative |
|---|---|---|---|
| **State machine** | `lib/state-machine/order-state-machine.ts` | One lookup table defines every legal move; anything else throws a 409. Tests walk every status and event pair. | Status checks scattered through services (`if (order.status === ...)`), easy to get inconsistent. A library like XState is far more than four states need. |
| **Service layer** | `lib/services/` | All business rules and RBAC in one place, callable from routes, the worker and the seed alike. | Logic in route handlers, which the brief rules out and which would let the worker and API drift apart. |
| **Repository** | `lib/repositories/` | Prisma queries in one place, taking a transaction client so services decide transaction boundaries. | Calling Prisma directly from services: workable, but queries like the claim SQL would be mixed in with rules. |
| **Strategy** | `lib/providers/` | `MailboxProvider` interface; Google and Microsoft each implement it and are picked at runtime by `provider-registry.ts`. They share fake-network code by composition (`FakeProviderApi`). | A `switch (order.provider)` inside the worker. Also rejected: a shared base class, which made the two look like one provider with two settings. |
| **Competing consumers (queue and worker)** | `lib/worker/`, `lib/repositories/order-claim-repository.ts` | Workers pull orders from Postgres with `FOR UPDATE SKIP LOCKED`, so any number can run without taking the same order. | BullMQ + Redis (see below). |
| **Lease + fencing token** | `order-claim-repository.ts`, `order-worker.ts` | Crash recovery that stays safe when a worker is slow rather than dead. | Timeout on `updatedAt` alone (see below). |
| **Idempotency key** | `lib/services/order-service.ts`, `lib/client/create-order.ts` | Safe retries of order creation, enforced by a unique constraint. | Dedupe on domain + provider (see below). |

## Key decision: how the worker stays safe

**Chosen: Postgres-native claim, no extra infra.**
The worker is a standalone Node script (`npm run worker`) that polls on an
interval. Each cycle it claims work inside one transaction:

```sql
SELECT id, status FROM "Order"
WHERE status = 'PENDING'
   OR (status = 'PROVISIONING' AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < now()))
ORDER BY "createdAt" LIMIT 1
FOR UPDATE SKIP LOCKED;
-- then, same transaction: PENDING -> PROVISIONING through the state machine,
-- a fresh claimToken, a new lease, and an audit entry.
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
The worker only processes `PENDING` mailboxes; an admin retry resets the
`FAILED` ones to `PENDING` and leaves `ACTIVE` ones alone. An order's
outcome is derived after processing: all mailboxes `ACTIVE` means order
`ACTIVE`; any mailbox `FAILED` means order `FAILED`. Every order status
change is written to `AuditLog` in the same transaction as the change
itself.

### Worker crash recovery: lease plus fencing token

A worker that dies mid-order leaves it stuck in `PROVISIONING` unless
something takes it over. A timeout alone can't tell a crashed worker from
a slow one, so takeover is split into two separate questions:

**When may another worker take over? The lease.** Claiming an order sets
`leaseExpiresAt`. Every saved mailbox result extends it. The claim query
also picks up `PROVISIONING` orders whose lease has run out (or is
missing), using the same `FOR UPDATE SKIP LOCKED`, so two workers can't
take over the same stale order at once.

**Who wins if the old worker was only slow? The fencing token.** Every
claim writes a fresh random `claimToken`. Every write a worker makes
afterwards (saving a mailbox result, extending the lease, finishing the
order) only applies `WHERE id = ? AND "claimToken" = ?`. Once another
worker takes over, the slow worker's token is stale: its next write
changes 0 rows, it sees that, and it stops without touching anything.
The mailbox write happens in the same transaction as the fenced order
update, which holds the order row lock, so a takeover can't slip in
between the check and the write.

- Takeover resumes rather than restarts: only mailboxes still `PENDING`
  are processed, the same resumability the admin retry uses.
- A takeover writes its own `AuditLog` entry (`PROVISIONING → PROVISIONING`,
  with a reason), so crash recovery is visible in the trail, not silent.
- Mailboxes for one order are provisioned with bounded concurrency, so a
  50-mailbox order doesn't run long enough to outlive its own lease.

**What this does not guarantee.** Fencing protects our database, not the
provider. A provider call the slow worker already sent can't be recalled,
so the same mailbox may be requested twice. Every call therefore passes
the mailbox id as an idempotency key, which is how real Google and
Microsoft provisioning APIs avoid duplicates. The mock providers honor it
only within one process, which is a known limitation of the mocks.

**Rejected alternative: reusing `updatedAt` as the heartbeat, with no
token.** This was the first version of this design. `updatedAt` also
changes when an admin acts on an order, and without a token a slow worker
could overwrite the result of the worker that took over from it.

## Key decision: idempotent order creation

**Chosen: client-supplied `Idempotency-Key`.** The create-order form
generates one key (`crypto.randomUUID()`) per intended order and sends it
as a header; retries of the same order reuse it (see Frontend). `Order` has a unique constraint on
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
lib/services/*        → business rules: orderService.createOrder/retryOrder/listOrders/
                         getOrder, authService.authenticate. Orchestrates
                         repositories + the state machine.
lib/repositories/*    → Prisma queries only. No business rules.
lib/state-machine/*   → pure function: transition(current, event) → next | throws.
                         Unit-tested directly, no DB involved.
lib/providers/*       → Strategy pattern: MailboxProvider interface, Google and
                         Microsoft implementations, picked by provider-registry.ts.
lib/worker/*          → claim, provision, finish; uses repositories + state machine.
worker/index.ts       → the polling loop process (no HTTP hop).
lib/auth/*            → signed httpOnly session cookie (jose), bcrypt password check.
middleware.ts         → redirects pages by role (UX only, Edge runtime, no DB); services
                         enforce RBAC on every call (see below): that's the real boundary.
```

**Rejected alternative for auth:** NextAuth/Auth.js. Handles OAuth
providers and session stores we don't need. Two seeded roles and a
login form don't justify the boilerplate.

## Key decision: sessions

**Chosen: a signed JWT in an HttpOnly cookie, with the user reloaded from
the database on every request.** The cookie is `HttpOnly`, `SameSite=Lax`,
`Secure` in production, and lasts 8 hours. It is signed with
`SESSION_SECRET` (HS256 via `jose`, which also runs in Edge middleware).
The token only proves who you are. `getSession` (`lib/auth/session.ts`)
loads the user by id and takes the **role from the database**, so a
deleted user or a changed role takes effect on the next request, not
when the token expires.

- Login checks the password with bcrypt. A wrong password and an unknown
  email return the same message, and an unknown email still runs a
  bcrypt compare against a dummy hash, so response time doesn't reveal
  which emails exist.
- State-changing routes also reject requests whose `Origin` doesn't match
  the host, a cheap CSRF guard on top of `SameSite=Lax`.

**Rejected alternative: a server-side sessions table.** It would make
logout truly revoke a session. With a stateless token, a stolen cookie
keeps working until it expires (up to 8 hours) even after logout. That
is a known limitation, accepted for the time budget; the per-request
user lookup at least cuts off deleted users immediately.

## Key decision: where RBAC is enforced

**Chosen: the service layer checks the role on every call, not just
middleware.** Middleware only runs for the page routes it's configured to
match. It's fine for UX (redirect an unauthenticated visitor to `/login`,
redirect a customer away from `/admin` pages), but it is not a security
boundary. Nothing stops a customer from reading their session cookie and
firing `POST /api/orders/:id/retry` straight from Postman, bypassing
every page entirely.

So every route handler resolves the session once (`getSession(request)` →
`{ userId, role }`) and passes the acting user into the service call.
Each service function checks authorization itself:

- `orderService.retryOrder(actingUser, orderId)` throws `ForbiddenError` (→ 403)
  unless `actingUser.role === 'ADMIN'`.
- `orderService.listOrders(actingUser, filters)`: an admin gets all orders with
  the requested filters; a customer gets their own orders only, scoped by
  `actingUser.userId` from the session, **never** by a customer-supplied
  `customerId` in the query string or body.
- `orderService.getOrder(actingUser, orderId)`: a customer fetching another
  customer's order by guessing an id gets a 404, exactly like a missing
  order, so ids can't be probed.
- `orderService.createOrder` only accepts customers.

| Endpoint | Customer | Admin |
|---|---|---|
| `POST /api/orders` | creates own order | 403 |
| `GET /api/orders?page&pageSize&status&provider` | own orders only | all orders |
| `GET /api/orders/:id` | own order, else 404 | any order |
| `POST /api/orders/:id/retry` | 403 | retries a FAILED order |

This makes the route handlers and the UI irrelevant to the security
guarantee: the check holds even if middleware is misconfigured, skipped,
or the request never touches a page at all. It's also directly unit
testable (`retry() called by a CUSTOMER role throws`), independent of any
HTTP layer.

**Rejected alternative: middleware-only gating.** What this doc originally
implied. Simpler to state, but it only protects navigation, not the API
surface itself, which is exactly the hole a direct API call exploits.

## Frontend

React components only render and collect input. Everything else sits in
`lib/client/`, so it can be read and tested without a browser:

```
lib/client/api.ts              → fetch wrapper: one error type, 401 sends you to login
lib/client/use-polled-query.ts → fetch, then poll while something is still in flight
lib/client/create-order.ts     → Idempotency-Key per intended order, retry policy (tested)
lib/client/use-*.ts            → thin React hooks over the above
components/                    → presentational pieces (table, board, timeline, states)
app/(app)/                     → pages; server layouts check the session and role
```

The form validates with the same zod schema the API uses
(`lib/validation/order-schemas.ts`), so the browser and server can't
disagree about what's valid.

**Live updates: polling.** Lists poll every 3 seconds and order pages every
2, but only while something on screen is `PENDING` or `PROVISIONING`.
Polling stops once everything has settled, pauses while the tab is
hidden, and restarts right after a retry. **Rejected alternative:
WebSockets or server-sent events.** They would push changes instantly,
but need a long-lived connection and a way for the worker process to
notify the web server. Updates every couple of seconds are enough to
watch a mailbox order fill in.

**Idempotent submit.** The form keeps one key for as long as the order
details stay the same. A double click is ignored while a request is out,
network errors and 5xx responses are retried automatically with the same
key, and "Try again" reuses it too, so a retry can never create a second
order. Changing any field makes it a different order and gets a new key.

## Data model

- `User(id, email, passwordHash, role[CUSTOMER|ADMIN], createdAt)`
- `Order(id, customerId, domain, provider[GOOGLE|MICROSOFT], mailboxCount, status, idempotencyKey, claimToken?, leaseExpiresAt?, createdAt, updatedAt)`,
  unique on `(customerId, idempotencyKey)`
- `Mailbox(id, orderId, index, emailAddress?, status[PENDING|ACTIVE|FAILED], createdAt, updatedAt)`
- `AuditLog(id, orderId, fromStatus, toStatus, actorUserId?, reason?, createdAt)`. `actorUserId` null means the worker made the change; `reason` says why in plain words (for example which worker claimed it, or that a lease expired).

## Error responses

Every API error returns `{ error: { code, message } }` with an appropriate
HTTP status, so the frontend has one shape to handle everywhere.

## Testing

Vitest, 132 tests, against a real Postgres test database
(`mailbox_orders_test`, migrated and emptied by `tests/global-setup.ts`),
so the dev data is never touched. Prisma isn't mocked.

- **State machine** (`order-state-machine.test.ts`): every valid
  transition succeeds and every other status and event pair throws.
- **Order creation** (`order-service.test.ts`, `app/api/orders/route.test.ts`):
  the same `Idempotency-Key` twice gives one order, five identical
  concurrent requests give one order, and a reused key with a different
  payload gets a 409.
- **Worker** (`order-worker.test.ts`): two workers at once never process
  the same order or mailbox twice; partial failure; retry redoes only
  failed mailboxes; a crashed worker's order is taken over; a slow worker
  is fenced out and can't overwrite the result.
- **Auth and RBAC**: tampered, expired and wrong-secret tokens; role read
  from the database; customers can't see or retry other orders, even
  calling the API directly.

For the safety code, the tests were also run with the protection removed
(no row lock, no token check, no unique-violation handling) to confirm they
fail, then restored.

## Known limitations

- Logout clears the cookie but can't revoke a copied token before it
  expires (8 hours). A sessions table would fix this.
- No rate limiting on login.
- The mock providers dedupe idempotency keys only within one process; a
  real provider dedupes server-side.
- Next.js 15 bundles an older PostCSS with known advisories that only
  matter for processing untrusted CSS, which this app never does. The fix
  is a major upgrade to Next.js 16.

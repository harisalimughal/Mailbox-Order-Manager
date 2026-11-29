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

- Takeover resumes rather than restarts: only mailboxes not already
  `ACTIVE` are processed, the same resumability the admin retry uses.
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

- `OrderService.retry(orderId, actingUser)` throws `ForbiddenError` (→ 403)
  unless `actingUser.role === 'ADMIN'`.
- `OrderService.list(actingUser, filters)`: an admin gets all orders with
  the requested filters; a customer gets their own orders only, scoped by
  `actingUser.userId` from the session, **never** by a customer-supplied
  `customerId` in the query string or body.
- `OrderService.getOrder(actingUser, orderId)`: a customer fetching another
  customer's order by guessing an id gets a 404, exactly like a missing
  order, so ids can't be probed.
- `OrderService.createOrder` only accepts customers.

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

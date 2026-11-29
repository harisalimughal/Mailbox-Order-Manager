# Phase 1: Project Setup, Database, Core Order Logic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the Next.js/Prisma/Postgres project and implement idempotent, audited order creation with a fully tested state machine, with no auth, no worker, and no UI yet.

**Architecture:** Layered backend only: zod validation at the route boundary, a service layer that owns business rules (idempotency, state transitions, audit logging), thin Prisma repositories, and a pure state machine function, exactly as decided in `docs/ARCHITECTURE.md`.

**Tech Stack:** Next.js (App Router, strict TypeScript), Prisma, PostgreSQL via Docker Compose, zod, Vitest, bcryptjs (pure JS, no native build step needed on Windows).

**Spec:** `docs/ARCHITECTURE.md`

## Global Constraints

- Next.js App Router, strict TypeScript (`"strict": true` in tsconfig).
- PostgreSQL via Prisma; `docker-compose.yml` runs Postgres only, no Redis.
- `.env.example` present and accurate.
- No business logic in route handlers or components; it lives in `lib/services/*`.
- Every API error response is `{ error: { code, message } }` with the matching HTTP status.
- Order creation requires a client-supplied `Idempotency-Key` header; `Order` has a unique constraint on `(customerId, idempotencyKey)`.
- `mailboxCount` must be an integer between 1 and 50 inclusive; `provider` is `GOOGLE` or `MICROSOFT`.
- Every order status change (including creation) writes an `AuditLog` row in the same transaction as the change.
- Vitest is the test runner.
- Out of scope for this phase (deferred to later phases): the `FAILED → PENDING` retry endpoint and its admin-only check, the background worker, all UI, real session/cookie auth. A header-based session stub stands in for real auth so later phases only swap its internals.

## Review Focus

- `mailboxCount` boundaries: 1 and 50 must succeed; 0 and 51 must be rejected (Task 3).
- Order creation with no `Idempotency-Key` header at all must be rejected (400), not silently treated as non-idempotent (Task 6).
- The same `Idempotency-Key` reused by the same customer with a *different* domain/provider/count must return 409, not silently return the original mismatched order (Task 5).
- An unrecognized `provider` value must be rejected by validation before it ever reaches the service (Task 3).
- A request with no session at all must be rejected 401 before the service layer runs (Task 6).

---

## File Structure

```
package.json, tsconfig.json, next.config.mjs, vitest.config.ts, docker-compose.yml, .env.example, .gitignore
app/layout.tsx, app/page.tsx                     - minimal placeholder shell
app/api/orders/route.ts                          - POST handler only
prisma/schema.prisma, prisma/seed.ts
lib/db/prisma.ts                                 - Prisma client singleton
lib/errors.ts                                    - AppError hierarchy, toErrorResponse
lib/validation/order-schemas.ts                  - zod schema for order creation
lib/state-machine/order-state-machine.ts         - pure transition(current, event)
lib/auth/session.ts                              - getSession(request) stub
lib/repositories/order-repository.ts
lib/repositories/mailbox-repository.ts
lib/repositories/audit-log-repository.ts
lib/services/order-service.ts                    - createOrder(actingUser, input, idempotencyKey)
```

---

### Task 1: Project scaffold, Docker Postgres, env config

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.mjs`, `vitest.config.ts`
- Create: `app/layout.tsx`, `app/page.tsx`
- Create: `docker-compose.yml`, `.env.example`, `.gitignore`

**Interfaces:**
- Produces: a buildable Next.js app, a running Postgres reachable at the `DATABASE_URL` in `.env.example`, `npm run typecheck` and `npm test` scripts that later tasks rely on.

- [ ] **Step 1: Scaffold the Next.js app**

Create a minimal Next.js 14+ App Router project with strict TypeScript
(`tsconfig.json` has `"strict": true`), `app/layout.tsx` and `app/page.tsx`
as placeholders. `package.json` scripts: `dev`, `build`, `start`,
`typecheck` (`tsc --noEmit`), `test` (`vitest run`), `test:watch`
(`vitest`), `db:migrate` (`prisma migrate dev`), `db:seed` (`prisma db
seed`).

- [ ] **Step 2: Add `docker-compose.yml` for Postgres only**

One service, named volume, env-driven `POSTGRES_USER`/`POSTGRES_PASSWORD`/
`POSTGRES_DB`, port `5432:5432`.

- [ ] **Step 3: Add `.env.example` and `.gitignore`**

`.env.example` has `DATABASE_URL` matching the compose service.
`.gitignore` excludes `node_modules`, `.next`, `.env`.

- [ ] **Step 4: Verify the scaffold**

Run: `docker compose up -d && npm run typecheck && npm run build`
Expected: Postgres container healthy, typecheck and build both succeed
with zero errors.

- [ ] **Step 5: Commit**

```bash
git add package.json tsconfig.json next.config.mjs vitest.config.ts app docker-compose.yml .env.example .gitignore
git commit -m "Scaffold Next.js project with Docker Postgres"
```

---

### Task 2: Prisma schema, migration, seed data

**Files:**
- Create: `prisma/schema.prisma`
- Create: `prisma/seed.ts`
- Modify: `package.json` (add `prisma.seed` config, add `bcryptjs` + `@prisma/client` + `prisma` deps)

**Interfaces:**
- Consumes: `DATABASE_URL` from Task 1's `.env`.
- Produces: Prisma models `User`, `Order`, `Mailbox`, `AuditLog` and enums
  `Role { CUSTOMER, ADMIN }`, `Provider { GOOGLE, MICROSOFT }`,
  `OrderStatus { PENDING, PROVISIONING, ACTIVE, FAILED }`,
  `MailboxStatus { PENDING, ACTIVE, FAILED }` that every later task's
  repositories and types are built on.

- [ ] **Step 1: Write `prisma/schema.prisma`**

```prisma
model User {
  id           String   @id @default(cuid())
  email        String   @unique
  passwordHash String
  role         Role
  createdAt    DateTime @default(now())
  orders       Order[]
}

model Order {
  id             String      @id @default(cuid())
  customerId     String
  customer       User        @relation(fields: [customerId], references: [id])
  domain         String
  provider       Provider
  mailboxCount   Int
  status         OrderStatus @default(PENDING)
  idempotencyKey String
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt
  mailboxes      Mailbox[]
  auditLogs      AuditLog[]

  @@unique([customerId, idempotencyKey])
}

model Mailbox {
  id           String        @id @default(cuid())
  orderId      String
  order        Order         @relation(fields: [orderId], references: [id])
  index        Int
  emailAddress String?
  status       MailboxStatus @default(PENDING)
  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt
}

model AuditLog {
  id           String       @id @default(cuid())
  orderId      String
  order        Order        @relation(fields: [orderId], references: [id])
  fromStatus   OrderStatus?
  toStatus     OrderStatus
  actorUserId  String?
  createdAt    DateTime     @default(now())
}

enum Role { CUSTOMER ADMIN }
enum Provider { GOOGLE MICROSOFT }
enum OrderStatus { PENDING PROVISIONING ACTIVE FAILED }
enum MailboxStatus { PENDING ACTIVE FAILED }
```

- [ ] **Step 2: Run the migration**

Run: `npx prisma migrate dev --name init`
Expected: migration applies cleanly, `prisma/migrations/` contains the new migration.

- [ ] **Step 3: Write `prisma/seed.ts`**

Seeds exactly two users with bcryptjs-hashed passwords:
`admin@example.com` (role `ADMIN`) and `customer@example.com` (role
`CUSTOMER`). Password for both: `password123` (documented later in the
README). Use `prisma.user.upsert` keyed on email so reseeding is safe.

- [ ] **Step 4: Run and verify the seed**

Run: `npm run db:seed`
Expected: command exits 0; a manual check
(`npx prisma studio` or a one-off `psql` query) shows exactly one admin
and one customer row.

- [ ] **Step 5: Commit**

```bash
git add prisma package.json package-lock.json
git commit -m "Add Prisma schema, migration, and seed data"
```

---

### Task 3: Error handling and validation primitives

**Files:**
- Create: `lib/errors.ts`
- Create: `lib/errors.test.ts`
- Create: `lib/validation/order-schemas.ts`
- Create: `lib/validation/order-schemas.test.ts`

**Interfaces:**
- Produces: `AppError`, `ValidationError`, `UnauthorizedError`,
  `ForbiddenError`, `NotFoundError`, `ConflictError` (all extend `AppError`
  with `status: number` and `code: string`); `toErrorResponse(err: unknown):
  { status: number; body: { error: { code: string; message: string } } }`;
  `createOrderSchema: ZodSchema` and `type CreateOrderInput = { domain:
  string; provider: 'GOOGLE' | 'MICROSOFT'; mailboxCount: number }`. Later
  tasks (4, 5, 6) import these directly.

- [ ] **Step 1: Write the failing tests for `lib/errors.ts`**

```ts
test("toErrorResponse maps ValidationError to 400", () => {
  const { status, body } = toErrorResponse(new ValidationError("bad input"));
  expect(status).toBe(400);
  expect(body).toEqual({ error: { code: "VALIDATION_ERROR", message: "bad input" } });
});

test("toErrorResponse maps an unknown error to 500 with a generic message", () => {
  const { status, body } = toErrorResponse(new Error("boom"));
  expect(status).toBe(500);
  expect(body.error.code).toBe("INTERNAL_ERROR");
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run lib/errors.test.ts`
Expected: FAIL, `toErrorResponse`/`ValidationError` not defined.

- [ ] **Step 3: Implement `lib/errors.ts`**

`AppError` base class with `status` and `code`; `ValidationError` (400,
`VALIDATION_ERROR`), `UnauthorizedError` (401, `UNAUTHORIZED`),
`ForbiddenError` (403, `FORBIDDEN`), `NotFoundError` (404, `NOT_FOUND`),
`ConflictError` (409, `CONFLICT`), each defaulting to a sensible message.
`toErrorResponse` returns the `AppError`'s own status/code/message for
known errors, and `{ status: 500, body: { error: { code:
"INTERNAL_ERROR", message: "Internal server error" } } }` for anything
else (never leak the raw error message for unknown errors).

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run lib/errors.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing tests for the order schema**

```ts
test("accepts mailboxCount at the boundaries (1 and 50)", () => {
  expect(createOrderSchema.safeParse({ domain: "example.com", provider: "GOOGLE", mailboxCount: 1 }).success).toBe(true);
  expect(createOrderSchema.safeParse({ domain: "example.com", provider: "GOOGLE", mailboxCount: 50 }).success).toBe(true);
});

test("rejects mailboxCount outside 1 to 50", () => {
  expect(createOrderSchema.safeParse({ domain: "example.com", provider: "GOOGLE", mailboxCount: 0 }).success).toBe(false);
  expect(createOrderSchema.safeParse({ domain: "example.com", provider: "GOOGLE", mailboxCount: 51 }).success).toBe(false);
});

test("rejects an unrecognized provider", () => {
  expect(createOrderSchema.safeParse({ domain: "example.com", provider: "YAHOO", mailboxCount: 5 }).success).toBe(false);
});

test("rejects a malformed domain", () => {
  expect(createOrderSchema.safeParse({ domain: "not a domain", provider: "GOOGLE", mailboxCount: 5 }).success).toBe(false);
});
```

- [ ] **Step 6: Run to verify failure, then implement `lib/validation/order-schemas.ts`**

`z.object({ domain: z.string().regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i), provider: z.enum(["GOOGLE", "MICROSOFT"]), mailboxCount: z.number().int().min(1).max(50) })`.

- [ ] **Step 7: Run tests to verify pass**

Run: `npx vitest run lib/validation/order-schemas.test.ts`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add lib/errors.ts lib/errors.test.ts lib/validation
git commit -m "Add error response mapping and order input validation"
```

---

### Task 4: Order state machine

**Files:**
- Create: `lib/state-machine/order-state-machine.ts`
- Create: `lib/state-machine/order-state-machine.test.ts`

**Interfaces:**
- Consumes: `AppError` from `lib/errors.ts` (Task 3).
- Produces: `type OrderStatus = "PENDING" | "PROVISIONING" | "ACTIVE" |
  "FAILED"`; `type OrderEvent = "START_PROVISIONING" | "MARK_ACTIVE" |
  "MARK_FAILED" | "RETRY"`; `InvalidTransitionError extends AppError`
  (409, `INVALID_TRANSITION`); `transition(current: OrderStatus, event:
  OrderEvent): OrderStatus`. This function is role-agnostic; the *who may
  call RETRY* check belongs to the service layer in a later phase, not
  here, per `docs/ARCHITECTURE.md`'s RBAC decision.

- [ ] **Step 1: Write the failing tests**

```ts
test.each([
  ["PENDING", "START_PROVISIONING", "PROVISIONING"],
  ["PROVISIONING", "MARK_ACTIVE", "ACTIVE"],
  ["PROVISIONING", "MARK_FAILED", "FAILED"],
  ["FAILED", "RETRY", "PENDING"],
])("transition(%s, %s) -> %s", (current, event, expected) => {
  expect(transition(current as OrderStatus, event as OrderEvent)).toBe(expected);
});

test.each([
  ["PENDING", "MARK_ACTIVE"],
  ["ACTIVE", "RETRY"],
  ["PENDING", "RETRY"],
  ["PROVISIONING", "RETRY"],
  ["ACTIVE", "START_PROVISIONING"],
])("transition(%s, %s) throws InvalidTransitionError", (current, event) => {
  expect(() => transition(current as OrderStatus, event as OrderEvent)).toThrow(InvalidTransitionError);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run lib/state-machine/order-state-machine.test.ts`
Expected: FAIL, `transition` not defined.

- [ ] **Step 3: Implement `transition`**

A lookup table keyed by `${current}:${event}` to the next status; any
miss throws `new InvalidTransitionError(current, event)`.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run lib/state-machine/order-state-machine.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/state-machine
git commit -m "Add pure order state machine with full transition coverage"
```

---

### Task 5: Order creation service (repositories + service, DB-level test)

**Files:**
- Create: `lib/db/prisma.ts`
- Create: `lib/repositories/order-repository.ts`
- Create: `lib/repositories/mailbox-repository.ts`
- Create: `lib/repositories/audit-log-repository.ts`
- Create: `lib/services/order-service.ts`
- Create: `lib/services/order-service.test.ts`

**Interfaces:**
- Consumes: `CreateOrderInput` (Task 3), `transition`/`OrderStatus` (Task
  4), Prisma models (Task 2).
- Produces: `orderService.createOrder(actingUser: { userId: string; role:
  "CUSTOMER" | "ADMIN" }, input: CreateOrderInput, idempotencyKey:
  string): Promise<Order & { mailboxes: Mailbox[] }>`, used directly by
  Task 6's route handler.

- [ ] **Step 1: Write `lib/db/prisma.ts`**

Standard singleton pattern: one `PrismaClient` instance reused across hot
reloads in dev.

- [ ] **Step 2: Write the repositories**

`orderRepository.create(tx, data)`,
`orderRepository.findByCustomerIdAndIdempotencyKey(tx, customerId, key)`,
`mailboxRepository.createMany(tx, orderId, count)`,
`auditLogRepository.create(tx, { orderId, fromStatus, toStatus,
actorUserId })`. Thin Prisma wrappers, no branching logic.

- [ ] **Step 3: Write the failing service tests**

Tests run against the real Docker Postgres from Task 1 (no mocking
Prisma); `beforeEach` truncates `AuditLog`, `Mailbox`, `Order` and
upserts one fixed test customer `User` row.

```ts
test("creates an order with mailboxes and an audit log entry", async () => {
  const order = await orderService.createOrder(testCustomer, validInput, "key-1");
  expect(order.status).toBe("PENDING");
  expect(order.mailboxes).toHaveLength(validInput.mailboxCount);
  const logs = await prisma.auditLog.findMany({ where: { orderId: order.id } });
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ fromStatus: null, toStatus: "PENDING" });
});

test("replays the same order when the same idempotency key is resubmitted", async () => {
  const first = await orderService.createOrder(testCustomer, validInput, "key-2");
  const second = await orderService.createOrder(testCustomer, validInput, "key-2");
  expect(second.id).toBe(first.id);
  expect(await prisma.order.count()).toBe(1);
});

test("rejects reusing an idempotency key with a different payload", async () => {
  await orderService.createOrder(testCustomer, validInput, "key-3");
  const differentInput = { ...validInput, mailboxCount: validInput.mailboxCount + 1 };
  await expect(orderService.createOrder(testCustomer, differentInput, "key-3")).rejects.toThrow(ConflictError);
});
```

- [ ] **Step 4: Run to verify failure**

Run: `npx vitest run lib/services/order-service.test.ts`
Expected: FAIL, `orderService` not defined.

- [ ] **Step 5: Implement `orderService.createOrder`**

Inside one `prisma.$transaction`: look up an existing order for
`(customerId, idempotencyKey)`. If found and its `domain`/`provider`/
`mailboxCount` match `input`, return it as-is (idempotent replay). If
found and they don't match, throw `ConflictError`. If not found, create
the `Order` (status `PENDING`), create `mailboxCount` `Mailbox` rows
(status `PENDING`), and write one `AuditLog` row (`fromStatus: null`,
`toStatus: "PENDING"`, `actorUserId: actingUser.userId`); return the
created order with its mailboxes.

- [ ] **Step 6: Run to verify pass**

Run: `npx vitest run lib/services/order-service.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/db lib/repositories lib/services
git commit -m "Implement idempotent order creation with audit logging"
```

---

### Task 6: POST /api/orders route handler (integration test)

**Files:**
- Create: `lib/auth/session.ts`
- Create: `app/api/orders/route.ts`
- Create: `app/api/orders/route.test.ts`

**Interfaces:**
- Consumes: `orderService.createOrder` (Task 5), `createOrderSchema`
  (Task 3), `toErrorResponse` (Task 3).
- Produces: `getSession(request: Request): { userId: string; role:
  "CUSTOMER" | "ADMIN" } | null` and the live `POST /api/orders` route,
  which Phase 3 will reuse once `getSession` is rewired to real cookies.

- [ ] **Step 1: Write `lib/auth/session.ts` (temporary stub)**

`getSession` reads `x-user-id` and `x-role` request headers and returns
`{ userId, role }`, or `null` if either is missing. A one-line comment
marks this as a placeholder for Phase 3's signed-cookie session, with the
same function signature so call sites never change.

- [ ] **Step 2: Write the failing integration tests**

Test file imports `{ POST }` from the route and calls it directly with a
constructed `Request`, against the real Docker Postgres (same `beforeEach`
cleanup pattern as Task 5).

```ts
test("creates an order and returns 201", async () => {
  const res = await POST(makeRequest({ headers: { "x-user-id": testCustomer.id, "x-role": "CUSTOMER", "Idempotency-Key": "k1" }, body: validInput }));
  expect(res.status).toBe(201);
});

test("returns the same order when replayed with the same Idempotency-Key", async () => {
  const first = await POST(makeRequest({ headers: { "x-user-id": testCustomer.id, "x-role": "CUSTOMER", "Idempotency-Key": "k2" }, body: validInput }));
  const second = await POST(makeRequest({ headers: { "x-user-id": testCustomer.id, "x-role": "CUSTOMER", "Idempotency-Key": "k2" }, body: validInput }));
  expect((await second.json()).id).toBe((await first.json()).id);
});

test("rejects a request with no Idempotency-Key header", async () => {
  const res = await POST(makeRequest({ headers: { "x-user-id": testCustomer.id, "x-role": "CUSTOMER" }, body: validInput }));
  expect(res.status).toBe(400);
});

test("rejects a request with no session", async () => {
  const res = await POST(makeRequest({ headers: { "Idempotency-Key": "k3" }, body: validInput }));
  expect(res.status).toBe(401);
});

test("rejects an invalid payload with the standard error shape", async () => {
  const res = await POST(makeRequest({ headers: { "x-user-id": testCustomer.id, "x-role": "CUSTOMER", "Idempotency-Key": "k4" }, body: { ...validInput, mailboxCount: 51 } }));
  expect(res.status).toBe(400);
  expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
});
```

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run app/api/orders/route.test.ts`
Expected: FAIL, route/module not found.

- [ ] **Step 4: Implement `app/api/orders/route.ts`**

`POST(request)`: call `getSession(request)`, throw `UnauthorizedError` if
`null`; read the `Idempotency-Key` header, throw `ValidationError` if
missing/empty; parse the JSON body with `createOrderSchema.safeParse`,
throw `ValidationError` with the zod issue message on failure; call
`orderService.createOrder(session, input, idempotencyKey)`; return the
order as JSON with status 201. Wrap the whole handler body in try/catch;
on catch, use `toErrorResponse` to build the response. No business logic
beyond this orchestration.

- [ ] **Step 5: Run to verify pass**

Run: `npx vitest run app/api/orders/route.test.ts`
Expected: PASS.

- [ ] **Step 6: Run the full suite and typecheck**

Run: `npm run typecheck && npm test`
Expected: zero type errors, all tests pass.

- [ ] **Step 7: Commit**

```bash
git add lib/auth app/api
git commit -m "Add POST /api/orders route with session stub and validation"
```

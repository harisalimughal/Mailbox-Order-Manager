# Mailbox Order Manager

Internal tool for ordering pre-warmed Google and Microsoft mailboxes.
Built with Next.js (App Router, TypeScript), PostgreSQL and Prisma.

Design decisions are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and
how this was built with Claude Code is in [docs/AI_WORKLOG.md](docs/AI_WORKLOG.md).

## Requirements

- Node.js 20.6 or newer (the worker uses `--env-file`)
- Docker (for Postgres)

## Setup

```bash
npm install
cp .env.example .env
docker compose up -d
```

Postgres runs in Docker on host port **5433** (not the default 5432), so it
won't clash with a Postgres already installed on your machine. The
credentials in `.env.example` are local-only values for this container.

To stop the database when you're done:

```bash
docker compose down        # keeps the data
docker compose down -v     # also deletes the data
```

## Database: migrate and seed

```bash
npx prisma migrate deploy   # apply migrations
npm run db:seed             # create the demo users (safe to re-run)
```

Seeded users (password `password123` for both):

| Role | Email |
|---|---|
| Admin | admin@example.com |
| Customer | customer@example.com |

## Run the app

```bash
npm run dev
```

Then open http://localhost:3000 (Next.js picks the next free port, such as
3001, if 3000 is taken; check the terminal) and sign in with one of the
seeded users above.

## API

All endpoints use the session cookie set by login. Errors always come back
as `{ "error": { "code": "...", "message": "..." } }`.

| Method and path | Who | Notes |
|---|---|---|
| `POST /api/auth/login` | anyone | `{ email, password }`, sets the session cookie |
| `POST /api/auth/logout` | anyone | clears the cookie |
| `GET /api/auth/me` | signed in | current user |
| `POST /api/orders` | customer | `{ domain, provider, mailboxCount }` plus an `Idempotency-Key` header |
| `GET /api/orders` | signed in | `page`, `pageSize` (max 50), `status`, `provider`. Customers only ever see their own |
| `GET /api/orders/:id` | signed in | mailboxes and audit log. Another customer's order is a 404 |
| `POST /api/orders/:id/retry` | admin | only for `FAILED` orders |

Roles are checked in the service layer on every call, so calling the API
directly (curl, Postman) gets the same answer as using the app.

## Run the worker

The worker provisions mailboxes for new orders. Run it in a second terminal:

```bash
npm run worker
```

It polls Postgres for pending orders, so no Redis or queue is needed. You
can start it more than once (in more terminals) and the workers share the
work without ever processing the same order twice.

Press `Ctrl+C` once to let it finish the current order and exit. If a
worker is killed mid-order, another worker picks that order up once its
lease expires (30 seconds by default) and finishes only the mailboxes that
weren't done yet.

Settings (in `.env`, all optional):

| Variable | Default | What it does |
|---|---|---|
| `WORKER_POLL_INTERVAL_MS` | 2000 | How often an idle worker checks for new orders |
| `WORKER_LEASE_MS` | 30000 | How long a silent worker keeps an order before another may take it over |
| `WORKER_MAILBOX_CONCURRENCY` | 5 | Mailboxes provisioned in parallel per order |
| `PROVIDER_FAILURE_RATE` | 0.2 | Chance each mock provider call fails (0 to 1) |

## Tests

```bash
npm test            # run all tests once
npm run typecheck   # strict TypeScript check
```

Some tests use the Docker Postgres, so start it first (`docker compose up -d`).
They clear the order tables before each test, so running them wipes any
local orders you created by hand.

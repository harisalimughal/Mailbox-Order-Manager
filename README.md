# Mailbox Order Manager

**Demo video:** https://www.loom.com/share/13fd58e711cd4a0897c1b7f79a12f90b

Internal tool for ordering pre-warmed Google Workspace and Microsoft 365
mailboxes. Customers place orders, a background worker provisions the
mailboxes, and admins watch everything and retry failures.

Next.js (App Router, TypeScript), PostgreSQL, Prisma.

## Quick start

You need **Node.js 20.6+** and **Docker** (running).

```bash
npm install
cp .env.example .env
docker compose up -d --wait
npm run setup
```

That installs everything, starts Postgres, creates the tables and adds the
demo users and 3 demo orders. Then start the app and the worker, each in its
own terminal:

```bash
npm run dev       # terminal 1: the web app
npm run worker    # terminal 2: provisions the mailboxes
```

Open **http://localhost:3000** and sign in.

| Role | Email | Password |
|---|---|---|
| Customer | `customer@example.com` | `password123` |
| Admin | `admin@example.com` | `password123` |

Customer and admin use the same app on the same port; what you see depends
on who signs in. After signing in you land on your own dashboard:

| Page | Path | Who |
|---|---|---|
| Sign in | `/login` | everyone |
| Your orders | `/orders` | customer |
| New order | `/orders/new` | customer |
| Order details | `/orders/<id>` | customer, own orders only |
| All orders | `/admin/orders` | admin |
| Order details | `/admin/orders/<id>` | admin, any order |

A customer opening an `/admin` page is sent back to their own orders.

## Try it

**As the customer**

1. The 3 demo orders start provisioning as soon as the worker runs. Open one
   to watch its mailboxes turn from amber (being set up) to green (ready),
   or red if one fails. About 1 in 5 mailboxes fails on purpose.
2. Click **New order**, enter a domain, pick a provider and how many
   mailboxes (1 to 50), then **Place order**.

**As the admin**

1. **All orders** shows every customer's orders. Filter by status or
   provider.
2. Find a **Failed** order and click **Retry**. Only the mailboxes that
   failed are redone; the ready ones are kept.
3. Open any order to see the customer, each mailbox, and the full activity
   log: who placed it, which worker handled it, who retried it.

**Want a guaranteed failure?** Stop the worker (`Ctrl+C`) and restart it so
every mailbox fails, place an order, then restart the worker normally and
retry it as the admin:

```bash
PROVIDER_FAILURE_RATE=1 npm run worker          # macOS, Linux, Git Bash
$env:PROVIDER_FAILURE_RATE=1; npm run worker    # PowerShell (close that terminal afterwards)
```

## Run the tests

```bash
npm test             # 132 tests: state machine, idempotency, worker safety, auth, API
npm run typecheck
```

Postgres must be running. Tests use their own database
(`mailbox_orders_test`, created automatically), so your demo data is never
touched.

## How it's built

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the design patterns used,
  why, and what was rejected.
- [docs/AI_WORKLOG.md](docs/AI_WORKLOG.md): how this was built with Claude
  Code, including where it got things wrong.

## Known limitations

- **Providers are mocked.** No real Google or Microsoft accounts are
  created; calls wait a few seconds and fail about 20% of the time.
- **Logout can't revoke a copied session cookie** before it expires (8
  hours). A server-side sessions table would fix this.
- **No rate limiting on login.**
- **Live updates use polling** (every 2 to 3 seconds), not push.
- **A slow worker that loses its order can still send one duplicate
  provider call.** Our data stays correct, and real providers dedupe it by
  the mailbox id we send; the mocks only dedupe within one process.
- **`npm audit` reports a PostCSS advisory** bundled with Next.js 15. It
  only matters when processing untrusted CSS, which this app never does;
  the fix is a major upgrade to Next.js 16.

## Troubleshooting

- **Port 3000 is taken:** Next.js picks the next free port (3001, ...).
  The terminal shows which.
- **`docker compose up` fails:** start Docker Desktop first. Postgres uses
  host port **5433**, so it won't clash with a local Postgres on 5432.
- **New orders stay Pending:** the worker isn't running (`npm run worker`).
- **Start over with a clean database:** `docker compose down -v`, then
  `docker compose up -d --wait` and `npm run setup` again.
- **Stop everything:** `Ctrl+C` in both terminals, then
  `docker compose down`.

## Reference

### API

Every endpoint uses the session cookie set by login. Errors always look
like `{ "error": { "code": "...", "message": "..." } }`.

| Method and path | Who | Notes |
|---|---|---|
| `POST /api/auth/login` | anyone | `{ email, password }`, sets the session cookie |
| `POST /api/auth/logout` | anyone | clears the cookie |
| `GET /api/auth/me` | signed in | current user |
| `POST /api/orders` | customer | `{ domain, provider, mailboxCount }` plus an `Idempotency-Key` header |
| `GET /api/orders` | signed in | `page`, `pageSize` (max 50), `status`, `provider`. Customers only ever see their own |
| `GET /api/orders/:id` | signed in | mailboxes and audit log. Another customer's order is a 404 |
| `POST /api/orders/:id/retry` | admin | only for `FAILED` orders |

Roles are checked on the server for every call, so calling the API directly
(curl, Postman) gets the same answer as using the app.

### The worker

It polls Postgres for pending orders, so there is no Redis or queue to run.
Start it in more than one terminal and the workers share the work without
ever processing the same order twice. `Ctrl+C` once lets it finish the
current order; if a worker is killed mid-order, another one picks the order
up after its lease runs out (30 seconds) and only does the mailboxes that
weren't done yet.

Settings, all optional, in `.env`:

| Variable | Default | What it does |
|---|---|---|
| `WORKER_POLL_INTERVAL_MS` | 2000 | How often an idle worker checks for new orders |
| `WORKER_LEASE_MS` | 30000 | How long a silent worker keeps an order before another may take it over |
| `WORKER_MAILBOX_CONCURRENCY` | 5 | Mailboxes provisioned in parallel per order |
| `PROVIDER_FAILURE_RATE` | 0.2 | Chance each mock provider call fails (0 to 1) |

### Useful commands

| Command | What it does |
|---|---|
| `npm run setup` | Apply migrations and seed users and demo orders (safe to re-run) |
| `npm run db:seed` | Seed only |
| `npm run build` then `npm start` | Production build (set a real `SESSION_SECRET` first) |

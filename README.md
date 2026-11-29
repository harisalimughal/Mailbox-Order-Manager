# Mailbox Order Manager

Internal tool for ordering pre-warmed Google and Microsoft mailboxes.
Built with Next.js (App Router, TypeScript), PostgreSQL and Prisma.

Design decisions are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and
how this was built with Claude Code is in [docs/AI_WORKLOG.md](docs/AI_WORKLOG.md).

## Requirements

- Node.js 20 or newer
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

Then open http://localhost:3000.

## Tests

```bash
npm test            # run all tests once
npm run typecheck   # strict TypeScript check
```

Some tests use the Docker Postgres, so start it first (`docker compose up -d`).
They clear the order tables before each test, so running them wipes any
local orders you created by hand.

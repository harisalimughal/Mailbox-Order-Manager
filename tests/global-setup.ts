import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { testDatabaseUrl } from "./test-database";

// Once per test run: bring the test database up to date and empty it, so every run starts
// clean. Only ever runs against a database whose name ends in _test (see testDatabaseUrl).
export default async function setup(): Promise<void> {
  const url = testDatabaseUrl();
  // Applies migrations only, never drops anything; creates the database if it's missing.
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "AuditLog", "Mailbox", "Order", "User" CASCADE');
  } finally {
    await prisma.$disconnect();
  }
}

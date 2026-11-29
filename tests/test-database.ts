import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Reads DATABASE_URL from the real environment, falling back to .env, without extra dependencies.
function readDatabaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const file = path.resolve(__dirname, "..", ".env");
  if (!existsSync(file)) return undefined;
  const line = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith("DATABASE_URL="));
  return line?.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
}

// Tests run against <dev database>_test (or TEST_DATABASE_URL), never the dev database itself.
export function testDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  const base = explicit ?? readDatabaseUrl();
  if (!base) throw new Error("Set DATABASE_URL in .env (or TEST_DATABASE_URL) before running tests");

  const url = new URL(base);
  if (!explicit) url.pathname = `${url.pathname.replace(/\/$/, "")}_test`;
  if (!url.pathname.endsWith("_test")) {
    throw new Error(`Refusing to run tests against "${url.pathname.slice(1)}": the test database name must end in _test`);
  }
  return url.toString();
}

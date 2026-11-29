import { defineConfig } from "vitest/config";
import path from "node:path";
import { testDatabaseUrl } from "./tests/test-database";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, ".") },
  },
  test: {
    environment: "node",
    globalSetup: "./tests/global-setup.ts",
    env: {
      DATABASE_URL: testDatabaseUrl(),
      SESSION_SECRET: "test-only-session-secret-at-least-32-chars",
    },
    // DB-backed tests share one test database and truncate tables, so files must not run in parallel.
    fileParallelism: false,
  },
});

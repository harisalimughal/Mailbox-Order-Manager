import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, ".") },
  },
  test: {
    environment: "node",
    env: { SESSION_SECRET: "test-only-session-secret-at-least-32-chars" },
    // DB-backed tests share one Postgres and truncate tables, so files must not run in parallel.
    fileParallelism: false,
  },
});

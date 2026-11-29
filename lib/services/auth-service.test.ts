import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { UnauthorizedError } from "@/lib/errors";
import { authService } from "./auth-service";

const email = "auth-test@example.test";
const password = "correct horse battery staple";

beforeAll(async () => {
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.upsert({
    where: { email },
    update: { passwordHash, role: "CUSTOMER" },
    create: { email, passwordHash, role: "CUSTOMER" },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("authService.authenticate", () => {
  test("returns the user for the right password, matching email case-insensitively", async () => {
    const user = await authService.authenticate("  Auth-Test@Example.test ", password);
    expect(user).toMatchObject({ email, role: "CUSTOMER" });
  });

  test("wrong password and unknown email fail with the same error", async () => {
    const wrongPassword = authService.authenticate(email, "nope");
    const unknownEmail = authService.authenticate("nobody@example.test", "nope");

    await expect(wrongPassword).rejects.toThrow(UnauthorizedError);
    await expect(unknownEmail).rejects.toThrow(UnauthorizedError);
    const [a, b] = await Promise.allSettled([wrongPassword, unknownEmail]);
    expect(a.status === "rejected" && a.reason.message).toBe(b.status === "rejected" && b.reason.message);
  });

  test("an unknown email still pays for a bcrypt check, so timing doesn't reveal which emails exist", async () => {
    const time = async (fn: () => Promise<unknown>) => {
      const start = performance.now();
      await fn().catch(() => {});
      return performance.now() - start;
    };
    const known = await time(() => authService.authenticate(email, "nope"));
    const unknown = await time(() => authService.authenticate("nobody@example.test", "nope"));
    // bcrypt cost 10 takes tens of ms; skipping it would make the unknown case near-instant.
    expect(unknown).toBeGreaterThan(known * 0.3);
  });
});

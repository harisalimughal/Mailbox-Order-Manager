import { afterEach, describe, expect, test, vi } from "vitest";
import { SignJWT } from "jose";
import { SESSION_TTL_SECONDS, createSessionToken, verifySessionToken } from "./session-token";

const claims = { userId: "user-1", role: "CUSTOMER" as const };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("session tokens", () => {
  test("a freshly signed token verifies back to the same claims", async () => {
    const token = await createSessionToken(claims);
    expect(await verifySessionToken(token)).toEqual(claims);
  });

  test("a tampered token is rejected", async () => {
    const token = await createSessionToken(claims);
    const [header, , signature] = token.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ sub: "user-1", role: "ADMIN" })).toString("base64url");
    expect(await verifySessionToken(`${header}.${forgedPayload}.${signature}`)).toBeNull();
  });

  test("a token signed with a different secret is rejected", async () => {
    const forged = await new SignJWT({ role: "ADMIN" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-1")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("a-completely-different-secret-value-123"));
    expect(await verifySessionToken(forged)).toBeNull();
  });

  test("an expired token is rejected", async () => {
    vi.useFakeTimers();
    const token = await createSessionToken(claims);
    vi.advanceTimersByTime((SESSION_TTL_SECONDS + 1) * 1000);
    expect(await verifySessionToken(token)).toBeNull();
  });

  test("garbage and empty values are rejected rather than throwing", async () => {
    expect(await verifySessionToken("")).toBeNull();
    expect(await verifySessionToken("not.a.jwt")).toBeNull();
  });

  test("refuses to sign with a missing or short secret", async () => {
    vi.stubEnv("SESSION_SECRET", "too-short");
    await expect(createSessionToken(claims)).rejects.toThrow(/SESSION_SECRET/);
  });

  test("refuses the .env.example placeholder secret in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SESSION_SECRET", "local-dev-only-secret-change-me-in-production");
    await expect(createSessionToken(claims)).rejects.toThrow(/example value/);
  });
});

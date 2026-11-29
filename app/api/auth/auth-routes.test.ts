import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { verifySessionToken } from "@/lib/auth/session-token";
import { cookieHeaderFor, makeRequest } from "@/tests/helpers/auth";
import { POST as login } from "./login/route";
import { POST as logout } from "./logout/route";
import { GET as me } from "./me/route";

const email = "route-login@example.test";
const password = "s3cret-password";
let userId: string;

beforeAll(async () => {
  const user = await prisma.user.upsert({
    where: { email },
    update: { passwordHash: await bcrypt.hash(password, 10), role: "ADMIN" },
    create: { email, passwordHash: await bcrypt.hash(password, 10), role: "ADMIN" },
  });
  userId = user.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

function sessionFrom(res: Response): { value: string; attributes: string } | null {
  const header = res.headers.get("set-cookie");
  const match = header?.match(/(?:^|,\s*)session=([^;]*);?(.*)/i);
  return match ? { value: match[1] ?? "", attributes: match[2] ?? "" } : null;
}

describe("POST /api/auth/login", () => {
  test("sets an HttpOnly, SameSite=Lax session cookie and returns the user without the password hash", async () => {
    const res = await login(makeRequest("/api/auth/login", { method: "POST", body: { email, password } }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.user).toEqual({ id: userId, email, role: "ADMIN" });
    expect(JSON.stringify(json)).not.toContain("passwordHash");

    const cookie = sessionFrom(res);
    expect(cookie).not.toBeNull();
    expect(cookie!.attributes).toMatch(/HttpOnly/i);
    expect(cookie!.attributes).toMatch(/SameSite=lax/i);
    expect(cookie!.attributes).toMatch(/Path=\//i);
    expect(await verifySessionToken(cookie!.value)).toEqual({ userId, role: "ADMIN" });
  });

  test("wrong credentials get a 401 and no cookie", async () => {
    const res = await login(makeRequest("/api/auth/login", { method: "POST", body: { email, password: "wrong" } }));
    expect(res.status).toBe(401);
    expect((await res.json()).error.message).toBe("Invalid email or password");
    expect(sessionFrom(res)).toBeNull();
  });

  test("a malformed body gets a 400", async () => {
    const res = await login(makeRequest("/api/auth/login", { method: "POST", body: { email: "not-an-email" } }));
    expect(res.status).toBe(400);
  });

  test("rejects a cross-site login attempt", async () => {
    const res = await login(
      makeRequest("/api/auth/login", { method: "POST", headers: { origin: "https://evil.example" }, body: { email, password } }),
    );
    expect(res.status).toBe(403);
  });
});

describe("GET /api/auth/me and POST /api/auth/logout", () => {
  test("me returns the logged-in user", async () => {
    const cookie = await cookieHeaderFor({ userId, role: "ADMIN" });
    const res = await me(makeRequest("/api/auth/me", { cookie }));
    expect(res.status).toBe(200);
    expect((await res.json()).user).toEqual({ id: userId, email, role: "ADMIN" });
  });

  test("me is 401 without a session", async () => {
    expect((await me(makeRequest("/api/auth/me"))).status).toBe(401);
  });

  test("the role comes from the database, not the token", async () => {
    // A token claiming CUSTOMER for an ADMIN user (e.g. issued before a role change).
    const cookie = await cookieHeaderFor({ userId, role: "CUSTOMER" });
    expect((await (await me(makeRequest("/api/auth/me", { cookie }))).json()).user.role).toBe("ADMIN");
  });

  test("a token for a user that no longer exists is rejected", async () => {
    const cookie = await cookieHeaderFor({ userId: "deleted-user", role: "ADMIN" });
    expect((await me(makeRequest("/api/auth/me", { cookie }))).status).toBe(401);
  });

  test("logout clears the session cookie", async () => {
    const res = await logout(makeRequest("/api/auth/logout", { method: "POST" }));
    expect(res.status).toBe(200);
    const cookie = sessionFrom(res);
    expect(cookie?.value).toBe("");
    expect(cookie?.attributes).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  });
});

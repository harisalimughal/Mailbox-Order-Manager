import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import type { ActingUser } from "@/lib/auth/acting-user";
import { cookieHeaderFor, makeRequest } from "@/tests/helpers/auth";
import { createTestUser, resetOrderTables } from "@/tests/helpers/db";
import { POST } from "./route";

const validBody = { domain: "example.com", provider: "MICROSOFT", mailboxCount: 2 };

let customer: ActingUser;
let customerCookie: string;

function createRequest(options: { cookie?: string; key?: string; body?: unknown; rawBody?: string; headers?: Record<string, string> }) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.key) headers["idempotency-key"] = options.key;
  return makeRequest("/api/orders", {
    method: "POST",
    cookie: options.cookie,
    headers,
    body: options.rawBody === undefined ? options.body : undefined,
    rawBody: options.rawBody,
  });
}

beforeEach(async () => {
  await resetOrderTables();
  customer = await createTestUser("CUSTOMER");
  customerCookie = await cookieHeaderFor(customer);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/orders", () => {
  test("creates an order and returns 201 with its mailboxes", async () => {
    const res = await POST(createRequest({ cookie: customerCookie, key: "k1", body: validBody }));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json).toMatchObject({ status: "PENDING", domain: "example.com", provider: "MICROSOFT", mailboxCount: 2 });
    expect(json.customerId).toBe(customer.userId);
    expect(json.mailboxes).toHaveLength(2);
  });

  test("replaying the same Idempotency-Key returns the same order and creates nothing new", async () => {
    const first = await POST(createRequest({ cookie: customerCookie, key: "k2", body: validBody }));
    const second = await POST(createRequest({ cookie: customerCookie, key: "k2", body: validBody }));

    expect(second.status).toBe(200);
    expect((await second.json()).id).toBe((await first.json()).id);
    expect(await prisma.order.count()).toBe(1);
  });

  test("reusing a key with a different body returns 409", async () => {
    await POST(createRequest({ cookie: customerCookie, key: "k3", body: validBody }));
    const res = await POST(createRequest({ cookie: customerCookie, key: "k3", body: { ...validBody, mailboxCount: 9 } }));

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("CONFLICT");
  });

  test("rejects a request with no Idempotency-Key header", async () => {
    const res = await POST(createRequest({ cookie: customerCookie, body: validBody }));

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    expect(await prisma.order.count()).toBe(0);
  });

  test("rejects a request with no session", async () => {
    const res = await POST(createRequest({ key: "k4", body: validBody }));

    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHORIZED");
  });

  test("the old x-user-id / x-role headers no longer authenticate anyone", async () => {
    const res = await POST(
      createRequest({ key: "k5", headers: { "x-user-id": customer.userId, "x-role": "CUSTOMER" }, body: validBody }),
    );
    expect(res.status).toBe(401);
    expect(await prisma.order.count()).toBe(0);
  });

  test("rejects an admin creating an order", async () => {
    const admin = await createTestUser("ADMIN");
    const res = await POST(createRequest({ cookie: await cookieHeaderFor(admin), key: "k6", body: validBody }));

    expect(res.status).toBe(403);
  });

  test("rejects a cross-site request even with a valid cookie", async () => {
    const res = await POST(
      createRequest({ cookie: customerCookie, key: "k7", headers: { origin: "https://evil.example" }, body: validBody }),
    );
    expect(res.status).toBe(403);
    expect(await prisma.order.count()).toBe(0);
  });

  test("rejects an invalid payload with the standard error shape", async () => {
    const res = await POST(createRequest({ cookie: customerCookie, key: "k8", body: { ...validBody, mailboxCount: 51 } }));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(json.error.message).toContain("mailboxCount");
  });

  test("rejects a body that isn't valid JSON", async () => {
    const res = await POST(createRequest({ cookie: customerCookie, key: "k9", rawBody: "{not json" }));

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });
});

import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import type { ActingUser } from "@/lib/auth/acting-user";
import { createTestUser, resetOrderTables } from "@/tests/helpers/db";
import { POST } from "./route";

const validBody = { domain: "example.com", provider: "MICROSOFT", mailboxCount: 2 };

let customer: ActingUser;

function makeRequest(options: { headers?: Record<string, string>; body?: unknown; rawBody?: string }): Request {
  return new Request("http://localhost/api/orders", {
    method: "POST",
    headers: { "content-type": "application/json", ...options.headers },
    body: options.rawBody ?? JSON.stringify(options.body),
  });
}

function asCustomer(idempotencyKey?: string): Record<string, string> {
  const headers: Record<string, string> = { "x-user-id": customer.userId, "x-role": "CUSTOMER" };
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  return headers;
}

beforeEach(async () => {
  await resetOrderTables();
  customer = await createTestUser("CUSTOMER");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/orders", () => {
  test("creates an order and returns 201 with its mailboxes", async () => {
    const res = await POST(makeRequest({ headers: asCustomer("k1"), body: validBody }));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json).toMatchObject({ status: "PENDING", domain: "example.com", provider: "MICROSOFT", mailboxCount: 2 });
    expect(json.mailboxes).toHaveLength(2);
  });

  test("replaying the same Idempotency-Key returns the same order and creates nothing new", async () => {
    const first = await POST(makeRequest({ headers: asCustomer("k2"), body: validBody }));
    const second = await POST(makeRequest({ headers: asCustomer("k2"), body: validBody }));

    expect(second.status).toBe(200);
    expect((await second.json()).id).toBe((await first.json()).id);
    expect(await prisma.order.count()).toBe(1);
  });

  test("reusing a key with a different body returns 409", async () => {
    await POST(makeRequest({ headers: asCustomer("k3"), body: validBody }));
    const res = await POST(makeRequest({ headers: asCustomer("k3"), body: { ...validBody, mailboxCount: 9 } }));

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("CONFLICT");
  });

  test("rejects a request with no Idempotency-Key header", async () => {
    const res = await POST(makeRequest({ headers: asCustomer(), body: validBody }));

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    expect(await prisma.order.count()).toBe(0);
  });

  test("rejects a request with no session", async () => {
    const res = await POST(makeRequest({ headers: { "idempotency-key": "k4" }, body: validBody }));

    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHORIZED");
  });

  test("rejects an admin creating an order", async () => {
    const admin = await createTestUser("ADMIN");
    const res = await POST(
      makeRequest({ headers: { "x-user-id": admin.userId, "x-role": "ADMIN", "idempotency-key": "k5" }, body: validBody }),
    );

    expect(res.status).toBe(403);
  });

  test("rejects an invalid payload with the standard error shape", async () => {
    const res = await POST(makeRequest({ headers: asCustomer("k6"), body: { ...validBody, mailboxCount: 51 } }));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(json.error.message).toContain("mailboxCount");
  });

  test("rejects a body that isn't valid JSON", async () => {
    const res = await POST(makeRequest({ headers: asCustomer("k7"), rawBody: "{not json" }));

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });
});

import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import type { ActingUser } from "@/lib/auth/acting-user";
import { orderService } from "@/lib/services/order-service";
import { cookieHeaderFor, makeRequest } from "@/tests/helpers/auth";
import { createTestUser, forceOrderState, resetOrderTables } from "@/tests/helpers/db";
import { POST } from "./route";

let customer: ActingUser;
let admin: ActingUser;
let orderId: string;

function retry(id: string, options: { cookie?: string; headers?: Record<string, string> } = {}) {
  return POST(makeRequest(`/api/orders/${id}/retry`, { method: "POST", ...options }), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(async () => {
  await resetOrderTables();
  customer = await createTestUser("CUSTOMER");
  admin = await createTestUser("ADMIN");
  const { order } = await orderService.createOrder(customer, { domain: "acme.io", provider: "GOOGLE", mailboxCount: 2 }, "r");
  orderId = order.id;
  await forceOrderState(orderId, "FAILED", { 1: "ACTIVE", 2: "FAILED" });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/orders/:id/retry", () => {
  test("an admin can retry a FAILED order", async () => {
    const res = await retry(orderId, { cookie: await cookieHeaderFor(admin) });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.status).toBe("PENDING");
    expect(json.mailboxes.map((m: { status: string }) => m.status)).toEqual(["ACTIVE", "PENDING"]);
  });

  test("a customer gets a 403, even on their own order, called straight at the API", async () => {
    const res = await retry(orderId, { cookie: await cookieHeaderFor(customer) });

    expect(res.status).toBe(403);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("FAILED");
  });

  test("requires a session", async () => {
    expect((await retry(orderId)).status).toBe(401);
  });

  test("rejects a cross-site request", async () => {
    const res = await retry(orderId, { cookie: await cookieHeaderFor(admin), headers: { origin: "https://evil.example" } });
    expect(res.status).toBe(403);
  });

  test("retrying an order that isn't FAILED is a 409", async () => {
    await forceOrderState(orderId, "ACTIVE");
    const res = await retry(orderId, { cookie: await cookieHeaderFor(admin) });

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("INVALID_TRANSITION");
  });

  test("an unknown order is a 404", async () => {
    expect((await retry("nope", { cookie: await cookieHeaderFor(admin) })).status).toBe(404);
  });
});

import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import type { ActingUser } from "@/lib/auth/acting-user";
import { orderService } from "@/lib/services/order-service";
import { cookieHeaderFor, makeRequest } from "@/tests/helpers/auth";
import { createTestUser, forceOrderState, resetOrderTables } from "@/tests/helpers/db";
import { GET as listOrders } from "./route";
import { GET as getOrder } from "./[id]/route";

let alice: ActingUser;
let bob: ActingUser;
let admin: ActingUser;
let aliceCookie: string;
let bobCookie: string;
let adminCookie: string;

async function place(user: ActingUser, key: string, provider: "GOOGLE" | "MICROSOFT" = "GOOGLE") {
  const { order } = await orderService.createOrder(user, { domain: `${key}.io`, provider, mailboxCount: 1 }, key);
  return order;
}

function detail(id: string, cookie?: string) {
  return getOrder(makeRequest(`/api/orders/${id}`, { cookie }), { params: Promise.resolve({ id }) });
}

beforeEach(async () => {
  await resetOrderTables();
  alice = await createTestUser("CUSTOMER", "alice@example.test");
  bob = await createTestUser("CUSTOMER", "bob@example.test");
  admin = await createTestUser("ADMIN", "admin-reader@example.test");
  aliceCookie = await cookieHeaderFor(alice);
  bobCookie = await cookieHeaderFor(bob);
  adminCookie = await cookieHeaderFor(admin);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/orders", () => {
  test("a customer only sees their own orders", async () => {
    await place(alice, "a1");
    await place(alice, "a2");
    await place(bob, "b1");

    const json = await (await listOrders(makeRequest("/api/orders", { cookie: aliceCookie }))).json();

    expect(json.total).toBe(2);
    expect(json.items.map((o: { domain: string }) => o.domain).sort()).toEqual(["a1.io", "a2.io"]);
  });

  test("a customer can't widen the scope with a customerId query param", async () => {
    await place(bob, "b1");
    const res = await listOrders(makeRequest(`/api/orders?customerId=${bob.userId}`, { cookie: aliceCookie }));
    expect((await res.json()).total).toBe(0);
  });

  test("an admin sees every customer's orders, with the customer's email", async () => {
    await place(alice, "a1");
    await place(bob, "b1");

    const json = await (await listOrders(makeRequest("/api/orders", { cookie: adminCookie }))).json();

    expect(json.total).toBe(2);
    expect(json.items.map((o: { customer: { email: string } }) => o.customer.email).sort()).toEqual([
      "alice@example.test",
      "bob@example.test",
    ]);
  });

  test("admin can filter by status and provider", async () => {
    const failedGoogle = await place(alice, "fg", "GOOGLE");
    const failedMicrosoft = await place(bob, "fm", "MICROSOFT");
    await place(alice, "pg", "GOOGLE");
    await forceOrderState(failedGoogle.id, "FAILED");
    await forceOrderState(failedMicrosoft.id, "FAILED");

    const byStatus = await (await listOrders(makeRequest("/api/orders?status=FAILED", { cookie: adminCookie }))).json();
    const both = await (
      await listOrders(makeRequest("/api/orders?status=FAILED&provider=MICROSOFT", { cookie: adminCookie }))
    ).json();

    expect(byStatus.total).toBe(2);
    expect(both.items.map((o: { id: string }) => o.id)).toEqual([failedMicrosoft.id]);
  });

  test("paginates newest first and reports totals", async () => {
    for (let i = 1; i <= 12; i++) await place(alice, `p${String(i).padStart(2, "0")}`);

    const page1 = await (await listOrders(makeRequest("/api/orders?pageSize=5", { cookie: aliceCookie }))).json();
    const page3 = await (await listOrders(makeRequest("/api/orders?page=3&pageSize=5", { cookie: aliceCookie }))).json();

    expect(page1).toMatchObject({ page: 1, pageSize: 5, total: 12, totalPages: 3 });
    expect(page1.items[0].domain).toBe("p12.io");
    expect(page3.items.map((o: { domain: string }) => o.domain)).toEqual(["p02.io", "p01.io"]);
  });

  test.each(["page=0", "pageSize=0", "pageSize=51", "status=DONE", "provider=YAHOO", "page=abc"])(
    "rejects an invalid query (%s) with a 400",
    async (query) => {
      const res = await listOrders(makeRequest(`/api/orders?${query}`, { cookie: adminCookie }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    },
  );

  test("requires a session", async () => {
    expect((await listOrders(makeRequest("/api/orders"))).status).toBe(401);
  });

  test("each row carries mailbox counts by status instead of every mailbox", async () => {
    const { order } = await orderService.createOrder(alice, { domain: "count.io", provider: "GOOGLE", mailboxCount: 3 }, "cnt");
    await forceOrderState(order.id, "PROVISIONING", { 1: "ACTIVE", 2: "FAILED" });

    const json = await (await listOrders(makeRequest("/api/orders", { cookie: aliceCookie }))).json();

    expect(json.items[0].mailboxSummary).toEqual({ PENDING: 1, ACTIVE: 1, FAILED: 1 });
    expect(json.items[0]).not.toHaveProperty("mailboxes");
  });

  test("never exposes the worker's claim token", async () => {
    await place(alice, "a1");
    const json = await (await listOrders(makeRequest("/api/orders", { cookie: adminCookie }))).json();
    expect(json.items[0]).not.toHaveProperty("claimToken");
    expect(json.items[0]).not.toHaveProperty("leaseExpiresAt");
  });
});

describe("GET /api/orders/:id", () => {
  test("a customer gets their own order with mailboxes and the audit trail", async () => {
    const order = await place(alice, "mine");
    const res = await detail(order.id, aliceCookie);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.mailboxes).toHaveLength(1);
    expect(json.auditLogs).toEqual([
      expect.objectContaining({ fromStatus: null, toStatus: "PENDING", reason: "Order created", actorEmail: "alice@example.test" }),
    ]);
    expect(json).not.toHaveProperty("claimToken");
  });

  test("another customer's order is a 404, so its existence isn't revealed", async () => {
    const order = await place(alice, "private");
    const res = await detail(order.id, bobCookie);

    expect(res.status).toBe(404);
    expect((await detail("no-such-order", bobCookie)).status).toBe(404);
  });

  test("an admin can open any order", async () => {
    const order = await place(alice, "any");
    expect((await detail(order.id, adminCookie)).status).toBe(200);
  });

  test("requires a session", async () => {
    const order = await place(alice, "anon");
    expect((await detail(order.id)).status).toBe(401);
  });
});

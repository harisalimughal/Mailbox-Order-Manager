import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { ConflictError, ForbiddenError, ValidationError } from "@/lib/errors";
import type { ActingUser } from "@/lib/auth/acting-user";
import type { CreateOrderInput } from "@/lib/validation/order-schemas";
import { createTestUser, resetOrderTables } from "@/tests/helpers/db";
import { orderService } from "./order-service";

const input: CreateOrderInput = { domain: "example.com", provider: "GOOGLE", mailboxCount: 3 };

let customer: ActingUser;
let otherCustomer: ActingUser;
let admin: ActingUser;

beforeEach(async () => {
  await resetOrderTables();
  customer = await createTestUser("CUSTOMER");
  otherCustomer = await createTestUser("CUSTOMER", "test-other-customer@example.test");
  admin = await createTestUser("ADMIN");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("orderService.createOrder", () => {
  test("creates a PENDING order with one PENDING mailbox per count and a creation audit entry", async () => {
    const order = await orderService.createOrder(customer, input, "key-1");

    expect(order.status).toBe("PENDING");
    expect(order.customerId).toBe(customer.userId);
    expect(order.mailboxes.map((m) => m.index)).toEqual([1, 2, 3]);
    expect(order.mailboxes.every((m) => m.status === "PENDING")).toBe(true);

    const logs = await prisma.auditLog.findMany({ where: { orderId: order.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ fromStatus: null, toStatus: "PENDING", actorUserId: customer.userId });
  });

  test("returns the same order when the same idempotency key is resubmitted", async () => {
    const first = await orderService.createOrder(customer, input, "key-2");
    const second = await orderService.createOrder(customer, input, "key-2");

    expect(second.id).toBe(first.id);
    expect(await prisma.order.count()).toBe(1);
    expect(await prisma.mailbox.count()).toBe(3);
    expect(await prisma.auditLog.count()).toBe(1);
  });

  test("creates exactly one order when the same key arrives concurrently", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => orderService.createOrder(customer, input, "key-race")),
    );

    expect(new Set(results.map((o) => o.id)).size).toBe(1);
    expect(await prisma.order.count()).toBe(1);
    expect(await prisma.mailbox.count()).toBe(3);
    expect(await prisma.auditLog.count()).toBe(1);
  });

  test("rejects reusing a key with a different payload", async () => {
    await orderService.createOrder(customer, input, "key-3");
    await expect(
      orderService.createOrder(customer, { ...input, mailboxCount: 4 }, "key-3"),
    ).rejects.toThrow(ConflictError);
    expect(await prisma.order.count()).toBe(1);
  });

  test("treats the same key from different customers as different orders", async () => {
    const a = await orderService.createOrder(customer, input, "shared-key");
    const b = await orderService.createOrder(otherCustomer, input, "shared-key");
    expect(a.id).not.toBe(b.id);
  });

  test("rejects an empty or overly long idempotency key", async () => {
    await expect(orderService.createOrder(customer, input, "")).rejects.toThrow(ValidationError);
    await expect(orderService.createOrder(customer, input, "   ")).rejects.toThrow(ValidationError);
    await expect(orderService.createOrder(customer, input, "x".repeat(256))).rejects.toThrow(ValidationError);
  });

  test("only customers can create orders", async () => {
    await expect(orderService.createOrder(admin, input, "key-admin")).rejects.toThrow(ForbiddenError);
    expect(await prisma.order.count()).toBe(0);
  });
});

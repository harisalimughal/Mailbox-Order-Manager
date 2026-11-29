import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import type { ActingUser } from "@/lib/auth/acting-user";
import { InvalidTransitionError } from "@/lib/state-machine/order-state-machine";
import { createTestUser, forceOrderState, resetOrderTables } from "@/tests/helpers/db";
import { orderService } from "./order-service";

let customer: ActingUser;
let admin: ActingUser;
let orderId: string;

beforeEach(async () => {
  await resetOrderTables();
  customer = await createTestUser("CUSTOMER");
  admin = await createTestUser("ADMIN");
  const { order } = await orderService.createOrder(
    customer,
    { domain: "acme.io", provider: "GOOGLE", mailboxCount: 3 },
    "retry-test",
  );
  orderId = order.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("orderService.retryOrder", () => {
  test("moves a FAILED order back to PENDING, resets only FAILED mailboxes, and logs it", async () => {
    await forceOrderState(orderId, "FAILED", { 1: "ACTIVE", 2: "FAILED", 3: "ACTIVE" });

    const order = await orderService.retryOrder(admin, orderId);

    expect(order.status).toBe("PENDING");
    expect(order.mailboxes.map((m) => [m.index, m.status, m.emailAddress])).toEqual([
      [1, "ACTIVE", "existing1@example.test"],
      [2, "PENDING", null],
      [3, "ACTIVE", "existing3@example.test"],
    ]);

    const last = await prisma.auditLog.findFirst({ where: { orderId }, orderBy: { createdAt: "desc" } });
    expect(last).toMatchObject({ fromStatus: "FAILED", toStatus: "PENDING", actorUserId: admin.userId });
  });

  test("customers cannot retry, even their own order", async () => {
    await forceOrderState(orderId, "FAILED");
    await expect(orderService.retryOrder(customer, orderId)).rejects.toThrow(ForbiddenError);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("FAILED");
  });

  test.each(["PENDING", "PROVISIONING", "ACTIVE"] as const)("rejects retrying a %s order", async (status) => {
    await forceOrderState(orderId, status);
    await expect(orderService.retryOrder(admin, orderId)).rejects.toThrow(InvalidTransitionError);
  });

  test("returns 404 for an unknown order", async () => {
    await expect(orderService.retryOrder(admin, "does-not-exist")).rejects.toThrow(NotFoundError);
  });

  test("two admins clicking retry at once: one succeeds, one gets a 409, one audit entry", async () => {
    await forceOrderState(orderId, "FAILED", { 2: "FAILED" });

    const results = await Promise.allSettled([
      orderService.retryOrder(admin, orderId),
      orderService.retryOrder(admin, orderId),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.status === "rejected" && rejected.reason).toBeInstanceOf(InvalidTransitionError);
    expect(await prisma.auditLog.count({ where: { orderId, fromStatus: "FAILED" } })).toBe(1);
  });
});

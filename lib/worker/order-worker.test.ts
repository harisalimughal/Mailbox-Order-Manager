import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@/lib/db/prisma";
import type { ActingUser } from "@/lib/auth/acting-user";
import { orderService } from "@/lib/services/order-service";
import { createTestUser, forceOrderState, resetOrderTables } from "@/tests/helpers/db";
import { ScriptedProvider, registryOf } from "@/tests/helpers/scripted-provider";
import { createOrderWorker, type OrderWorker, type ProcessResult } from "./order-worker";

let customer: ActingUser;
let admin: ActingUser;

function makeWorker(workerId: string, provider: ScriptedProvider, overrides: { mailboxConcurrency?: number } = {}) {
  return createOrderWorker({
    workerId,
    providers: registryOf(provider),
    leaseMs: 60_000,
    mailboxConcurrency: overrides.mailboxConcurrency ?? 5,
  });
}

async function createOrder(mailboxCount: number, key: string) {
  const { order } = await orderService.createOrder(customer, { domain: "acme.io", provider: "GOOGLE", mailboxCount }, key);
  return order;
}

async function drain(worker: OrderWorker): Promise<ProcessResult[]> {
  const results: ProcessResult[] = [];
  for (let r = await worker.processNextOrder(); r; r = await worker.processNextOrder()) results.push(r);
  return results;
}

async function expireLease(orderId: string) {
  await prisma.$executeRaw`UPDATE "Order" SET "leaseExpiresAt" = now() - interval '1 second' WHERE id = ${orderId}`;
}

async function auditTrail(orderId: string) {
  const logs = await prisma.auditLog.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
  return logs.map((l) => [l.fromStatus, l.toStatus, l.reason]);
}

beforeEach(async () => {
  await resetOrderTables();
  customer = await createTestUser("CUSTOMER");
  admin = await createTestUser("ADMIN");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("order worker", () => {
  test("provisions every mailbox and marks the order ACTIVE, with a full audit trail", async () => {
    const order = await createOrder(3, "happy");
    const worker = makeWorker("w1", new ScriptedProvider("p"));

    expect(await worker.processNextOrder()).toEqual({ orderId: order.id, outcome: "ACTIVE" });

    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { mailboxes: { orderBy: { index: "asc" } } } });
    expect(saved.status).toBe("ACTIVE");
    expect(saved.claimToken).toBeNull();
    expect(saved.mailboxes.map((m) => m.emailAddress)).toEqual(["box1-p@acme.io", "box2-p@acme.io", "box3-p@acme.io"]);
    expect(await auditTrail(order.id)).toEqual([
      [null, "PENDING", "Order created"],
      ["PENDING", "PROVISIONING", "Claimed by worker w1"],
      ["PROVISIONING", "ACTIVE", "3 of 3 mailboxes provisioned"],
    ]);
  });

  test("a partial failure marks the order FAILED but keeps the mailboxes that worked", async () => {
    const order = await createOrder(3, "partial");
    const worker = makeWorker("w1", new ScriptedProvider("p", { failIndexes: [2] }));

    expect((await worker.processNextOrder())?.outcome).toBe("FAILED");

    const mailboxes = await prisma.mailbox.findMany({ where: { orderId: order.id }, orderBy: { index: "asc" } });
    expect(mailboxes.map((m) => m.status)).toEqual(["ACTIVE", "FAILED", "ACTIVE"]);
    expect((await auditTrail(order.id)).at(-1)).toEqual(["PROVISIONING", "FAILED", "2 of 3 mailboxes provisioned"]);
  });

  test("after an admin retry, only the failed mailbox is provisioned again", async () => {
    const order = await createOrder(3, "retry");
    const provider = new ScriptedProvider("p", { failIndexes: [2] });
    const worker = makeWorker("w1", provider);
    await worker.processNextOrder();
    const before = await prisma.mailbox.findMany({ where: { orderId: order.id }, orderBy: { index: "asc" } });

    provider.behavior = {};
    await orderService.retryOrder(admin, order.id);
    expect((await worker.processNextOrder())?.outcome).toBe("ACTIVE");

    const [m1, m2, m3] = before;
    expect(provider.callsFor(m1!.id)).toBe(1);
    expect(provider.callsFor(m2!.id)).toBe(2);
    expect(provider.callsFor(m3!.id)).toBe(1);
    const after = await prisma.mailbox.findMany({ where: { orderId: order.id }, orderBy: { index: "asc" } });
    expect(after[0]!.emailAddress).toBe(m1!.emailAddress);
    expect(after[2]!.emailAddress).toBe(m3!.emailAddress);
  });

  test("two workers running at once never process the same order or mailbox twice", async () => {
    const orders = [];
    for (let i = 0; i < 6; i++) orders.push(await createOrder(3, `concurrent-${i}`));
    const provider = new ScriptedProvider("p", { maxDelayMs: 30 });
    const workerA = makeWorker("A", provider);
    const workerB = makeWorker("B", provider);

    const [resultsA, resultsB] = await Promise.all([drain(workerA), drain(workerB)]);

    const processed = [...resultsA, ...resultsB].map((r) => r.orderId).sort();
    expect(processed).toEqual(orders.map((o) => o.id).sort());
    expect(resultsA.length).toBeGreaterThan(0);
    expect(resultsB.length).toBeGreaterThan(0);

    expect(provider.calls).toHaveLength(18);
    expect(new Set(provider.calls.map((c) => c.idempotencyKey)).size).toBe(18);
    expect(await prisma.order.count({ where: { status: "ACTIVE" } })).toBe(6);
    expect(await prisma.auditLog.count({ where: { reason: { startsWith: "Claimed by worker" } } })).toBe(6);
  });

  test("a crashed worker's order is left alone while its lease is valid, then taken over and resumed", async () => {
    const order = await createOrder(3, "crash");
    const crashed = makeWorker("crashed", new ScriptedProvider("dead"));
    const claim = await crashed.claimNextOrder();
    // The crashed worker had saved mailbox 1 before dying, then never came back.
    await forceOrderState(order.id, "PROVISIONING", { 1: "ACTIVE" });
    expect(claim?.order.id).toBe(order.id);

    const rescuerProvider = new ScriptedProvider("rescuer");
    const rescuer = makeWorker("rescuer", rescuerProvider);
    expect(await rescuer.processNextOrder()).toBeNull();

    await expireLease(order.id);
    expect(await rescuer.processNextOrder()).toEqual({ orderId: order.id, outcome: "ACTIVE" });

    expect(rescuerProvider.calls.map((c) => c.index)).toEqual([2, 3]);
    expect(await auditTrail(order.id)).toContainEqual([
      "PROVISIONING",
      "PROVISIONING",
      "Lease expired, taken over by worker rescuer",
    ]);
  });

  test("a slow worker whose lease was taken over is fenced out and can't overwrite the result", async () => {
    const order = await createOrder(2, "slow");
    const mailboxes = await prisma.mailbox.findMany({ where: { orderId: order.id }, orderBy: { index: "asc" } });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => (markStarted = resolve));
    const slowProvider = new ScriptedProvider("slow", {
      hold: async (request) => {
        if (request.index === 1) {
          markStarted();
          await gate;
        }
      },
    });

    const slow = makeWorker("slow", slowProvider, { mailboxConcurrency: 1 });
    const slowRun = slow.processNextOrder();
    await started;

    // Not crashed, just stuck in a long provider call. Its lease runs out and another worker takes over.
    await expireLease(order.id);
    const fastProvider = new ScriptedProvider("fast");
    const fast = makeWorker("fast", fastProvider);
    expect(await fast.processNextOrder()).toEqual({ orderId: order.id, outcome: "ACTIVE" });

    release();
    expect(await slowRun).toEqual({ orderId: order.id, outcome: "LEASE_LOST" });

    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { mailboxes: { orderBy: { index: "asc" } } } });
    expect(saved.status).toBe("ACTIVE");
    expect(saved.mailboxes.map((m) => m.emailAddress)).toEqual(["box1-fast@acme.io", "box2-fast@acme.io"]);
    expect(await prisma.auditLog.count({ where: { orderId: order.id, toStatus: "ACTIVE" } })).toBe(1);
    // The slow worker stopped after being fenced and never started mailbox 2.
    expect(slowProvider.callsFor(mailboxes[1]!.id)).toBe(0);
    // Known limitation: mailbox 1 was requested from both workers. Fencing protects our data, not the
    // provider call already in flight; the mailbox id idempotency key is what dedupes it at a real provider.
    expect(slowProvider.callsFor(mailboxes[0]!.id)).toBe(1);
    expect(fastProvider.callsFor(mailboxes[0]!.id)).toBe(1);
  });

  test("never picks up orders that are FAILED or ACTIVE", async () => {
    const failed = await createOrder(1, "failed");
    const active = await createOrder(1, "active");
    await forceOrderState(failed.id, "FAILED");
    await forceOrderState(active.id, "ACTIVE");
    const provider = new ScriptedProvider("p");

    expect(await makeWorker("w1", provider).processNextOrder()).toBeNull();
    expect(provider.calls).toHaveLength(0);
  });
});

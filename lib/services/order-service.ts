import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { ActingUser } from "@/lib/auth/acting-user";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import type { CreateOrderInput } from "@/lib/validation/order-schemas";
import { orderRepository, type OrderWithMailboxes } from "@/lib/repositories/order-repository";
import { mailboxRepository } from "@/lib/repositories/mailbox-repository";
import { auditLogRepository } from "@/lib/repositories/audit-log-repository";
import { userRepository } from "@/lib/repositories/user-repository";
import { InvalidTransitionError, transition } from "@/lib/state-machine/order-state-machine";
import type { ListOrdersQuery } from "@/lib/validation/order-query-schemas";
import { toOrderDetailView, toOrderListItem, type OrderDetailView } from "./order-views";

const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

export type CreateOrderResult = { order: OrderWithMailboxes; created: boolean };

function assertSamePayload(existing: OrderWithMailboxes, input: CreateOrderInput): void {
  const same =
    existing.domain === input.domain &&
    existing.provider === input.provider &&
    existing.mailboxCount === input.mailboxCount;
  if (!same) {
    throw new ConflictError("This Idempotency-Key was already used for a different order");
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

async function createOrder(
  actingUser: ActingUser,
  input: CreateOrderInput,
  idempotencyKey: string,
): Promise<CreateOrderResult> {
  if (actingUser.role !== "CUSTOMER") {
    throw new ForbiddenError("Only customers can create orders");
  }
  const key = idempotencyKey.trim();
  if (!key || key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new ValidationError(`Idempotency-Key must be 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`);
  }

  const existing = await orderRepository.findByIdempotencyKey(prisma, actingUser.userId, key);
  if (existing) {
    assertSamePayload(existing, input);
    return { order: existing, created: false };
  }

  try {
    const order = await prisma.$transaction(async (tx) => {
      const order = await orderRepository.create(tx, { customerId: actingUser.userId, ...input, idempotencyKey: key });
      await mailboxRepository.createForOrder(tx, order.id, input.mailboxCount);
      await auditLogRepository.record(tx, {
        orderId: order.id,
        fromStatus: null,
        toStatus: order.status,
        actorUserId: actingUser.userId,
        reason: "Order created",
      });
      const created = await orderRepository.findByIdWithMailboxes(tx, order.id);
      if (!created) throw new NotFoundError("Order disappeared during creation");
      return created;
    });
    return { order, created: true };
  } catch (error) {
    // A concurrent request with the same key won the insert. The unique
    // constraint is the real guard; return what the winner created.
    if (!isUniqueViolation(error)) throw error;
    const winner = await orderRepository.findByIdempotencyKey(prisma, actingUser.userId, key);
    if (!winner) throw error;
    assertSamePayload(winner, input);
    return { order: winner, created: false };
  }
}

async function retryOrder(actingUser: ActingUser, orderId: string): Promise<OrderWithMailboxes> {
  if (actingUser.role !== "ADMIN") {
    throw new ForbiddenError("Only admins can retry orders");
  }

  return prisma.$transaction(async (tx) => {
    const order = await orderRepository.findByIdWithMailboxes(tx, orderId);
    if (!order) throw new NotFoundError("Order not found");

    const next = transition(order.status, "RETRY");
    // Conditional on the status we just read, so two concurrent retries can't both apply.
    const moved = await orderRepository.updateStatusIfCurrent(tx, orderId, order.status, next);
    if (!moved) {
      const current = await orderRepository.findByIdWithMailboxes(tx, orderId);
      throw new InvalidTransitionError(current?.status ?? order.status, "RETRY");
    }

    // ACTIVE mailboxes are left alone, so the worker only redoes what failed.
    await mailboxRepository.resetFailedToPending(tx, orderId);
    await auditLogRepository.record(tx, {
      orderId,
      fromStatus: order.status,
      toStatus: next,
      actorUserId: actingUser.userId,
      reason: "Retried by admin",
    });

    const updated = await orderRepository.findByIdWithMailboxes(tx, orderId);
    if (!updated) throw new NotFoundError("Order not found");
    return updated;
  });
}

async function listOrders(actingUser: ActingUser, query: ListOrdersQuery) {
  const where: Prisma.OrderWhereInput = { status: query.status, provider: query.provider };
  // Customers are always scoped to their own orders, whatever the query string says.
  if (actingUser.role !== "ADMIN") where.customerId = actingUser.userId;

  const skip = (query.page - 1) * query.pageSize;
  const [orders, total] = await orderRepository.list(prisma, where, skip, query.pageSize);
  return {
    items: orders.map(toOrderListItem),
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.ceil(total / query.pageSize),
  };
}

async function getOrder(actingUser: ActingUser, orderId: string): Promise<OrderDetailView> {
  const order = await orderRepository.findDetail(prisma, orderId);
  // Someone else's order looks exactly like a missing one, so ids can't be probed.
  if (!order || (actingUser.role !== "ADMIN" && order.customerId !== actingUser.userId)) {
    throw new NotFoundError("Order not found");
  }
  const actorIds = [...new Set(order.auditLogs.flatMap((log) => (log.actorUserId ? [log.actorUserId] : [])))];
  return toOrderDetailView(order, await userRepository.findEmailsByIds(prisma, actorIds));
}

export const orderService = { createOrder, retryOrder, listOrders, getOrder };

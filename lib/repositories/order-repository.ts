import type { AuditLog, Order, Mailbox, OrderStatus, Prisma, Provider } from "@prisma/client";
import type { Db } from "@/lib/db/prisma";

export type OrderWithMailboxes = Order & { mailboxes: Mailbox[] };
export type OrderWithCustomer = Order & { customer: { email: string } };
export type OrderListRecord = OrderWithCustomer & { mailboxes: Pick<Mailbox, "status">[] };
export type OrderDetailRecord = OrderWithMailboxes & OrderWithCustomer & { auditLogs: AuditLog[] };

const withMailboxes = { mailboxes: { orderBy: { index: "asc" } } } as const;
const withCustomerEmail = { customer: { select: { email: true } } } as const;

export const orderRepository = {
  create(
    db: Db,
    data: { customerId: string; domain: string; provider: Provider; mailboxCount: number; idempotencyKey: string },
  ): Promise<Order> {
    return db.order.create({ data });
  },

  findByIdempotencyKey(db: Db, customerId: string, idempotencyKey: string): Promise<OrderWithMailboxes | null> {
    return db.order.findUnique({
      where: { customerId_idempotencyKey: { customerId, idempotencyKey } },
      include: withMailboxes,
    });
  },

  findByIdWithMailboxes(db: Db, id: string): Promise<OrderWithMailboxes | null> {
    return db.order.findUnique({ where: { id }, include: withMailboxes });
  },

  list(db: Db, where: Prisma.OrderWhereInput, skip: number, take: number): Promise<[OrderListRecord[], number]> {
    return Promise.all([
      db.order.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: { ...withCustomerEmail, mailboxes: { select: { status: true } } },
      }),
      db.order.count({ where }),
    ]);
  },

  findDetail(db: Db, id: string): Promise<OrderDetailRecord | null> {
    return db.order.findUnique({
      where: { id },
      include: {
        ...withMailboxes,
        ...withCustomerEmail,
        auditLogs: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      },
    });
  },

  // Compare-and-set: only applies if the order is still in `from`. Returns whether it applied.
  async updateStatusIfCurrent(db: Db, id: string, from: OrderStatus, to: OrderStatus): Promise<boolean> {
    const { count } = await db.order.updateMany({
      where: { id, status: from },
      data: { status: to, claimToken: null, leaseExpiresAt: null },
    });
    return count === 1;
  },
};

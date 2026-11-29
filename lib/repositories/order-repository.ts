import type { Order, Mailbox, Provider } from "@prisma/client";
import type { Db } from "@/lib/db/prisma";

export type OrderWithMailboxes = Order & { mailboxes: Mailbox[] };

const withMailboxes = { mailboxes: { orderBy: { index: "asc" } } } as const;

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
};

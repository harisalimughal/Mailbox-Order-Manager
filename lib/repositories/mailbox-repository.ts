import type { MailboxStatus } from "@prisma/client";
import type { Db } from "@/lib/db/prisma";

export const mailboxRepository = {
  async createForOrder(db: Db, orderId: string, count: number): Promise<void> {
    await db.mailbox.createMany({
      data: Array.from({ length: count }, (_, i) => ({ orderId, index: i + 1 })),
    });
  },

  async recordResult(db: Db, id: string, status: MailboxStatus, emailAddress: string | null): Promise<void> {
    await db.mailbox.update({ where: { id }, data: { status, emailAddress } });
  },

  async countByStatus(db: Db, orderId: string): Promise<Record<MailboxStatus, number>> {
    const groups = await db.mailbox.groupBy({ by: ["status"], where: { orderId }, _count: { _all: true } });
    const counts: Record<MailboxStatus, number> = { PENDING: 0, ACTIVE: 0, FAILED: 0 };
    for (const group of groups) counts[group.status] = group._count._all;
    return counts;
  },

  async resetFailedToPending(db: Db, orderId: string): Promise<void> {
    await db.mailbox.updateMany({
      where: { orderId, status: "FAILED" },
      data: { status: "PENDING", emailAddress: null },
    });
  },
};

import type { Db } from "@/lib/db/prisma";

export const mailboxRepository = {
  async createForOrder(db: Db, orderId: string, count: number): Promise<void> {
    await db.mailbox.createMany({
      data: Array.from({ length: count }, (_, i) => ({ orderId, index: i + 1 })),
    });
  },
};

import type { OrderStatus } from "@prisma/client";
import type { Db } from "@/lib/db/prisma";

export const auditLogRepository = {
  async record(
    db: Db,
    entry: {
      orderId: string;
      fromStatus: OrderStatus | null;
      toStatus: OrderStatus;
      actorUserId: string | null;
      reason?: string;
    },
  ): Promise<void> {
    await db.auditLog.create({ data: entry });
  },
};

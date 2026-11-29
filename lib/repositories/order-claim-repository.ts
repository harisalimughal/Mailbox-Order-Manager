import type { OrderStatus } from "@prisma/client";
import type { Db } from "@/lib/db/prisma";

// Lease times use the database clock (now()), so workers on different machines agree on expiry.
export const orderClaimRepository = {
  // Row-locks the oldest claimable order. Other workers skip it (SKIP LOCKED) until this transaction ends.
  async lockNextClaimable(db: Db): Promise<{ id: string; status: OrderStatus } | null> {
    const rows = await db.$queryRaw<{ id: string; status: OrderStatus }[]>`
      SELECT id, status FROM "Order"
      WHERE status = 'PENDING'
         OR (status = 'PROVISIONING' AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < now()))
      ORDER BY "createdAt"
      LIMIT 1
      FOR UPDATE SKIP LOCKED`;
    return rows[0] ?? null;
  },

  async assignClaim(db: Db, id: string, status: OrderStatus, claimToken: string, leaseMs: number): Promise<void> {
    await db.$executeRaw`
      UPDATE "Order"
      SET status = ${status}::"OrderStatus",
          "claimToken" = ${claimToken},
          "leaseExpiresAt" = now() + make_interval(secs => ${leaseMs / 1000}::double precision),
          "updatedAt" = now()
      WHERE id = ${id}`;
  },

  // Fenced write: only succeeds while this worker's token is still the current one.
  async renewLeaseIfOwner(db: Db, id: string, claimToken: string, leaseMs: number): Promise<boolean> {
    const count = await db.$executeRaw`
      UPDATE "Order"
      SET "leaseExpiresAt" = now() + make_interval(secs => ${leaseMs / 1000}::double precision),
          "updatedAt" = now()
      WHERE id = ${id} AND "claimToken" = ${claimToken} AND status = 'PROVISIONING'`;
    return count === 1;
  },

  async lockIfOwner(db: Db, id: string, claimToken: string): Promise<boolean> {
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Order"
      WHERE id = ${id} AND "claimToken" = ${claimToken} AND status = 'PROVISIONING'
      FOR UPDATE`;
    return rows.length === 1;
  },
};

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "reason" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "claimToken" TEXT,
ADD COLUMN     "leaseExpiresAt" TIMESTAMP(3);

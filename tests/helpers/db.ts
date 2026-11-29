import type { MailboxStatus, OrderStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { ActingUser } from "@/lib/auth/acting-user";

export async function resetOrderTables(): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "AuditLog", "Mailbox", "Order" CASCADE');
}

// Puts an order straight into a given state, for tests that start mid-lifecycle.
export async function forceOrderState(
  orderId: string,
  status: OrderStatus,
  mailboxStatuses: Record<number, MailboxStatus> = {},
): Promise<void> {
  await prisma.order.update({ where: { id: orderId }, data: { status } });
  for (const [index, mailboxStatus] of Object.entries(mailboxStatuses)) {
    await prisma.mailbox.update({
      where: { orderId_index: { orderId, index: Number(index) } },
      data: {
        status: mailboxStatus,
        emailAddress: mailboxStatus === "ACTIVE" ? `existing${index}@example.test` : null,
      },
    });
  }
}

export async function createTestUser(role: Role, email = `test-${role.toLowerCase()}@example.test`): Promise<ActingUser> {
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, role, passwordHash: "not-used-in-tests" },
  });
  return { userId: user.id, role: user.role };
}

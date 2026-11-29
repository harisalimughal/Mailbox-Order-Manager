import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { ActingUser } from "@/lib/auth/acting-user";

export async function resetOrderTables(): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "AuditLog", "Mailbox", "Order" CASCADE');
}

export async function createTestUser(role: Role, email = `test-${role.toLowerCase()}@example.test`): Promise<ActingUser> {
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, role, passwordHash: "not-used-in-tests" },
  });
  return { userId: user.id, role: user.role };
}

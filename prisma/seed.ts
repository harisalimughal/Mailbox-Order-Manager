import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db/prisma";
import { orderService } from "@/lib/services/order-service";
import type { CreateOrderInput } from "@/lib/validation/order-schemas";

const SEED_PASSWORD = "password123";

const users = [
  { email: "admin@example.com", role: Role.ADMIN },
  { email: "customer@example.com", role: Role.CUSTOMER },
];

// Placed through the real order service, so they get a proper audit trail and the worker
// provisions them like any other order. Fixed idempotency keys make re-seeding a no-op.
const demoOrders: Array<CreateOrderInput & { key: string }> = [
  { key: "seed-demo-1", domain: "northwind.io", provider: "GOOGLE", mailboxCount: 3 },
  { key: "seed-demo-2", domain: "contoso.io", provider: "MICROSOFT", mailboxCount: 5 },
  { key: "seed-demo-3", domain: "fabrikam.io", provider: "GOOGLE", mailboxCount: 2 },
];

async function main() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: { role: user.role, passwordHash },
      create: { email: user.email, role: user.role, passwordHash },
    });
    console.log(`User: ${user.email} (${user.role.toLowerCase()}), password ${SEED_PASSWORD}`);
  }

  const customer = await prisma.user.findUniqueOrThrow({ where: { email: "customer@example.com" } });
  for (const { key, ...input } of demoOrders) {
    const { order, created } = await orderService.createOrder({ userId: customer.id, role: "CUSTOMER" }, input, key);
    console.log(`Demo order: ${order.domain}, ${order.mailboxCount} mailboxes (${created ? "created" : "already there"})`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

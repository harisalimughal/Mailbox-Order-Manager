import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const SEED_PASSWORD = "password123";

const users = [
  { email: "admin@example.com", role: Role.ADMIN },
  { email: "customer@example.com", role: Role.CUSTOMER },
];

async function main() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: { role: user.role, passwordHash },
      create: { email: user.email, role: user.role, passwordHash },
    });
    console.log(`Seeded ${user.role.toLowerCase()}: ${user.email}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

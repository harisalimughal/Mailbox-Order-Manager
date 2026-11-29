import type { User } from "@prisma/client";
import type { Db } from "@/lib/db/prisma";

export const userRepository = {
  findByEmail(db: Db, email: string): Promise<User | null> {
    return db.user.findUnique({ where: { email } });
  },

  findById(db: Db, id: string): Promise<User | null> {
    return db.user.findUnique({ where: { id } });
  },

  async findEmailsByIds(db: Db, ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } });
    return new Map(users.map((u) => [u.id, u.email]));
  },
};

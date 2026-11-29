import bcrypt from "bcryptjs";
import type { SessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { UnauthorizedError } from "@/lib/errors";
import { userRepository } from "@/lib/repositories/user-repository";

// Compared against when the email doesn't exist, so a miss costs the same bcrypt time as a hit.
// (bcrypt hash of a random value nobody knows, same cost factor as the real hashes.)
const DUMMY_HASH = "$2b$10$MR4sScGW6OFSJLRm6modSuMsvKMfwlfwx/CT6Jl3X8OGlG1o9iILu";

async function authenticate(email: string, password: string): Promise<SessionUser> {
  const user = await userRepository.findByEmail(prisma, email.trim().toLowerCase());
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw new UnauthorizedError("Invalid email or password");
  return { userId: user.id, role: user.role, email: user.email };
}

export const authService = { authenticate };

import type { ActingUser } from "@/lib/auth/acting-user";
import { SESSION_COOKIE, readCookie } from "@/lib/auth/session-cookie";
import { verifySessionToken } from "@/lib/auth/session-token";
import { prisma } from "@/lib/db/prisma";
import { userRepository } from "@/lib/repositories/user-repository";

export type SessionUser = ActingUser & { email: string };

// The token proves who you are; the role always comes from the database, so a deleted
// user or a role change takes effect on the next request rather than at token expiry.
export async function getSession(request: Request): Promise<SessionUser | null> {
  const claims = await verifySessionToken(readCookie(request, SESSION_COOKIE) ?? "");
  if (!claims) return null;
  const user = await userRepository.findById(prisma, claims.userId);
  if (!user) return null;
  return { userId: user.id, role: user.role, email: user.email };
}

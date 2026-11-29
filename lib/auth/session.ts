import { cookies } from "next/headers";
import type { ActingUser } from "@/lib/auth/acting-user";
import { SESSION_COOKIE, readCookie } from "@/lib/auth/session-cookie";
import { verifySessionToken } from "@/lib/auth/session-token";
import { prisma } from "@/lib/db/prisma";
import { userRepository } from "@/lib/repositories/user-repository";

export type SessionUser = ActingUser & { email: string };

// The token proves who you are; the role always comes from the database, so a deleted
// user or a role change takes effect on the next request rather than at token expiry.
async function sessionFromToken(token: string | null | undefined): Promise<SessionUser | null> {
  const claims = await verifySessionToken(token ?? "");
  if (!claims) return null;
  const user = await userRepository.findById(prisma, claims.userId);
  if (!user) return null;
  return { userId: user.id, role: user.role, email: user.email };
}

export function getSession(request: Request): Promise<SessionUser | null> {
  return sessionFromToken(readCookie(request, SESSION_COOKIE));
}

// Same check for server components, which read cookies from the request context.
export async function getPageSession(): Promise<SessionUser | null> {
  return sessionFromToken((await cookies()).get(SESSION_COOKIE)?.value);
}

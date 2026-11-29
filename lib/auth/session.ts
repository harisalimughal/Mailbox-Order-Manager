import type { ActingUser } from "@/lib/auth/acting-user";

// TEMPORARY until Phase 3: trusts x-user-id / x-role headers, so it is NOT secure.
// Phase 3 replaces the body with signed-cookie verification; the signature stays the same.
export function getSession(request: Request): ActingUser | null {
  const userId = request.headers.get("x-user-id");
  const role = request.headers.get("x-role");
  if (!userId || (role !== "CUSTOMER" && role !== "ADMIN")) return null;
  return { userId, role };
}

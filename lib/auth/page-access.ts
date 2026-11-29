import type { ActingUser } from "@/lib/auth/acting-user";

// Page redirects only (UX). Every real access decision is made again by the API and services.
function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function decidePageAccess(pathname: string, session: ActingUser | null): string | null {
  if (pathname === "/login") return session ? "/" : null;

  if (!session) {
    return pathname === "/" ? "/login" : `/login?next=${encodeURIComponent(pathname)}`;
  }
  if (isUnder(pathname, "/admin") && session.role !== "ADMIN") return "/";
  return null;
}

// Only same-site paths, so a crafted ?next= can't send someone to another site after login.
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}

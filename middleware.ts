import { NextResponse, type NextRequest } from "next/server";
import { decidePageAccess } from "@/lib/auth/page-access";
import { SESSION_COOKIE } from "@/lib/auth/session-cookie";
import { verifySessionToken } from "@/lib/auth/session-token";

// Redirects pages only. It checks the token signature but can't reach the database on the
// Edge runtime, so it is never the authorization boundary; the API and services are.
export async function middleware(request: NextRequest) {
  const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value ?? "");
  const target = decidePageAccess(request.nextUrl.pathname, session);
  return target ? NextResponse.redirect(new URL(target, request.url)) : NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};

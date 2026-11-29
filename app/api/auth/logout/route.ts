import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth/session-cookie";
import { assertSameOrigin, handleRoute } from "@/lib/http/route-helpers";

export function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    assertSameOrigin(request);
    return clearSessionCookie(NextResponse.json({ ok: true }));
  });
}

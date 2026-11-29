import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth/session-cookie";
import { createSessionToken } from "@/lib/auth/session-token";
import { assertSameOrigin, handleRoute, parseJsonBody } from "@/lib/http/route-helpers";
import { authService } from "@/lib/services/auth-service";
import { loginSchema } from "@/lib/validation/auth-schemas";

export function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    assertSameOrigin(request);
    const { email, password } = await parseJsonBody(request, loginSchema);
    const user = await authService.authenticate(email, password);
    const response = NextResponse.json({ user: { id: user.userId, email: user.email, role: user.role } });
    return setSessionCookie(response, await createSessionToken(user));
  });
}

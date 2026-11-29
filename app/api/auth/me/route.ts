import { handleRoute, requireSession } from "@/lib/http/route-helpers";

export function GET(request: Request): Promise<Response> {
  return handleRoute(async () => {
    const session = await requireSession(request);
    return Response.json({ user: { id: session.userId, email: session.email, role: session.role } });
  });
}

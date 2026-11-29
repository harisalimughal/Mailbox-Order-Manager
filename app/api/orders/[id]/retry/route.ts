import { assertSameOrigin, handleRoute, requireSession } from "@/lib/http/route-helpers";
import { orderService } from "@/lib/services/order-service";
import { toOrderView } from "@/lib/services/order-views";

type Context = { params: Promise<{ id: string }> };

// Admin-only: enforced inside orderService.retryOrder, not here and not by middleware.
export function POST(request: Request, { params }: Context): Promise<Response> {
  return handleRoute(async () => {
    assertSameOrigin(request);
    const session = await requireSession(request);
    const { id } = await params;
    return Response.json(toOrderView(await orderService.retryOrder(session, id)));
  });
}

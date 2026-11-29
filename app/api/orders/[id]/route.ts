import { handleRoute, requireSession } from "@/lib/http/route-helpers";
import { orderService } from "@/lib/services/order-service";

type Context = { params: Promise<{ id: string }> };

export function GET(request: Request, { params }: Context): Promise<Response> {
  return handleRoute(async () => {
    const session = await requireSession(request);
    const { id } = await params;
    return Response.json(await orderService.getOrder(session, id));
  });
}

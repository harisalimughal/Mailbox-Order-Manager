import { ValidationError } from "@/lib/errors";
import { assertSameOrigin, handleRoute, parseJsonBody, parseQuery, requireSession } from "@/lib/http/route-helpers";
import { orderService } from "@/lib/services/order-service";
import { toOrderView } from "@/lib/services/order-views";
import { listOrdersQuerySchema } from "@/lib/validation/order-query-schemas";
import { createOrderSchema } from "@/lib/validation/order-schemas";

export function GET(request: Request): Promise<Response> {
  return handleRoute(async () => {
    const session = await requireSession(request);
    const query = parseQuery(request, listOrdersQuerySchema);
    return Response.json(await orderService.listOrders(session, query));
  });
}

export function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    assertSameOrigin(request);
    const session = await requireSession(request);

    const idempotencyKey = request.headers.get("idempotency-key");
    if (!idempotencyKey) throw new ValidationError("Idempotency-Key header is required");

    const input = await parseJsonBody(request, createOrderSchema);
    const { order, created } = await orderService.createOrder(session, input, idempotencyKey);
    return Response.json(toOrderView(order), { status: created ? 201 : 200 });
  });
}

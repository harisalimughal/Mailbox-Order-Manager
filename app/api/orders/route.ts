import { getSession } from "@/lib/auth/session";
import { UnauthorizedError, ValidationError } from "@/lib/errors";
import { handleRoute, parseJsonBody } from "@/lib/http/route-helpers";
import { orderService } from "@/lib/services/order-service";
import { createOrderSchema } from "@/lib/validation/order-schemas";

export function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    const session = getSession(request);
    if (!session) throw new UnauthorizedError();

    const idempotencyKey = request.headers.get("idempotency-key");
    if (!idempotencyKey) throw new ValidationError("Idempotency-Key header is required");

    const input = await parseJsonBody(request, createOrderSchema);
    const { order, created } = await orderService.createOrder(session, input, idempotencyKey);
    return Response.json(order, { status: created ? 201 : 200 });
  });
}

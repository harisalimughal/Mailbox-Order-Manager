import type { ZodType, ZodTypeDef } from "zod";
import { getSession, type SessionUser } from "@/lib/auth/session";
import { ForbiddenError, UnauthorizedError, ValidationError, toErrorResponse } from "@/lib/errors";

export async function handleRoute(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    if (status === 500) console.error(error);
    return Response.json(body, { status });
  }
}

export async function requireSession(request: Request): Promise<SessionUser> {
  const session = await getSession(request);
  if (!session) throw new UnauthorizedError();
  return session;
}

// CSRF guard for cookie-authenticated writes, on top of SameSite=Lax: browsers always send
// Origin on cross-site POSTs, so a mismatch means the request came from another site.
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("host") ?? new URL(request.url).host;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ForbiddenError("Cross-site request rejected");
  }
  if (originHost !== host) throw new ForbiddenError("Cross-site request rejected");
}

// Input is `unknown` so T is the parsed output (defaults applied), not the raw input shape.
type Schema<T> = ZodType<T, ZodTypeDef, unknown>;

function parseWith<T>(schema: Schema<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message))
      .join("; ");
    throw new ValidationError(message);
  }
  return result.data;
}

export async function parseJsonBody<T>(request: Request, schema: Schema<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }
  return parseWith(schema, raw);
}

export function parseQuery<T>(request: Request, schema: Schema<T>): T {
  return parseWith(schema, Object.fromEntries(new URL(request.url).searchParams));
}

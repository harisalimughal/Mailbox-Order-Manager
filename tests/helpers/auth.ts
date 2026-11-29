import type { ActingUser } from "@/lib/auth/acting-user";
import { SESSION_COOKIE } from "@/lib/auth/session-cookie";
import { createSessionToken } from "@/lib/auth/session-token";

export async function cookieHeaderFor(user: ActingUser): Promise<string> {
  return `${SESSION_COOKIE}=${await createSessionToken(user)}`;
}

export function makeRequest(
  url: string,
  options: { method?: string; cookie?: string; headers?: Record<string, string>; body?: unknown; rawBody?: string } = {},
): Request {
  const headers: Record<string, string> = { ...options.headers };
  if (options.cookie) headers.cookie = options.cookie;
  const hasBody = options.body !== undefined || options.rawBody !== undefined;
  if (hasBody) headers["content-type"] = "application/json";
  return new Request(new URL(url, "http://localhost"), {
    method: options.method ?? "GET",
    headers,
    body: hasBody ? (options.rawBody ?? JSON.stringify(options.body)) : undefined,
  });
}

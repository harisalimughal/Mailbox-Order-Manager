export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  // 5xx and network failures are worth retrying; 4xx answers won't change on a resend.
  get retryable(): boolean {
    return this.status === 0 || this.status >= 500;
  }
}

function redirectToLogin(): void {
  const next = `${window.location.pathname}${window.location.search}`;
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

// A 401 normally means the session ended, so send the user to sign in. The login form
// opts out, because there a 401 just means wrong credentials.
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  { redirectOnUnauthorized = true }: { redirectOnUnauthorized?: boolean } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers },
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection and try again.");
  }

  const body = await response.json().catch(() => null);
  if (response.ok) return body as T;

  if (response.status === 401 && redirectOnUnauthorized && typeof window !== "undefined") redirectToLogin();
  throw new ApiError(
    response.status,
    body?.error?.code ?? "UNKNOWN",
    body?.error?.message ?? `Request failed (${response.status})`,
  );
}

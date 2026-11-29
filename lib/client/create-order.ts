import { apiFetch, ApiError } from "./api";
import type { CreateOrderInput, OrderDetail } from "./types";

export type KeyedAttempt = { key: string; fingerprint: string };

// One Idempotency-Key per intended order: resubmitting the same order (double click,
// "Try again", automatic retry) reuses it; changing any field makes it a new order.
export function keyForAttempt(
  previous: KeyedAttempt | null,
  input: CreateOrderInput,
  newKey: () => string = () => crypto.randomUUID(),
): KeyedAttempt {
  const fingerprint = JSON.stringify({ domain: input.domain, provider: input.provider, mailboxCount: input.mailboxCount });
  if (previous && previous.fingerprint === fingerprint) return previous;
  return { key: newKey(), fingerprint };
}

type RetryOptions = { retries?: number; backoffMs?: number; sleep?: (ms: number) => Promise<void> };

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function createOrderRequest(
  input: CreateOrderInput,
  idempotencyKey: string,
  { retries = 2, backoffMs = 600, sleep = defaultSleep }: RetryOptions = {},
): Promise<OrderDetail> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await apiFetch<OrderDetail>("/api/orders", {
        method: "POST",
        headers: { "idempotency-key": idempotencyKey },
        body: JSON.stringify(input),
      });
    } catch (error) {
      // Safe to resend only because the key is the same: the server returns the
      // original order instead of creating a second one.
      if (!(error instanceof ApiError) || !error.retryable || attempt >= retries) throw error;
      await sleep(backoffMs * (attempt + 1));
    }
  }
}

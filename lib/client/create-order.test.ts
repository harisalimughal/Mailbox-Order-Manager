import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "./api";
import { createOrderRequest, keyForAttempt } from "./create-order";

const input = { domain: "acme.io", provider: "GOOGLE" as const, mailboxCount: 3 };
const noSleep = () => Promise.resolve();

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("keyForAttempt", () => {
  test("first attempt gets a new key", () => {
    const attempt = keyForAttempt(null, input, () => "k1");
    expect(attempt).toEqual({ key: "k1", fingerprint: JSON.stringify(input) });
  });

  test("resubmitting the same order keeps the same key", () => {
    const first = keyForAttempt(null, input, () => "k1");
    expect(keyForAttempt(first, { ...input }, () => "k2").key).toBe("k1");
  });

  test("changing any field means a different order, so a new key", () => {
    const first = keyForAttempt(null, input, () => "k1");
    expect(keyForAttempt(first, { ...input, mailboxCount: 4 }, () => "k2").key).toBe("k2");
  });
});

describe("createOrderRequest", () => {
  test("retries network errors and 5xx with the same Idempotency-Key, then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse(503, { error: { code: "INTERNAL_ERROR", message: "busy" } }))
      .mockResolvedValueOnce(jsonResponse(201, { id: "order-1" }));
    vi.stubGlobal("fetch", fetchMock);

    const order = await createOrderRequest(input, "key-abc", { retries: 2, sleep: noSleep });

    expect(order).toEqual({ id: "order-1" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const keys = fetchMock.mock.calls.map(([, init]) => (init as RequestInit & { headers: Record<string, string> }).headers["idempotency-key"]);
    expect(keys).toEqual(["key-abc", "key-abc", "key-abc"]);
  });

  test("does not retry a 4xx, since resending won't change the answer", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(400, { error: { code: "VALIDATION_ERROR", message: "domain: bad" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createOrderRequest(input, "key-abc", { retries: 2, sleep: noSleep })).rejects.toMatchObject({
      status: 400,
      message: "domain: bad",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("gives up after the retry budget and reports a retryable error", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    const error = await createOrderRequest(input, "key-abc", { retries: 2, sleep: noSleep }).catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).retryable).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

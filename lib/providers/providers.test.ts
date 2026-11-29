import { describe, expect, test, vi } from "vitest";
import { GoogleMailboxProvider } from "./google-provider";
import { MicrosoftMailboxProvider } from "./microsoft-provider";
import { ProviderError } from "./mailbox-provider";
import { createProviderRegistry } from "./provider-registry";

const request = { idempotencyKey: "mbx-1", domain: "acme.io", index: 3 };
const noSleep = () => Promise.resolve();

describe("simulated mailbox providers", () => {
  test("Google and Microsoft are separate strategies with their own address formats", async () => {
    const google = new GoogleMailboxProvider({ failureRate: 0, sleep: noSleep });
    const microsoft = new MicrosoftMailboxProvider({ failureRate: 0, sleep: noSleep });

    expect((await google.provision(request)).emailAddress).toBe("user03@acme.io");
    expect((await microsoft.provision(request)).emailAddress).toBe("mailbox-3@acme.io");
  });

  test("fails when the random draw is under the failure rate, succeeds otherwise", async () => {
    const failing = new GoogleMailboxProvider({ failureRate: 0.2, random: () => 0.19, sleep: noSleep });
    const passing = new GoogleMailboxProvider({ failureRate: 0.2, random: () => 0.2, sleep: noSleep });

    await expect(failing.provision(request)).rejects.toThrow(ProviderError);
    await expect(passing.provision(request)).resolves.toEqual({ emailAddress: "user03@acme.io" });
  });

  test("waits a delay inside the configured range before answering", async () => {
    const sleep = vi.fn(noSleep);
    const provider = new MicrosoftMailboxProvider({
      failureRate: 0,
      minDelayMs: 1000,
      maxDelayMs: 3000,
      random: () => 0.5,
      sleep,
    });

    await provider.provision(request);
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  test("a repeated call with the same idempotency key returns the same mailbox without a new failure roll", async () => {
    // Draw order per call: delay, then failure roll. Only the first call's failure roll passes;
    // every later draw would fail, so the second call must not roll at all.
    let draws = 0;
    const provider = new GoogleMailboxProvider({
      failureRate: 0.2,
      random: () => (++draws === 2 ? 0.9 : 0.0),
      sleep: noSleep,
    });

    const first = await provider.provision(request);
    const second = await provider.provision(request);

    expect(second).toEqual(first);
    expect(provider.provisionedCount).toBe(1);
  });

  test("a failed call is not remembered, so it can be retried", async () => {
    let draws = 0;
    const provider = new GoogleMailboxProvider({
      failureRate: 0.2,
      random: () => (++draws <= 2 ? 0.0 : 0.9),
      sleep: noSleep,
    });

    await expect(provider.provision(request)).rejects.toThrow(ProviderError);
    await expect(provider.provision(request)).resolves.toEqual({ emailAddress: "user03@acme.io" });
  });
});

describe("createProviderRegistry", () => {
  test("maps each provider enum to its strategy", () => {
    const registry = createProviderRegistry();
    expect(registry.GOOGLE).toBeInstanceOf(GoogleMailboxProvider);
    expect(registry.MICROSOFT).toBeInstanceOf(MicrosoftMailboxProvider);
  });
});

import { ProviderError, type ProvisionRequest } from "./mailbox-provider";

export type SimulationOptions = {
  failureRate?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Stands in for a remote provisioning API: slow, sometimes fails, and dedupes on the
// idempotency key the way real provider APIs do. Each provider owns its own instance.
export class FakeProviderApi {
  private readonly failureRate: number;
  private readonly minDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly random: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly created = new Map<string, string>();

  constructor(
    private readonly providerName: string,
    options: SimulationOptions & { minDelayMs: number; maxDelayMs: number },
  ) {
    this.failureRate = options.failureRate ?? 0.2;
    this.minDelayMs = options.minDelayMs;
    this.maxDelayMs = options.maxDelayMs;
    this.random = options.random ?? Math.random;
    this.sleep = options.sleep ?? defaultSleep;
  }

  get createdCount(): number {
    return this.created.size;
  }

  async createMailbox(request: ProvisionRequest, emailAddress: string): Promise<string> {
    await this.sleep(Math.round(this.minDelayMs + this.random() * (this.maxDelayMs - this.minDelayMs)));

    const existing = this.created.get(request.idempotencyKey);
    if (existing) return existing;

    if (this.random() < this.failureRate) {
      throw new ProviderError(this.providerName, `failed to provision mailbox ${request.index} for ${request.domain}`);
    }
    this.created.set(request.idempotencyKey, emailAddress);
    return emailAddress;
  }
}

import { ProviderError, type MailboxProvider, type ProvisionRequest, type ProvisionResult } from "./mailbox-provider";

export type SimulationOptions = {
  failureRate?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Shared fake-network behavior; subclasses only decide what the mailbox address looks like.
export abstract class SimulatedMailboxProvider implements MailboxProvider {
  abstract readonly name: string;
  protected abstract formatAddress(request: ProvisionRequest): string;

  private readonly failureRate: number;
  private readonly minDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly random: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly provisioned = new Map<string, ProvisionResult>();

  constructor(defaults: Required<Pick<SimulationOptions, "minDelayMs" | "maxDelayMs">>, options: SimulationOptions = {}) {
    this.failureRate = options.failureRate ?? 0.2;
    this.minDelayMs = options.minDelayMs ?? defaults.minDelayMs;
    this.maxDelayMs = options.maxDelayMs ?? defaults.maxDelayMs;
    this.random = options.random ?? Math.random;
    this.sleep = options.sleep ?? defaultSleep;
  }

  get provisionedCount(): number {
    return this.provisioned.size;
  }

  async provision(request: ProvisionRequest): Promise<ProvisionResult> {
    const delay = Math.round(this.minDelayMs + this.random() * (this.maxDelayMs - this.minDelayMs));
    await this.sleep(delay);

    const existing = this.provisioned.get(request.idempotencyKey);
    if (existing) return existing;

    if (this.random() < this.failureRate) {
      throw new ProviderError(this.name, `failed to provision mailbox ${request.index} for ${request.domain}`);
    }
    const result = { emailAddress: this.formatAddress(request) };
    this.provisioned.set(request.idempotencyKey, result);
    return result;
  }
}

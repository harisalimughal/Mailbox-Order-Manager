import type { ProvisionRequest } from "./mailbox-provider";
import { SimulatedMailboxProvider, type SimulationOptions } from "./simulated-provider";

export class GoogleMailboxProvider extends SimulatedMailboxProvider {
  readonly name = "google";

  constructor(options: SimulationOptions = {}) {
    super({ minDelayMs: 1000, maxDelayMs: 2500 }, options);
  }

  protected formatAddress({ domain, index }: ProvisionRequest): string {
    return `user${String(index).padStart(2, "0")}@${domain}`;
  }
}

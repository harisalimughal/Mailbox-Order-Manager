import type { ProvisionRequest } from "./mailbox-provider";
import { SimulatedMailboxProvider, type SimulationOptions } from "./simulated-provider";

export class MicrosoftMailboxProvider extends SimulatedMailboxProvider {
  readonly name = "microsoft";

  constructor(options: SimulationOptions = {}) {
    super({ minDelayMs: 1500, maxDelayMs: 3000 }, options);
  }

  protected formatAddress({ domain, index }: ProvisionRequest): string {
    return `mailbox-${index}@${domain}`;
  }
}

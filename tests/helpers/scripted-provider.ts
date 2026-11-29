import { ProviderError, type MailboxProvider, type ProvisionRequest, type ProvisionResult } from "@/lib/providers/mailbox-provider";
import type { ProviderRegistry } from "@/lib/providers/provider-registry";

type Behavior = {
  failIndexes?: number[];
  maxDelayMs?: number;
  hold?: (request: ProvisionRequest) => Promise<void>;
};

// Deterministic provider for worker tests: fails exactly the mailboxes you name and records every call.
export class ScriptedProvider implements MailboxProvider {
  readonly calls: ProvisionRequest[] = [];

  constructor(
    readonly name: string,
    public behavior: Behavior = {},
  ) {}

  callsFor(idempotencyKey: string): number {
    return this.calls.filter((c) => c.idempotencyKey === idempotencyKey).length;
  }

  async provision(request: ProvisionRequest): Promise<ProvisionResult> {
    this.calls.push(request);
    await this.behavior.hold?.(request);
    if (this.behavior.maxDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, Math.random() * this.behavior.maxDelayMs!));
    }
    if (this.behavior.failIndexes?.includes(request.index)) {
      throw new ProviderError(this.name, `scripted failure for mailbox ${request.index}`);
    }
    return { emailAddress: `box${request.index}-${this.name}@${request.domain}` };
  }
}

export function registryOf(provider: MailboxProvider): ProviderRegistry {
  return { GOOGLE: provider, MICROSOFT: provider };
}

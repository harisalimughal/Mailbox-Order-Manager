import type { MailboxProvider, ProvisionRequest, ProvisionResult } from "./mailbox-provider";
import { FakeProviderApi, type SimulationOptions } from "./fake-provider-api";

export class MicrosoftMailboxProvider implements MailboxProvider {
  readonly name = "microsoft";
  private readonly api: FakeProviderApi;

  constructor(options: SimulationOptions = {}) {
    this.api = new FakeProviderApi(this.name, { minDelayMs: 1500, maxDelayMs: 3000, ...options });
  }

  get provisionedCount(): number {
    return this.api.createdCount;
  }

  async provision(request: ProvisionRequest): Promise<ProvisionResult> {
    const address = `mailbox-${request.index}@${request.domain}`;
    return { emailAddress: await this.api.createMailbox(request, address) };
  }
}

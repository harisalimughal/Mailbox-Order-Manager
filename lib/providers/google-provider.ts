import type { MailboxProvider, ProvisionRequest, ProvisionResult } from "./mailbox-provider";
import { FakeProviderApi, type SimulationOptions } from "./fake-provider-api";

export class GoogleMailboxProvider implements MailboxProvider {
  readonly name = "google";
  private readonly api: FakeProviderApi;

  constructor(options: SimulationOptions = {}) {
    this.api = new FakeProviderApi(this.name, { minDelayMs: 1000, maxDelayMs: 2500, ...options });
  }

  get provisionedCount(): number {
    return this.api.createdCount;
  }

  async provision(request: ProvisionRequest): Promise<ProvisionResult> {
    const address = `user${String(request.index).padStart(2, "0")}@${request.domain}`;
    return { emailAddress: await this.api.createMailbox(request, address) };
  }
}

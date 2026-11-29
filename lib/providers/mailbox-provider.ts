export type ProvisionRequest = {
  // Mailbox id. Real providers dedupe on this so a repeated call can't create a second mailbox.
  idempotencyKey: string;
  domain: string;
  index: number;
};

export type ProvisionResult = { emailAddress: string };

export interface MailboxProvider {
  readonly name: string;
  provision(request: ProvisionRequest): Promise<ProvisionResult>;
}

export class ProviderError extends Error {
  constructor(provider: string, message: string) {
    super(`${provider}: ${message}`);
    this.name = "ProviderError";
  }
}

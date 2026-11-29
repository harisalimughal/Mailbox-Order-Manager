import type { Provider } from "@prisma/client";
import type { MailboxProvider } from "./mailbox-provider";
import type { SimulationOptions } from "./simulated-provider";
import { GoogleMailboxProvider } from "./google-provider";
import { MicrosoftMailboxProvider } from "./microsoft-provider";

export type ProviderRegistry = Record<Provider, MailboxProvider>;

export function createProviderRegistry(options: SimulationOptions = {}): ProviderRegistry {
  return {
    GOOGLE: new GoogleMailboxProvider(options),
    MICROSOFT: new MicrosoftMailboxProvider(options),
  };
}

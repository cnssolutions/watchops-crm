import { ConfigError } from "../errors.js";
import { createMockProvider } from "./mock.js";

// Picks the provider named in config. Only "mock" exists today.
// Real providers (Smartlead, Instantly, SES) are added here once they are chosen and keys are set.
export function getProvider(providerName) {
  switch (providerName) {
    case "mock":
      return createMockProvider();
    default:
      throw new ConfigError(`provider "${providerName}" is not implemented yet`);
  }
}

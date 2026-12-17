import { ConfigError } from "../errors.js";
import { requireSecret } from "../config.js";
import { createMockProvider } from "./mock.js";
import { createSaleshandyProvider, loadSaleshandyTestConfig } from "./saleshandy.js";
import { createSmartleadProvider } from "./smartlead.js";

// Picks the provider named in config. Providers that need credentials read them from env here.
// Real providers are added here once they are chosen and keys are set.
export function getProvider(providerName, env = {}) {
  switch (providerName) {
    case "mock":
      return createMockProvider();
    case "smartlead":
      return createSmartleadProvider({
        apiKey: requireSecret(env, "SMARTLEAD_API_KEY"),
        campaignMap: loadSmartleadCampaignMap(env),
      });
    case "saleshandy":
      return createSaleshandyProvider({
        apiKey: requireSecret(env, "SALESHANDY_API_KEY"),
        mapping: loadSaleshandyTestConfig(env),
      });
    default:
      throw new ConfigError(`provider "${providerName}" is not implemented yet`);
  }
}

// SMARTLEAD_CAMPAIGN_MAP: JSON object mapping CRM campaign ids to Smartlead campaign ids.
export function loadSmartleadCampaignMap(env) {
  const raw = (env.SMARTLEAD_CAMPAIGN_MAP ?? "").trim();
  if (!raw) throw new ConfigError("SMARTLEAD_CAMPAIGN_MAP is not set");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ConfigError("SMARTLEAD_CAMPAIGN_MAP must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new ConfigError("SMARTLEAD_CAMPAIGN_MAP must be a JSON object");
  for (const [k, v] of Object.entries(parsed)) {
    if (k.length > 64 || !/^\d+$/.test(String(v))) throw new ConfigError("SMARTLEAD_CAMPAIGN_MAP values must be numeric Smartlead campaign ids");
  }
  return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
}

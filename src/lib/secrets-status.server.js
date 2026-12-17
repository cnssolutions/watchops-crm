import { secrets } from "base44:runtime";

// Only reports whether each secret is set, never its value.
export const secretStatus = () => ({
  saleshandy_key: !!secrets.get("SALESHANDY_API_KEY"),
  saleshandy_webhook: !!secrets.get("SALESHANDY_WEBHOOK_SECRET"),
  saleshandy_test_ready: secrets.get("SALESHANDY_TEST_ENABLED") === "true" && !!secrets.get("SALESHANDY_TEST_MAP"),
  worker_token: !!secrets.get("WORKER_API_TOKEN"),
  provider_webhook_secret: !!secrets.get("PROVIDER_WEBHOOK_SECRET"),
  seller_events_secret: !!secrets.get("SELLER_EVENTS_SECRET"),
  vault_master_key: !!secrets.get("VAULT_MASTER_KEY"),
});
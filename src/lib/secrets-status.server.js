import { secrets } from "base44:runtime";

// Only reports whether each secret is set, never its value.
export const secretStatus = () => ({
  worker_token: !!secrets.get("WORKER_API_TOKEN"),
  provider_webhook_secret: !!secrets.get("PROVIDER_WEBHOOK_SECRET"),
  seller_events_secret: !!secrets.get("SELLER_EVENTS_SECRET"),
});
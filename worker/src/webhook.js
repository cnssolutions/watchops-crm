import { mapSaleshandyEvent } from "./providers/saleshandy-events.js";
import { loadSaleshandyTestConfig } from "./providers/saleshandy.js";
import { createBase44Client } from "./base44Client.js";
import { loadConfig, requireSecret } from "./config.js";
import { sha256Hex, timingSafeEqual, verifySignature } from "./crypto.js";
import { mapSmartleadEvent } from "./providers/smartlead-events.js";
import { json } from "./json.js";

const MAX_BODY_BYTES = 64 * 1024;
const SUPPORTED_EVENTS = new Set(["sent", "delivered", "bounced", "complained", "opted_out", "replied"]);

// Builds the snake_case event the CRM's events route accepts. Only these fields are forwarded:
// message content, headers, and other provider fields never leave the worker.
// Input is the provider-neutral event a provider adapter produces.
export function normalizeEvent(mapped) {
  if (!mapped || typeof mapped !== "object") return null;
  const { type, eventId, sendId, providerMessageId, positive } = mapped;
  if (!SUPPORTED_EVENTS.has(type)) return null;
  if (typeof eventId !== "string" || eventId.length === 0 || eventId.length > 190) return null;

  const hasSendId = typeof sendId === "string" && sendId.length > 0 && sendId.length <= 64;
  const hasProviderId = typeof providerMessageId === "string" && providerMessageId.length > 0 && providerMessageId.length <= 200;
  // The CRM matches an event by send id or provider message id.
  if (!hasSendId && !hasProviderId) return null;

  const event = { idempotency_key: `provider:${eventId}`, type };
  if (hasSendId) event.send_id = sendId;
  if (hasProviderId) event.provider_message_id = providerMessageId;
  if (type === "replied" && typeof positive === "boolean") event.positive = positive;
  return event;
}

// Only these CRM statuses mean the event itself is unusable. 401/403 (auth) and 429 are not permanent.
const PERMANENT_CRM_STATUSES = new Set([400, 404, 409, 422]);

export function isPermanentCrmRejection(err) {
  return PERMANENT_CRM_STATUSES.has(err?.status);
}

// Verifies the provider's HMAC signature, then forwards the normalized event to the CRM.
export async function handleProviderWebhook(request, env, deps = {}) {
  let secret;
  try {
    secret = requireSecret(env, "PROVIDER_WEBHOOK_SECRET");
  } catch {
    return json({ error: "not_configured" }, 503);
  }

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) {
    return json({ error: "payload_too_large" }, 413);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return json({ error: "payload_too_large" }, 413);
  }

  const valid = await verifySignature(secret, raw, request.headers.get("x-signature"));
  if (!valid) {
    return json({ error: "invalid_signature" }, 401);
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const event = normalizeEvent(payload);
  if (!event) {
    return json({ error: "unsupported_event" }, 422);
  }

  return forwardEvent(event, env, deps);
}

// Sends a normalized event to the CRM. Shared by every provider webhook.
export async function forwardEvent(event, env, deps = {}) {
  const client =
    deps.client ??
    createBase44Client({
      baseUrl: loadConfig(env).baseUrl,
      token: requireSecret(env, "WORKER_API_TOKEN"),
    });

  try {
    await client.postEvent(event);
  } catch (err) {
    // The CRM rejected the event itself (bad data or unknown contact). Retrying won't help, so
    // return 422 and let the provider stop. Everything else (auth problems, rate limits, 5xx,
    // network errors) returns 502 so the provider retries. Retries resume unfinished CRM work.
    if (isPermanentCrmRejection(err)) return json({ error: "rejected_by_crm" }, 422);
    return json({ error: "forward_failed" }, 502);
  }

  return json({ accepted: true }, 202);
}

// Smartlead cannot sign requests, so its webhook URL carries a secret token instead.
// The token is compared in constant time. Events the CRM doesn't use are acknowledged with 202 so they are not retried.
export async function handleSmartleadWebhook(request, env, token, deps = {}) {
  let expected;
  try {
    expected = requireSecret(env, "SMARTLEAD_WEBHOOK_TOKEN");
  } catch {
    return json({ error: "not_configured" }, 503);
  }
  if (!timingSafeEqual(expected, token ?? "")) return json({ error: "not_found" }, 404);

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const mapped = await mapSmartleadEvent(payload, { rawBodyHash: await sha256Hex(raw) });
  if (mapped.ignored) return json({ accepted: true, ignored: mapped.reason }, 202);

  const event = normalizeEvent(mapped);
  if (!event) return json({ accepted: true, ignored: "unusable" }, 202);
  return forwardEvent(event, env, deps);
}


// Saleshandy supports custom webhook HTTP headers. Use an independent secret.
export async function handleSaleshandyWebhook(request, env, deps = {}) {
  let secret, mapping;
  try {
    secret = requireSecret(env, "SALESHANDY_WEBHOOK_SECRET");
    mapping = loadSaleshandyTestConfig(env);
    if (secret.length < 32) throw new Error("short secret");
  } catch { return json({ error: "not_configured" }, 503); }
  if (!timingSafeEqual(secret, request.headers.get("x-watchops-webhook-token"))) {
    return json({ error: "unauthorized" }, 401);
  }
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) {
    return json({ error: "payload_too_large" }, 413);
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
  let payload;
  try { payload = JSON.parse(raw); }
  catch { return json({ error: "invalid_json" }, 400); }
  const mapped = await mapSaleshandyEvent(payload, mapping, await sha256Hex(raw));
  const event = normalizeEvent(mapped);
  if (!event) return json({ accepted: true, ignored: true }, 202);
  // A webhook may race the enrollment report. Unknown references are retryable here.
  try {
    const client = deps.client ?? createBase44Client({
      baseUrl: loadConfig(env).baseUrl, token: requireSecret(env, "WORKER_API_TOKEN"),
    });
    await client.postEvent(event);
  } catch { return json({ error: "forward_failed" }, 502); }
  return json({ accepted: true }, 202);
}

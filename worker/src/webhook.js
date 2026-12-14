import { createBase44Client } from "./base44Client.js";
import { loadConfig, requireSecret } from "./config.js";
import { verifySignature } from "./crypto.js";
import { json } from "./json.js";

const MAX_BODY_BYTES = 64 * 1024;
const SUPPORTED_EVENTS = new Set(["delivered", "bounced", "complained", "opted_out", "replied"]);

// Turns a provider payload into the minimal event Base44 needs. Raw payloads are never forwarded,
// so message bodies and other provider fields stay out of the CRM.
export function normalizeEvent(payload) {
  if (!payload || typeof payload !== "object") return null;
  const { type, eventId, sendId, email, occurredAt } = payload;
  if (!SUPPORTED_EVENTS.has(type)) return null;
  if (typeof eventId !== "string" || eventId.length === 0 || eventId.length > 200) return null;
  return {
    type,
    idempotencyKey: `provider:${eventId}`,
    sendId: typeof sendId === "string" ? sendId.slice(0, 200) : null,
    email: typeof email === "string" ? email.slice(0, 254) : null,
    occurredAt: typeof occurredAt === "string" ? occurredAt : new Date().toISOString(),
  };
}

// Verifies the provider's HMAC signature, then forwards the normalized event to Base44.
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

  const client =
    deps.client ??
    createBase44Client({
      baseUrl: loadConfig(env).baseUrl,
      token: requireSecret(env, "WORKER_API_TOKEN"),
    });

  try {
    await client.postEvent(event);
  } catch {
    // Ask the provider to retry. The idempotency key prevents a double count on the next attempt.
    return json({ error: "forward_failed" }, 502);
  }

  return json({ accepted: true }, 202);
}

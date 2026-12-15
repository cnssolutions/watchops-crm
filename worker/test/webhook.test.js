import { test } from "node:test";
import assert from "node:assert/strict";
import { hmacSha256Hex } from "../src/crypto.js";
import { handleProviderWebhook, normalizeEvent } from "../src/webhook.js";

const SECRET = "provider-secret-value";
const ENV = {
  PROVIDER_WEBHOOK_SECRET: SECRET,
  WORKER_API_TOKEN: "worker-token-value",
  BASE44_API_URL: "https://app.example.test",
};

function fakeClient() {
  const posted = [];
  return {
    posted,
    async postEvent(event) {
      posted.push(event);
      return { ok: true };
    },
  };
}

async function signedRequest(body, signature) {
  const sig = signature ?? (await hmacSha256Hex(SECRET, body));
  return new Request("https://worker.example.test/webhooks/provider", {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": sig },
    body,
  });
}

test("a valid signed reply event is accepted and forwarded in snake_case", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ type: "replied", eventId: "evt_1", sendId: "send_9", positive: true, email: "a@example.com" });
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client });
  assert.equal(response.status, 202);
  assert.equal(client.posted.length, 1);
  assert.deepEqual(client.posted[0], {
    idempotency_key: "provider:evt_1",
    type: "replied",
    send_id: "send_9",
    positive: true,
  });
});

test("an event with a bad signature is rejected and never forwarded", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ type: "bounced", eventId: "evt_2", sendId: "send_1" });
  const response = await handleProviderWebhook(await signedRequest(body, "deadbeef"), ENV, { client });
  assert.equal(response.status, 401);
  assert.equal(client.posted.length, 0);
});

test("the webhook returns 503 when its secret is not configured", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ type: "replied", eventId: "evt_3", sendId: "send_1" });
  const response = await handleProviderWebhook(await signedRequest(body), { ...ENV, PROVIDER_WEBHOOK_SECRET: "" }, { client });
  assert.equal(response.status, 503);
  assert.equal(client.posted.length, 0);
});

test("malformed JSON with a valid signature returns 400", async () => {
  const client = fakeClient();
  const body = "{not json";
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client });
  assert.equal(response.status, 400);
});

test("an oversized body is rejected before parsing", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ type: "replied", eventId: "x".repeat(70 * 1024), sendId: "send_1" });
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client });
  assert.equal(response.status, 413);
});

test("a forwarding failure returns 502 so the provider retries", async () => {
  const client = {
    async postEvent() {
      throw new Error("network down");
    },
  };
  const body = JSON.stringify({ type: "delivered", eventId: "evt_4", sendId: "send_1" });
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client });
  assert.equal(response.status, 502);
});

test("normalizeEvent drops unsupported types, missing event ids, and events with no send or provider id", () => {
  assert.equal(normalizeEvent({ type: "unsubscribed_all", eventId: "e1", sendId: "s1" }), null);
  assert.equal(normalizeEvent({ type: "delivered", sendId: "s1" }), null);
  assert.equal(normalizeEvent({ type: "delivered", eventId: "e1" }), null);
  assert.equal(normalizeEvent(null), null);
});

test("normalizeEvent forwards only the fields the CRM accepts", () => {
  const event = normalizeEvent({
    type: "opted_out",
    eventId: "evt_5",
    sendId: "send_1",
    providerMessageId: "prov_1",
    body: "message content that must not be forwarded",
    headers: { authorization: "should never appear" },
    email: "b@example.com",
  });
  assert.deepEqual(Object.keys(event).sort(), ["idempotency_key", "provider_message_id", "send_id", "type"]);
});

test("normalizeEvent sends positive only for replies", () => {
  const delivered = normalizeEvent({ type: "delivered", eventId: "e2", sendId: "s1", positive: true });
  const replied = normalizeEvent({ type: "replied", eventId: "e3", sendId: "s1", positive: true });
  assert.equal("positive" in delivered, false);
  assert.equal(replied.positive, true);
});

test("normalizeEvent enforces the CRM's length limits", () => {
  assert.equal(normalizeEvent({ type: "delivered", eventId: "e", sendId: "s".repeat(65) }), null);
  assert.equal(normalizeEvent({ type: "delivered", eventId: "e", providerMessageId: "p".repeat(201) }), null);
});

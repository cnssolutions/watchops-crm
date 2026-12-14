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

test("a valid signed reply event is accepted and forwarded once", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ type: "replied", eventId: "evt_1", sendId: "send_9", email: "a@example.com" });
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client });
  assert.equal(response.status, 202);
  assert.equal(client.posted.length, 1);
  assert.equal(client.posted[0].type, "replied");
  assert.equal(client.posted[0].idempotencyKey, "provider:evt_1");
});

test("an event with a bad signature is rejected and never forwarded", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ type: "bounced", eventId: "evt_2" });
  const response = await handleProviderWebhook(await signedRequest(body, "deadbeef"), ENV, { client });
  assert.equal(response.status, 401);
  assert.equal(client.posted.length, 0);
});

test("the webhook returns 503 when its secret is not configured", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ type: "replied", eventId: "evt_3" });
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
  const body = JSON.stringify({ type: "replied", eventId: "x".repeat(70 * 1024) });
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client });
  assert.equal(response.status, 413);
});

test("a forwarding failure returns 502 so the provider retries", async () => {
  const client = {
    async postEvent() {
      throw new Error("network down");
    },
  };
  const body = JSON.stringify({ type: "delivered", eventId: "evt_4" });
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client });
  assert.equal(response.status, 502);
});

test("normalizeEvent drops unsupported types and missing event ids", () => {
  assert.equal(normalizeEvent({ type: "unsubscribed_all", eventId: "e1" }), null);
  assert.equal(normalizeEvent({ type: "delivered" }), null);
  assert.equal(normalizeEvent(null), null);
});

test("normalizeEvent keeps only the fields Base44 needs", () => {
  const event = normalizeEvent({
    type: "opted_out",
    eventId: "evt_5",
    sendId: "send_1",
    email: "b@example.com",
    body: "message content that must not be forwarded",
    headers: { authorization: "should never appear" },
  });
  assert.deepEqual(Object.keys(event).sort(), ["email", "idempotencyKey", "occurredAt", "sendId", "type"]);
});

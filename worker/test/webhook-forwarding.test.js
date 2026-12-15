import { test } from "node:test";
import assert from "node:assert/strict";
import { hmacSha256Hex } from "../src/crypto.js";
import { Base44Error } from "../src/errors.js";
import { handleProviderWebhook, isPermanentCrmRejection } from "../src/webhook.js";

const SECRET = "provider-secret-value";
const ENV = {
  PROVIDER_WEBHOOK_SECRET: SECRET,
  WORKER_API_TOKEN: "worker-token-value",
  BASE44_API_URL: "https://app.example.test",
};

async function signedRequest(body) {
  return new Request("https://worker.example.test/webhooks/provider", {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": await hmacSha256Hex(SECRET, body) },
    body,
  });
}

function clientFailingWith(status) {
  return {
    async postEvent() {
      throw new Base44Error(status, "/api/public-routes/worker/events");
    },
  };
}

const body = JSON.stringify({ type: "bounced", eventId: "evt_retry_1", sendId: "send_1" });

test("a CRM 422 means the event is unusable, so the provider is told not to retry", async () => {
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client: clientFailingWith(422) });
  assert.equal(response.status, 422);
});

test("a CRM 500 (partial failure) returns 502 so the provider retries and the CRM resumes", async () => {
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client: clientFailingWith(500) });
  assert.equal(response.status, 502);
});

test("a CRM 401 (wrong worker token) returns 502, so a fixed token can still deliver the event", async () => {
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client: clientFailingWith(401) });
  assert.equal(response.status, 502);
});

test("a CRM 429 returns 502 so the provider retries later", async () => {
  const response = await handleProviderWebhook(await signedRequest(body), ENV, { client: clientFailingWith(429) });
  assert.equal(response.status, 502);
});

test("isPermanentCrmRejection classifies CRM statuses correctly", () => {
  assert.equal(isPermanentCrmRejection(new Base44Error(404, "/x")), true);
  assert.equal(isPermanentCrmRejection(new Base44Error(409, "/x")), true);
  assert.equal(isPermanentCrmRejection(new Base44Error(503, "/x")), false);
  assert.equal(isPermanentCrmRejection(new Error("network")), false);
});

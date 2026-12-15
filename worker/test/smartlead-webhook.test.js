import { test } from "node:test";
import assert from "node:assert/strict";
import { handleSmartleadWebhook } from "../src/webhook.js";
import { smartleadRef } from "../src/providers/smartlead.js";

const TOKEN = "wh-token-0123456789abcdef";
const ENV = { SMARTLEAD_WEBHOOK_TOKEN: TOKEN, WORKER_API_TOKEN: "worker-token", BASE44_API_URL: "https://crm.example.com" };
const lead = "lead@example.com";

function req(body) {
  return new Request("https://worker.example.com/webhooks/smartlead/x", { method: "POST", body, headers: { "content-type": "application/json" } });
}
function fakeClient() {
  const events = [];
  return { events, postEvent: async (e) => { events.push(e); } };
}

test("a wrong token is refused and nothing is forwarded", async () => {
  const client = fakeClient();
  const res = await handleSmartleadWebhook(req("{}"), ENV, "wrong-token-value-xxxxxxxxxxxxxx", { client });
  assert.equal(res.status, 404);
  assert.equal(client.events.length, 0);
});

test("a missing token config refuses every call", async () => {
  const res = await handleSmartleadWebhook(req("{}"), { ...ENV, SMARTLEAD_WEBHOOK_TOKEN: "" }, TOKEN, { client: fakeClient() });
  assert.equal(res.status, 503);
});

test("a reply is forwarded to the CRM as a replied event keyed by provider reference", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ event_type: "EMAIL_REPLY", campaign_id: 900001, from_email: lead, reply_body: "hi" });
  const res = await handleSmartleadWebhook(req(body), ENV, TOKEN, { client });
  assert.equal(res.status, 202);
  assert.equal(client.events.length, 1);
  assert.equal(client.events[0].type, "replied");
  assert.equal(client.events[0].provider_message_id, await smartleadRef(900001, lead));
});

test("an ignored event is acknowledged with 202 and not forwarded", async () => {
  const client = fakeClient();
  const res = await handleSmartleadWebhook(req(JSON.stringify({ event_type: "EMAIL_OPEN", campaign_id: 1, to_email: lead })), ENV, TOKEN, { client });
  assert.equal(res.status, 202);
  assert.equal(client.events.length, 0);
});

test("invalid JSON is rejected", async () => {
  const res = await handleSmartleadWebhook(req("{not json"), ENV, TOKEN, { client: fakeClient() });
  assert.equal(res.status, 400);
});

test("a replayed identical body produces the same event id, so the CRM can dedupe it", async () => {
  const client = fakeClient();
  const body = JSON.stringify({ event_type: "LEAD_UNSUBSCRIBED", campaign_id: 900001, lead_email: lead });
  await handleSmartleadWebhook(req(body), ENV, TOKEN, { client });
  await handleSmartleadWebhook(req(body), ENV, TOKEN, { client });
  assert.equal(client.events[0].idempotency_key, client.events[1].idempotency_key);
  assert.equal(client.events[0].type, "opted_out");
});

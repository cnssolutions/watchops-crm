import { test } from "node:test";
import assert from "node:assert/strict";
import { createSmartleadProvider, smartleadRef } from "../src/providers/smartlead.js";
import { PermanentSendError, TransientSendError } from "../src/errors.js";

const KEY = "sl-test-key-123";
const MAP = { "crm-campaign-1": "900001" };
const MSG = { sendId: "send-1", idempotencyKey: "send:send-1", campaignId: "crm-campaign-1", to: "Test.Inbox@Example.com", subject: "Hello", body: "Body text" };

function fakeFetch(status, body, { throws } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (throws) throw throws;
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

const provider = (fetchImpl, map = MAP) => createSmartleadProvider({ apiKey: KEY, campaignMap: map, fetchImpl });

test("enrolls the lead with approved copy as custom fields and returns a stable reference", async () => {
  const f = fakeFetch(200, { success: true, added_count: 1, skipped_count: 0, skipped_leads: [] });
  const result = await provider(f).send(MSG);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].init.method, "POST");
  assert.match(f.calls[0].url, /^https:\/\/server\.smartlead\.ai\/api\/v1\/campaigns\/900001\/leads\?api_key=/);
  const sent = JSON.parse(f.calls[0].init.body);
  assert.equal(sent.lead_list[0].email, "Test.Inbox@Example.com");
  assert.equal(sent.lead_list[0].custom_fields.wo_subject, "Hello");
  assert.equal(sent.lead_list[0].custom_fields.wo_body, "Body text");
  assert.equal(sent.lead_list[0].custom_fields.wo_send_id, "send-1");
  assert.equal(result.providerMessageId, await smartleadRef("900001", "test.inbox@example.com"));
});

test("the reference is case-insensitive and hides the address", async () => {
  const a = await smartleadRef("900001", "Person@Example.com");
  const b = await smartleadRef("900001", "person@example.com");
  assert.equal(a, b);
  assert.ok(!a.includes("person"));
  assert.ok(a.length <= 200);
});

test("429 and 5xx are transient so the send stays queued", async () => {
  await assert.rejects(provider(fakeFetch(429, {})).send(MSG), TransientSendError);
  await assert.rejects(provider(fakeFetch(503, {})).send(MSG), TransientSendError);
});

test("422 is permanent", async () => {
  await assert.rejects(provider(fakeFetch(422, { message: "invalid email" })).send(MSG), PermanentSendError);
});

test("network failure is transient and the error never contains the API key", async () => {
  const f = fakeFetch(0, {}, { throws: new Error(`connect failed for https://x?api_key=${KEY}`) });
  await assert.rejects(provider(f).send(MSG), (err) => {
    assert.ok(err instanceof TransientSendError);
    assert.ok(!String(err.message).includes(KEY));
    return true;
  });
});

test("401 and 404 are not permanent, so they do not mark sends failed", async () => {
  for (const status of [401, 404]) {
    await assert.rejects(provider(fakeFetch(status, {})).send(MSG), (err) => {
      assert.ok(!(err instanceof PermanentSendError));
      assert.ok(!String(err.message).includes(KEY));
      return true;
    });
  }
});

test("a lead already in the campaign counts as sent, so a retry after a lost response is safe", async () => {
  const f = fakeFetch(200, { added_count: 0, skipped_count: 1, skipped_leads: [{ email: "test.inbox@example.com", reason: "Duplicate lead in campaign" }] });
  const result = await provider(f).send(MSG);
  assert.equal(result.providerMessageId, await smartleadRef("900001", "test.inbox@example.com"));
});

test("a skipped lead for another reason is permanent", async () => {
  const f = fakeFetch(200, { added_count: 0, skipped_count: 1, skipped_leads: [{ email: "x@y.com", reason: "Blocked by global block list" }] });
  await assert.rejects(provider(f).send(MSG), PermanentSendError);
});

test("an unmapped CRM campaign is permanent and calls nothing", async () => {
  const f = fakeFetch(200, {});
  await assert.rejects(provider(f, {}).send(MSG), PermanentSendError);
  assert.equal(f.calls.length, 0);
});

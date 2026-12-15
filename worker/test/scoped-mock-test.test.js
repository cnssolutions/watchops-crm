import { test } from "node:test";
import assert from "node:assert/strict";
import { runSendCycle } from "../src/sendCycle.js";
import { createMockProvider } from "../src/providers/mock.js";
import { applyProviderEvent } from "../../src/lib/worker-events.js";

// Scoped mock test, run before live sending is turned on. It uses one dedicated fake contact and
// one test send, and the worker is limited to that exact send id with ALLOWED_SEND_IDS. Other
// queued sends in the same queue are present and must stay untouched.
//
// This runs the current CRM logic (src/lib/worker-events.js) against an in-memory store and a fake
// queue. It does not reach the live Base44 app.

const TEST_SEND_ID = "fake-send-0001";
const FAKE_CONTACT = { id: "fake-contact-0001", name: "Fake Test Contact", email: "fake.contact@example.test" };
const SENDERS = { "watch-offer": "The Watch Offer <offers@example.test>" };
const BASE_ENV = {
  BASE44_API_URL: "https://crm.example.test",
  WORKER_API_TOKEN: "worker-token-value",
  MAX_PER_RUN: "10",
};

function pendingItem(id, email) {
  return {
    id,
    campaign_id: "fake-campaign",
    brand: "watch-offer",
    sequence_step: 0,
    contact: { id: `contact-of-${id}`, name: "Other", email },
    message: { subject: "Test subject", body: "Test body", cta_url: null },
  };
}

// The queue holds the test send plus two real-looking queued sends that must not be touched.
function queueWithTestSend() {
  return [
    pendingItem("real-send-A", "real.a@example.test"),
    pendingItem(TEST_SEND_ID, FAKE_CONTACT.email),
    pendingItem("real-send-B", "real.b@example.test"),
  ];
}

function fakeClient(queue) {
  const reports = [];
  let fetches = 0;
  return {
    reports,
    get fetches() {
      return fetches;
    },
    async fetchPendingPage() {
      fetches += 1;
      return { data: queue, next_cursor: null, has_more: false };
    },
    async reportSendResult(id, result) {
      reports.push({ id, ...result });
      return { ok: true };
    },
  };
}

test("sending is off by default: nothing is fetched and nothing is sent", async () => {
  const client = fakeClient(queueWithTestSend());
  const provider = createMockProvider();
  const summary = await runSendCycle(BASE_ENV, { client, provider, senders: SENDERS });
  assert.equal(summary.disabled, true);
  assert.equal(client.fetches, 0);
  assert.equal(provider.sent.length, 0);
  assert.equal(client.reports.length, 0);
});

test("with sending enabled and the allowlist set, only the exact test send id is sent and reported", async () => {
  const client = fakeClient(queueWithTestSend());
  const provider = createMockProvider();
  const env = { ...BASE_ENV, SENDING_ENABLED: "true", ALLOWED_SEND_IDS: TEST_SEND_ID };
  const summary = await runSendCycle(env, { client, provider, senders: SENDERS });

  assert.equal(summary.sent, 1);
  assert.equal(provider.sent.length, 1);
  assert.equal(provider.sent[0].to, FAKE_CONTACT.email);
  assert.equal(provider.sent[0].from, SENDERS["watch-offer"]);
  assert.deepEqual(client.reports.map((r) => r.id), [TEST_SEND_ID]);
  assert.equal(client.reports[0].status, "sent");
  assert.equal(client.reports[0].provider_message_id, "mock_1");
});

test("the other queued sends stay untouched: no send, no result, no report", async () => {
  const client = fakeClient(queueWithTestSend());
  const provider = createMockProvider();
  const env = { ...BASE_ENV, SENDING_ENABLED: "true", ALLOWED_SEND_IDS: TEST_SEND_ID };
  const summary = await runSendCycle(env, { client, provider, senders: SENDERS });

  assert.ok(!provider.sent.some((m) => m.to === "real.a@example.test" || m.to === "real.b@example.test"));
  assert.ok(!client.reports.some((r) => r.id === "real-send-A" || r.id === "real-send-B"));
  assert.equal(summary.skipped, 2);
});

test("the allowlist must name a real id: an unknown id sends nothing", async () => {
  const client = fakeClient(queueWithTestSend());
  const provider = createMockProvider();
  const env = { ...BASE_ENV, SENDING_ENABLED: "true", ALLOWED_SEND_IDS: "no-such-send" };
  const summary = await runSendCycle(env, { client, provider, senders: SENDERS });
  assert.equal(summary.sent, 0);
  assert.equal(provider.sent.length, 0);
  assert.equal(client.reports.length, 0);
});

test("the test send's delivered event changes only that send and the fake contact, using the current CRM logic", async () => {
  // In-memory store with the same shape the CRM store uses (see src/lib/worker-event-store.server.js).
  const db = {
    CrmEvent: [],
    Send: [
      { id: TEST_SEND_ID, contact_id: FAKE_CONTACT.id, brand_id: "brand-watch", status: "sent", provider_message_id: "mock_1" },
      { id: "real-send-A", contact_id: "real-contact-A", brand_id: "brand-watch", status: "queued" },
      { id: "real-send-B", contact_id: "real-contact-B", brand_id: "brand-watch", status: "queued" },
    ],
    Contact: [FAKE_CONTACT, { id: "real-contact-A", name: "A", email: "real.a@example.test" }, { id: "real-contact-B", name: "B", email: "real.b@example.test" }],
    AgentTask: [],
  };
  let seq = 0;
  const store = {
    findEvent: async (key) => db.CrmEvent.find((e) => e.idempotency_key === key) ?? null,
    createEvent: async (data) => {
      const rec = { id: `evt-${++seq}`, ...data };
      db.CrmEvent.push(rec);
      return rec;
    },
    updateEvent: async (id, patch) => Object.assign(db.CrmEvent.find((e) => e.id === id), patch),
    getSend: async (id) => db.Send.find((s) => s.id === id) ?? null,
    findSendByProviderId: async (id) => db.Send.find((s) => s.provider_message_id === id) ?? null,
    updateSend: async (id, patch) => Object.assign(db.Send.find((s) => s.id === id), patch),
    getContact: async (id) => db.Contact.find((c) => c.id === id) ?? null,
    updateContact: async (id, patch) => Object.assign(db.Contact.find((c) => c.id === id), patch),
    suppressContact: async (id, reason) => Object.assign(db.Contact.find((c) => c.id === id), { suppression_reason: reason }),
    stopQueuedSends: async (contactId) => {
      for (const s of db.Send) if (s.contact_id === contactId && s.status === "queued") s.status = "stopped";
    },
    findAgentTask: async () => null,
    createAgentTask: async (data) => db.AgentTask.push(data),
  };

  const event = { idempotency_key: "provider:fake-delivered-0001", type: "delivered", send_id: TEST_SEND_ID };
  const result = await applyProviderEvent(event, store);
  assert.equal(result.duplicate, false);

  assert.equal(db.Send.find((s) => s.id === TEST_SEND_ID).status, "delivered");
  assert.equal(db.Send.find((s) => s.id === "real-send-A").status, "queued");
  assert.equal(db.Send.find((s) => s.id === "real-send-B").status, "queued");
  assert.equal(db.Contact.find((c) => c.id === "real-contact-A").suppression_reason, undefined);
  assert.equal(db.CrmEvent.length, 1);
  assert.equal(db.CrmEvent[0].contact_id, FAKE_CONTACT.id);
});

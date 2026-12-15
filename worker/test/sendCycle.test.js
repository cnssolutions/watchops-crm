import { test } from "node:test";
import assert from "node:assert/strict";
import { runSendCycle, toOutboundMessage } from "../src/sendCycle.js";
import { createMockProvider } from "../src/providers/mock.js";
import { PermanentSendError } from "../src/errors.js";
import { loadSenders } from "../src/config.js";

const SENDERS = { "watch-offer": "The Watch Offer <offers@example.test>" };
const ENV = {
  BASE44_API_URL: "https://app.example.test",
  WORKER_API_TOKEN: "worker-token-value",
  SENDING_ENABLED: "true",
  MAX_PER_RUN: "50",
  MAX_CONSECUTIVE_FAILURES: "3",
};

// Pending item in the shape the CRM's pending route returns.
function item(id, overrides = {}) {
  return {
    id,
    campaign_id: "camp_1",
    brand: "watch-offer",
    sequence_step: 0,
    contact: { id: `contact_${id}`, name: "Test Jeweler", email: `${id}@example.com` },
    message: { subject: "Hello", body: "Body text", cta_url: null },
    ...overrides,
  };
}

// Fake client that serves pages of items and records results. Pages are sliced from `items` by cursor.
function fakeClient(items, { pageSize = 200 } = {}) {
  const reports = [];
  const pageRequests = [];
  return {
    reports,
    pageRequests,
    async fetchPendingPage({ limit, cursor }) {
      pageRequests.push({ limit, cursor });
      const start = cursor ? Number(cursor) : 0;
      const take = Math.min(limit, pageSize);
      const data = items.slice(start, start + take);
      const next = start + take < items.length ? String(start + take) : null;
      return { data, next_cursor: next, has_more: next !== null };
    },
    async reportSendResult(id, result) {
      reports.push({ id, ...result });
      return { ok: true };
    },
  };
}

test("approved sends are delivered and reported as sent with provider_message_id", async () => {
  const client = fakeClient([item("s1"), item("s2")]);
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(summary.sent, 2);
  assert.equal(provider.sent.length, 2);
  assert.deepEqual(client.reports.map((r) => r.status), ["sent", "sent"]);
  assert.equal(client.reports[0].provider_message_id, "mock_1");
  assert.equal(client.reports[0].provider, "mock");
  assert.ok(client.reports[0].sent_at);
});

test("the sender comes from the brand slug, not from the CRM item", async () => {
  const client = fakeClient([item("s1")]);
  const provider = createMockProvider();
  await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(provider.sent[0].from, "The Watch Offer <offers@example.test>");
});

test("a send for a brand without a configured sender is reported as failed and not sent", async () => {
  const client = fakeClient([item("s1", { brand: "corsa-collection" })]);
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(provider.sent.length, 0);
  assert.equal(summary.failed, 1);
  assert.equal(client.reports[0].status, "failed");
});

test("pagination follows next_cursor and never requests more than 200 per page", async () => {
  const items = Array.from({ length: 5 }, (_, i) => item(`p${i}`));
  const client = fakeClient(items, { pageSize: 2 });
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(summary.sent, 5);
  assert.equal(summary.pages, 3);
  assert.ok(client.pageRequests.every((r) => r.limit >= 1 && r.limit <= 200));
  assert.equal(client.pageRequests[1].cursor, "2");
});

test("the per-run cap stops the cycle even when more pages are waiting", async () => {
  const items = Array.from({ length: 10 }, (_, i) => item(`c${i}`));
  const client = fakeClient(items);
  const provider = createMockProvider();
  const summary = await runSendCycle({ ...ENV, MAX_PER_RUN: "4" }, { client, provider, senders: SENDERS });
  assert.equal(provider.sent.length, 4);
  assert.equal(summary.sent, 4);
  assert.equal(client.pageRequests.at(-1).limit, 4);
});

test("suppressed or unsendable contacts are reported failed and never reach the provider", async () => {
  const client = fakeClient([item("s1", { contact: { id: "c", name: "x", email: "not-an-email" } })]);
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(provider.sent.length, 0);
  assert.equal(summary.failed, 1);
  assert.equal(client.reports[0].status, "failed");
});

test("duplicate send ids within one run are sent only once", async () => {
  const client = fakeClient([item("s1"), item("s1")]);
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(provider.sent.length, 1);
  assert.equal(summary.skipped, 1);
});

test("permanent provider errors are reported as failed and the run continues", async () => {
  const picky = {
    name: "picky",
    async send(message) {
      if (message.to === "bad@example.com") throw new PermanentSendError("rejected");
      return { providerMessageId: "ok" };
    },
  };
  const client = fakeClient([item("bad", { contact: { id: "c1", name: "A", email: "bad@example.com" } }), item("good")]);
  const summary = await runSendCycle(ENV, { client, provider: picky, senders: SENDERS });
  assert.equal(summary.sent, 1);
  assert.equal(summary.failed, 1);
  assert.equal(client.reports.find((r) => r.id === "bad").status, "failed");
});

test("transient failures are not reported, so the send stays queued for the next run", async () => {
  const items = Array.from({ length: 10 }, (_, i) => item(`t${i}`));
  const client = fakeClient(items);
  const provider = createMockProvider({ failWith: "transient" });
  const summary = await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(client.reports.length, 0);
  assert.equal(summary.deferred, 3);
  assert.equal(summary.stoppedEarly, true);
});

test("a failed result report is counted and the cycle keeps going", async () => {
  const client = {
    async fetchPendingPage() {
      return { data: [item("s1"), item("s2")], next_cursor: null, has_more: false };
    },
    async reportSendResult() {
      throw new Error("crm down");
    },
  };
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(summary.reportErrors, 2);
  assert.equal(provider.sent.length, 2);
});

test("toOutboundMessage rejects a subject with line breaks, which could inject headers", () => {
  const result = toOutboundMessage(item("s1", { message: { subject: "Hi\r\nBcc: x@example.com", body: "b" } }), SENDERS);
  assert.equal(result, null);
});

test("loadSenders accepts valid sender headers and rejects invalid ones", () => {
  assert.deepEqual(loadSenders({ SENDERS: JSON.stringify(SENDERS) }), SENDERS);
  assert.deepEqual(loadSenders({ SENDERS: "" }), {});
  assert.throws(() => loadSenders({ SENDERS: '{"watch-offer": "bad\\nBcc: x@example.com"}' }), { name: "ConfigError" });
  assert.throws(() => loadSenders({ SENDERS: "[1,2]" }), { name: "ConfigError" });
});

test("loadConfig refuses a non-https Base44 URL", async () => {
  await assert.rejects(
    () => runSendCycle({ ...ENV, BASE44_API_URL: "http://insecure.example" }, { client: fakeClient([]), provider: createMockProvider(), senders: SENDERS }),
    { name: "ConfigError" },
  );
});

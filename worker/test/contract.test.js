import { test } from "node:test";
import assert from "node:assert/strict";
import { createBase44Client } from "../src/base44Client.js";
import { runSendCycle } from "../src/sendCycle.js";
import { createMockProvider } from "../src/providers/mock.js";
import { hmacSha256Hex } from "../src/crypto.js";
import { handleProviderWebhook } from "../src/webhook.js";

// Contract tests. The fake CRM below follows the CRM routes in
// src/routes/api/public-routes/worker/ (pending, result, events): same paths, same response
// shapes, and the same validation rules as those routes' zod schemas. Each rule carries a
// source note so drift is easy to spot. The live smoke test against a staging CRM runs later.

const TOKEN = "worker-token-value";
const SECRET = "provider-secret-value";
const BASE = "https://crm.example.test";
const SENDERS = { "watch-offer": "The Watch Offer <offers@example.test>" };
const ENV = {
  BASE44_API_URL: BASE,
  WORKER_API_TOKEN: TOKEN,
  PROVIDER_WEBHOOK_SECRET: SECRET,
  SENDING_ENABLED: "true",
  MAX_PER_RUN: "50",
  MAX_CONSECUTIVE_FAILURES: "3",
};

const RESULT_KEYS = new Set(["status", "provider", "provider_message_id", "sent_at"]); // result.js Body
const EVENT_KEYS = new Set(["idempotency_key", "type", "send_id", "provider_message_id", "contact_id", "positive", "payload"]); // events.js Body
const EVENT_TYPES = new Set(["sent", "delivered", "bounced", "complained", "opted_out", "replied"]); // events.js Body.type
const RESULT_STATUSES = new Set(["enrolled", "sent", "failed", "bounced"]); // result.js Body.status

// Synthetic queued send, shaped like the pending route's data item (pending.js).
function syntheticQueuedSend() {
  return {
    id: "synthetic-send-1",
    campaign_id: "synthetic-campaign",
    brand: "watch-offer",
    sequence_step: 0,
    contact: { id: "synthetic-contact", name: "Synthetic Test", email: "synthetic@example.test" },
    message: { subject: "Synthetic subject", body: "Synthetic body", cta_url: null },
  };
}

function createFakeCrm(queued, { pageSize = 200 } = {}) {
  const violations = [];
  const results = [];
  const events = [];
  const authHeaders = [];

  async function fetchImpl(url, init) {
    const u = new URL(url);
    authHeaders.push(init.headers.authorization);
    if (init.headers.authorization !== `Bearer ${TOKEN}`) {
      return Response.json({ error: { code: "unauthorized" } }, { status: 401 });
    }

    if (init.method === "GET" && u.pathname === "/api/public-routes/worker/sends/pending") {
      const limit = Number(u.searchParams.get("limit"));
      // pending.js: limit must be an integer from 1 to 200
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        violations.push(`pending limit out of range: ${limit}`);
        return Response.json({ error: { code: "invalid_limit" } }, { status: 400 });
      }
      const start = Number(u.searchParams.get("cursor") ?? 0);
      const page = queued.slice(start, start + Math.min(limit, pageSize));
      const next = start + page.length < queued.length ? String(start + page.length) : null;
      return Response.json({ data: page, next_cursor: next, has_more: next !== null });
    }

    const resultMatch = u.pathname.match(/^\/api\/public-routes\/worker\/sends\/([^/]+)\/result$/);
    if (init.method === "POST" && resultMatch) {
      const body = JSON.parse(init.body);
      for (const key of Object.keys(body)) {
        if (!RESULT_KEYS.has(key)) violations.push(`result has unknown key: ${key}`);
      }
      // result.js: status is enrolled | sent | failed | bounced; provider <= 60; provider_message_id <= 200; sent_at <= 40
      if (!RESULT_STATUSES.has(body.status)) violations.push(`result status invalid: ${body.status}`);
      if (body.provider !== undefined && body.provider.length > 60) violations.push("provider too long");
      if (body.provider_message_id !== undefined && body.provider_message_id.length > 200) violations.push("provider_message_id too long");
      if (body.sent_at !== undefined && body.sent_at.length > 40) violations.push("sent_at too long");
      results.push({ id: resultMatch[1], ...body });
      return Response.json({ ok: true, duplicate: false, id: resultMatch[1], status: body.status });
    }

    if (init.method === "POST" && u.pathname === "/api/public-routes/worker/events") {
      const body = JSON.parse(init.body);
      for (const key of Object.keys(body)) {
        if (!EVENT_KEYS.has(key)) violations.push(`event has unknown key: ${key}`);
      }
      // events.js: idempotency_key 8 to 200 chars; type from the enum; send_id <= 64; provider_message_id <= 200
      if (typeof body.idempotency_key !== "string" || body.idempotency_key.length < 8 || body.idempotency_key.length > 200) {
        violations.push("idempotency_key length out of range");
      }
      if (!EVENT_TYPES.has(body.type)) violations.push(`event type invalid: ${body.type}`);
      if (body.send_id !== undefined && body.send_id.length > 64) violations.push("send_id too long");
      if (body.provider_message_id !== undefined && body.provider_message_id.length > 200) violations.push("provider_message_id too long");
      if (body.positive !== undefined && typeof body.positive !== "boolean") violations.push("positive must be boolean");
      events.push(body);
      return Response.json({ ok: true, duplicate: false });
    }

    return Response.json({ error: { code: "not_found" } }, { status: 404 });
  }

  return { fetchImpl, violations, results, events, authHeaders };
}

test("contract: one synthetic queued send runs through pending, provider, result, and event callback", async () => {
  const crm = createFakeCrm([syntheticQueuedSend()]);
  const client = createBase44Client({ baseUrl: BASE, token: TOKEN, fetchImpl: crm.fetchImpl });
  const provider = createMockProvider();

  // 1. Pending → send → result
  const summary = await runSendCycle(ENV, { client, provider, senders: SENDERS });
  assert.equal(summary.sent, 1);
  assert.equal(provider.sent.length, 1);
  assert.equal(provider.sent[0].to, "synthetic@example.test");
  assert.equal(provider.sent[0].from, SENDERS["watch-offer"]);
  assert.equal(crm.results.length, 1);
  assert.equal(crm.results[0].id, "synthetic-send-1");
  assert.equal(crm.results[0].status, "sent");
  assert.equal(crm.results[0].provider, "mock");
  assert.equal(crm.results[0].provider_message_id, "mock_1");

  // 2. Provider event → signed webhook → events callback
  const body = JSON.stringify({
    type: "replied",
    eventId: "synthetic-event-1",
    sendId: "synthetic-send-1",
    providerMessageId: "mock_1",
    positive: true,
  });
  const signature = await hmacSha256Hex(SECRET, body);
  const request = new Request("https://worker.example.test/webhooks/provider", {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": signature },
    body,
  });
  const response = await handleProviderWebhook(request, ENV, { client });
  assert.equal(response.status, 202);
  assert.equal(crm.events.length, 1);
  assert.deepEqual(crm.events[0], {
    idempotency_key: "provider:synthetic-event-1",
    type: "replied",
    send_id: "synthetic-send-1",
    provider_message_id: "mock_1",
    positive: true,
  });

  // 3. Every contract rule held, and every call carried the worker bearer token.
  assert.deepEqual(crm.violations, []);
  assert.ok(crm.authHeaders.every((h) => h === `Bearer ${TOKEN}`));
});

test("contract: the worker never requests more than 200 items and follows next_cursor across pages", async () => {
  const queued = Array.from({ length: 7 }, (_, i) => ({ ...syntheticQueuedSend(), id: `page-send-${i}` }));
  const crm = createFakeCrm(queued, { pageSize: 3 });
  const client = createBase44Client({ baseUrl: BASE, token: TOKEN, fetchImpl: crm.fetchImpl });
  const summary = await runSendCycle(ENV, { client, provider: createMockProvider(), senders: SENDERS });
  assert.equal(summary.sent, 7);
  assert.equal(summary.pages, 3);
  assert.deepEqual(crm.violations, []);
});

test("contract: a request without the worker token is refused by the CRM", async () => {
  const crm = createFakeCrm([syntheticQueuedSend()]);
  const client = createBase44Client({ baseUrl: BASE, token: "wrong-token", fetchImpl: crm.fetchImpl });
  await assert.rejects(() => client.fetchPendingPage({ limit: 10 }), { name: "Base44Error", status: 401 });
});

test("contract: an event carries no message body, headers, or contact email", async () => {
  const crm = createFakeCrm([]);
  const client = createBase44Client({ baseUrl: BASE, token: TOKEN, fetchImpl: crm.fetchImpl });
  const body = JSON.stringify({
    type: "bounced",
    eventId: "synthetic-event-2",
    sendId: "synthetic-send-2",
    email: "leak@example.test",
    body: "private message text",
  });
  const request = new Request("https://worker.example.test/webhooks/provider", {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": await hmacSha256Hex(SECRET, body) },
    body,
  });
  await handleProviderWebhook(request, ENV, { client });
  assert.deepEqual(crm.violations, []);
  assert.equal(JSON.stringify(crm.events[0]).includes("leak@example.test"), false);
  assert.equal(JSON.stringify(crm.events[0]).includes("private message text"), false);
});

test("contract: a permanent failure is reported as failed, which the CRM accepts", async () => {
  const crm = createFakeCrm([syntheticQueuedSend()]);
  const client = createBase44Client({ baseUrl: BASE, token: TOKEN, fetchImpl: crm.fetchImpl });
  const rejecting = {
    name: "mock",
    async send() {
      const { PermanentSendError } = await import("../src/errors.js");
      throw new PermanentSendError("rejected by provider");
    },
  };
  await runSendCycle(ENV, { client, provider: rejecting, senders: SENDERS });
  assert.equal(crm.results.length, 1);
  assert.equal(crm.results[0].status, "failed");
  assert.deepEqual(crm.violations, []);
});

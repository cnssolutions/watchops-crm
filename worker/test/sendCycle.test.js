import { test } from "node:test";
import assert from "node:assert/strict";
import { isSendableEmail, runSendCycle } from "../src/sendCycle.js";
import { createMockProvider } from "../src/providers/mock.js";
import { TransientSendError, PermanentSendError } from "../src/errors.js";

const ENV = {
  BASE44_API_URL: "https://app.example.test",
  WORKER_API_TOKEN: "worker-token-value",
  MAX_PER_RUN: "50",
  MAX_CONSECUTIVE_FAILURES: "3",
};

function fakeClient(sends) {
  const reports = [];
  return {
    reports,
    async fetchPendingSends() {
      return { sends };
    },
    async reportSendResult(id, result) {
      reports.push({ id, ...result });
      return { ok: true };
    },
  };
}

function send(id, overrides = {}) {
  return {
    id,
    to: `${id}@example.com`,
    from: "sender@example.com",
    subject: "Hello",
    body: "Body text",
    suppressed: false,
    ...overrides,
  };
}

test("approved sends are delivered and reported as sent", async () => {
  const client = fakeClient([send("s1"), send("s2")]);
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider });
  assert.equal(summary.sent, 2);
  assert.equal(provider.sent.length, 2);
  assert.deepEqual(client.reports.map((r) => r.status), ["sent", "sent"]);
});

test("suppressed contacts are never sent to", async () => {
  const client = fakeClient([send("s1", { suppressed: true })]);
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider });
  assert.equal(provider.sent.length, 0);
  assert.equal(client.reports[0].status, "failed");
  assert.equal(client.reports[0].reason, "not_sendable");
  assert.equal(summary.failed, 1);
});

test("invalid addresses are rejected before reaching the provider", async () => {
  const client = fakeClient([send("s1", { to: "not-an-email" })]);
  const provider = createMockProvider();
  await runSendCycle(ENV, { client, provider });
  assert.equal(provider.sent.length, 0);
});

test("duplicate send ids in one batch are sent only once", async () => {
  const client = fakeClient([send("s1"), send("s1")]);
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider });
  assert.equal(provider.sent.length, 1);
  assert.equal(summary.skipped, 1);
});

test("the per-run cap limits how many sends are attempted", async () => {
  const sends = Array.from({ length: 10 }, (_, i) => send(`s${i}`));
  const client = fakeClient(sends);
  const provider = createMockProvider();
  const summary = await runSendCycle({ ...ENV, MAX_PER_RUN: "4" }, { client, provider });
  assert.equal(provider.sent.length, 4);
  assert.equal(summary.sent, 4);
});

test("permanent provider errors are reported as non-retryable and the run continues", async () => {
  const flaky = {
    name: "flaky",
    async send(message) {
      if (message.to === "bad@example.com") throw new PermanentSendError("rejected");
      return { providerMessageId: "ok" };
    },
  };
  const client = fakeClient([send("bad", { to: "bad@example.com" }), send("good")]);
  const summary = await runSendCycle(ENV, { client, provider: flaky });
  assert.equal(summary.sent, 1);
  assert.equal(summary.failed, 1);
  const rejected = client.reports.find((r) => r.id === "bad");
  assert.equal(rejected.retryable, false);
});

test("a run of transient failures stops the cycle early to back off", async () => {
  const sends = Array.from({ length: 10 }, (_, i) => send(`s${i}`));
  const client = fakeClient(sends);
  const provider = createMockProvider({ failWith: "transient" });
  const summary = await runSendCycle(ENV, { client, provider });
  assert.equal(summary.stoppedEarly, true);
  assert.equal(summary.failed, 3);
  assert.equal(client.reports.every((r) => r.retryable === true), true);
});

test("a failed result report is counted and does not crash the cycle", async () => {
  const client = {
    async fetchPendingSends() {
      return { sends: [send("s1"), send("s2")] };
    },
    async reportSendResult() {
      throw new Error("base44 down");
    },
  };
  const provider = createMockProvider();
  const summary = await runSendCycle(ENV, { client, provider });
  assert.equal(summary.reportErrors, 2);
  assert.equal(provider.sent.length, 2);
});

test("the mock provider returns the same result for a repeated idempotency key", async () => {
  const provider = createMockProvider();
  const first = await provider.send({ idempotencyKey: "send:s1", to: "a@example.com" });
  const second = await provider.send({ idempotencyKey: "send:s1", to: "a@example.com" });
  assert.deepEqual(first, second);
  assert.equal(provider.sent.length, 1);
});

test("isSendableEmail accepts normal addresses and rejects malformed ones", () => {
  assert.equal(isSendableEmail("jeweler@shop.example"), true);
  assert.equal(isSendableEmail("no-at-sign.example"), false);
  assert.equal(isSendableEmail("a b@example.com"), false);
  assert.equal(isSendableEmail(`${"a".repeat(260)}@example.com`), false);
});

test("loadConfig refuses a non-https Base44 URL", async () => {
  await assert.rejects(
    () => runSendCycle({ ...ENV, BASE44_API_URL: "http://insecure.example" }, { client: fakeClient([]), provider: createMockProvider() }),
    { name: "ConfigError" },
  );
});

test("TransientSendError and PermanentSendError are distinct classes", () => {
  assert.notEqual(TransientSendError, PermanentSendError);
  assert.ok(new TransientSendError("x") instanceof Error);
});

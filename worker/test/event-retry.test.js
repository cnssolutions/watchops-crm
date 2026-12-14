import { test } from "node:test";
import assert from "node:assert/strict";
import { applyProviderEvent, UnknownContactError } from "../../src/lib/worker-events.js";

// In-memory store that mirrors the CRM helpers. suppressContact stops queued sends after it
// writes, the same as the CRM's suppressContact. failures.<op> = N makes the next N calls to
// that operation throw before they write, to simulate a partial failure.
function createStore(failures = {}) {
  const db = {
    CrmEvent: [],
    Send: [],
    Contact: [],
    AgentTask: [],
    AuditLog: [],
  };
  const writes = [];
  let seq = 0;
  const nextId = (prefix) => `${prefix}_${++seq}`;

  function maybeFail(op) {
    if (failures[op] > 0) {
      failures[op] -= 1;
      throw new Error(`injected failure: ${op}`);
    }
  }
  function audit(action, record_type, record_id) {
    db.AuditLog.push({ action, record_type, record_id });
  }
  function stopSends(contactId) {
    maybeFail("stopQueuedSends");
    for (const send of db.Send) {
      if (send.contact_id === contactId && send.status === "queued") send.status = "stopped";
    }
    writes.push(["stopQueuedSends", contactId]);
  }

  const store = {
    async findEvent(key) {
      return db.CrmEvent.find((e) => e.idempotency_key === key) ?? null;
    },
    async createEvent(data) {
      const record = { id: nextId("evt"), ...data };
      db.CrmEvent.push(record);
      writes.push(["createEvent", record.id]);
      audit("create", "CrmEvent", record.id);
      return record;
    },
    async updateEvent(id, patch) {
      // Progress bookkeeping: not a business write, so it is not counted or audited.
      const record = db.CrmEvent.find((e) => e.id === id);
      Object.assign(record, patch);
      return record;
    },
    async getSend(id) {
      return db.Send.find((s) => s.id === id) ?? null;
    },
    async findSendByProviderId(providerMessageId) {
      return db.Send.find((s) => s.provider_message_id === providerMessageId) ?? null;
    },
    async updateSend(id, patch) {
      maybeFail("updateSend");
      const record = db.Send.find((s) => s.id === id);
      Object.assign(record, patch);
      writes.push(["updateSend", id, patch.status]);
      audit("update", "Send", id);
      return record;
    },
    async getContact(id) {
      return db.Contact.find((c) => c.id === id) ?? null;
    },
    async updateContact(id, patch) {
      maybeFail("updateContact");
      const record = db.Contact.find((c) => c.id === id);
      Object.assign(record, patch);
      writes.push(["updateContact", id]);
      audit("update", "Contact", id);
      return record;
    },
    async suppressContact(id, reason, consent) {
      maybeFail("suppressContact");
      const record = db.Contact.find((c) => c.id === id);
      record.suppression_reason = reason;
      if (consent) record.consent_status = consent;
      writes.push(["suppressContact", id, reason]);
      audit("suppress", "Contact", id);
      stopSends(id);
      return record;
    },
    async stopQueuedSends(contactId) {
      stopSends(contactId);
    },
    async findAgentTask({ kind, linked_record }) {
      return db.AgentTask.find((t) => t.kind === kind && t.linked_record === linked_record) ?? null;
    },
    async createAgentTask(data) {
      maybeFail("createAgentTask");
      const record = { id: nextId("task"), ...data };
      db.AgentTask.push(record);
      writes.push(["createAgentTask", record.id]);
      audit("create", "AgentTask", record.id);
      return record;
    },
  };

  return { store, db, writes };
}

function seed(db, { sendStatus = "queued" } = {}) {
  db.Contact.push({
    id: "contact_1",
    name: "Test Jeweler",
    email: "jeweler@example.test",
    brand_relationships: [{ brand_id: "brand_watch", marketing_enrolled: true }],
    consent_status: "opted_in",
    suppression_reason: null,
    reply_status: null,
  });
  db.Send.push({
    id: "send_1",
    contact_id: "contact_1",
    brand_id: "brand_watch",
    campaign_id: "camp_1",
    status: sendStatus,
    provider_message_id: "mock_1",
  });
}

const optOut = { idempotency_key: "provider:evt-optout-1", type: "opted_out", send_id: "send_1" };

test("opt-out fails once, the provider retries, and the contact ends up suppressed with no duplicate records", async () => {
  const { store, db, writes } = createStore({ suppressContact: 1 });
  seed(db);

  // Attempt 1: the send status is written, then the suppression fails before it writes anything.
  await assert.rejects(() => applyProviderEvent(optOut, store), /injected failure: suppressContact/);
  assert.equal(db.CrmEvent.length, 1);
  assert.equal(db.CrmEvent[0].state, "processing");
  assert.deepEqual(db.CrmEvent[0].completed_steps, ["send_status"]);
  assert.equal(db.Contact[0].suppression_reason, null);

  // Attempt 2: the provider retries. It resumes at the suppression step.
  const retry = await applyProviderEvent(optOut, store);
  assert.equal(retry.duplicate, false);
  assert.equal(db.Contact[0].suppression_reason, "opted_out");
  assert.equal(db.Contact[0].consent_status, "opted_out");
  assert.equal(db.Send[0].status, "opted_out");

  // No duplicates: one event record, one send update, one suppression, one audit entry per change.
  assert.equal(db.CrmEvent.length, 1);
  assert.equal(db.CrmEvent[0].state, "completed");
  assert.deepEqual(db.CrmEvent[0].completed_steps, ["send_status", "suppress"]);
  assert.equal(writes.filter((w) => w[0] === "updateSend").length, 1);
  assert.equal(writes.filter((w) => w[0] === "suppressContact").length, 1);
  assert.equal(db.AuditLog.filter((a) => a.action === "suppress").length, 1);

  // Attempt 3: a later provider retry after completion changes nothing.
  const writesBefore = writes.length;
  const late = await applyProviderEvent(optOut, store);
  assert.equal(late.duplicate, true);
  assert.equal(writes.length, writesBefore);
  assert.equal(db.CrmEvent.length, 1);
});

test("a failure after suppression resumes at the stop step without suppressing twice", async () => {
  const { store, db, writes } = createStore({ stopQueuedSends: 1 });
  seed(db);

  // Suppression writes, then the stop-sends call fails inside it.
  await assert.rejects(() => applyProviderEvent(optOut, store), /injected failure: stopQueuedSends/);
  assert.equal(db.Contact[0].suppression_reason, "opted_out");

  // Retry: the contact is already suppressed, so only the stop runs.
  await applyProviderEvent(optOut, store);
  assert.equal(writes.filter((w) => w[0] === "suppressContact").length, 1);
  assert.equal(db.CrmEvent[0].state, "completed");
});

test("a failure before the first write leaves nothing half-applied, and the retry completes it", async () => {
  const { store, db } = createStore({ updateSend: 1 });
  seed(db);

  await assert.rejects(() => applyProviderEvent(optOut, store), /injected failure: updateSend/);
  assert.deepEqual(db.CrmEvent[0].completed_steps, []);
  assert.equal(db.Send[0].status, "queued");

  await applyProviderEvent(optOut, store);
  assert.equal(db.Send[0].status, "opted_out");
  assert.equal(db.Contact[0].suppression_reason, "opted_out");
  assert.equal(db.CrmEvent.length, 1);
});

test("a positive reply creates exactly one agent task even when the task step is retried", async () => {
  const { store, db } = createStore({ createAgentTask: 1 });
  seed(db);
  const reply = { idempotency_key: "provider:evt-reply-1", type: "replied", send_id: "send_1", positive: true };

  await assert.rejects(() => applyProviderEvent(reply, store), /injected failure: createAgentTask/);
  await applyProviderEvent(reply, store);

  assert.equal(db.AgentTask.length, 1);
  assert.equal(db.AgentTask[0].kind, "positive_reply");
  assert.equal(db.Contact[0].reply_status, "replied");
  assert.equal(db.CrmEvent.length, 1);
});

test("a late delivered event does not overwrite a bounced status", async () => {
  const { store, db } = createStore();
  seed(db, { sendStatus: "bounced" });
  await applyProviderEvent({ idempotency_key: "provider:evt-late-1", type: "delivered", send_id: "send_1" }, store);
  assert.equal(db.Send[0].status, "bounced");
  assert.equal(db.CrmEvent[0].state, "completed");
});

test("an event that matches no send or contact is rejected before any record is written", async () => {
  const { store, db } = createStore();
  seed(db);
  await assert.rejects(
    () => applyProviderEvent({ idempotency_key: "provider:evt-orphan-1", type: "bounced", send_id: "missing" }, store),
    UnknownContactError,
  );
  assert.equal(db.CrmEvent.length, 0);
});

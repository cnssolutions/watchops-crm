import { test } from "node:test";
import assert from "node:assert/strict";
import { runSendCycle } from "../src/sendCycle.js";
import { createSmartleadProvider } from "../src/providers/smartlead.js";
import { mapSmartleadEvent } from "../src/providers/smartlead-events.js";
import { smartleadRef } from "../src/providers/smartlead.js";
import { applyProviderEvent, applySendResult } from "../../src/lib/worker-events.js";

// Proves that Smartlead accepting a lead (enrolled) is not the same as the message being sent.
// The send count only moves when Smartlead's EMAIL_SENT event arrives.
//
// This runs the worker's real send cycle, the Smartlead adapter, the event mapping and the CRM's
// event rules against an in-memory CRM. The result route applies the same rules via applySendResult.

const LEAD = "lead.test@example.test";
const SENDERS = { "watch-offer": "The Watch Offer <offers@example.test>" };
const ENV = { BASE44_API_URL: "https://crm.example.test", WORKER_API_TOKEN: "worker-token-value", SENDING_ENABLED: "true", MAX_PER_RUN: "10" };

function memoryCrm() {
  const sends = new Map();
  const contacts = new Map([["contact-1", { id: "contact-1", email: LEAD, suppression_reason: "", consent_status: "unknown", brand_relationships: [] }]]);
  const events = new Map();
  sends.set("send-1", { id: "send-1", status: "queued", contact_id: "contact-1", brand_id: "brand-1", campaign_id: "crm-campaign-1", provider_message_id: null });
  return {
    sends,
    contacts,
    events,
    sentCount() {
      return [...sends.values()].filter((s) => s.status === "sent").length;
    },
    // Mirrors the pending route: only queued sends are returned.
    pending() {
      return [...sends.values()]
        .filter((s) => s.status === "queued")
        .map((s) => ({ id: s.id, campaign_id: s.campaign_id, brand: "watch-offer", sequence_step: 0, contact: { id: s.contact_id, email: LEAD }, message: { subject: "Hello", body: "Body", cta_url: null } }));
    },
    // Mirrors the result route.
    reportResult(id, result) {
      const send = sends.get(id);
      const next = applySendResult(send.status, result.status);
      if (!next) return;
      send.status = next;
      if (result.provider_message_id) send.provider_message_id = result.provider_message_id;
    },
    // Store used by the event logic.
    eventStore() {
      return {
        findEvent: async (key) => events.get(key) ?? null,
        createEvent: async (data) => {
          const rec = { id: `ev-${events.size + 1}`, ...data };
          events.set(data.idempotency_key, rec);
          return rec;
        },
        updateEvent: async (id, patch) => {
          for (const rec of events.values()) if (rec.id === id) Object.assign(rec, patch);
        },
        getSend: async (id) => sends.get(id) ?? null,
        findSendByProviderId: async (ref) => [...sends.values()].find((s) => s.provider_message_id === ref) ?? null,
        updateSend: async (id, patch) => Object.assign(sends.get(id), patch),
        getContact: async (id) => contacts.get(id) ?? null,
        updateContact: async (id, patch) => Object.assign(contacts.get(id), patch),
        suppressContact: async (id, reason) => Object.assign(contacts.get(id), { suppression_reason: reason }),
        stopQueuedSends: async () => {},
        findAgentTask: async () => null,
        createAgentTask: async () => ({}),
      };
    },
  };
}

function crmClient(crm) {
  return {
    async fetchPendingPage() {
      return { data: crm.pending(), next_cursor: null, has_more: false };
    },
    async reportSendResult(id, result) {
      crm.reportResult(id, result);
      return { ok: true };
    },
  };
}

// Smartlead accepts the lead: added_count 1, which the adapter reports as enrolled.
const acceptingFetch = async () => ({ status: 200, ok: true, json: async () => ({ success: true, added_count: 1, skipped_count: 0, skipped_leads: [] }) });

async function sendEvent(crm, body) {
  const mapped = await mapSmartleadEvent(body, { rawBodyHash: `hash-${Math.random()}` });
  return applyProviderEvent({ idempotency_key: mapped.eventId, type: mapped.type, provider_message_id: mapped.providerMessageId }, crm.eventStore());
}

test("an enrolled contact is not counted as sent until Smartlead's EMAIL_SENT arrives", async () => {
  const crm = memoryCrm();
  const provider = createSmartleadProvider({ apiKey: "k", campaignMap: { "crm-campaign-1": "900001" }, fetchImpl: acceptingFetch });

  const summary = await runSendCycle(ENV, { client: crmClient(crm), provider, senders: SENDERS });
  assert.equal(summary.enrolled, 1);
  assert.equal(summary.sent, 0);
  assert.equal(crm.sends.get("send-1").status, "enrolled");
  assert.equal(crm.sends.get("send-1").provider_message_id.startsWith("sl:900001:"), true);
  assert.equal(crm.sentCount(), 0, "enrolled must not count as sent");
});

test("an enrolled send is not enrolled again on the next cycle", async () => {
  const crm = memoryCrm();
  let calls = 0;
  const provider = createSmartleadProvider({ apiKey: "k", campaignMap: { "crm-campaign-1": "900001" }, fetchImpl: async (...a) => { calls += 1; return acceptingFetch(...a); } });
  await runSendCycle(ENV, { client: crmClient(crm), provider, senders: SENDERS });
  const second = await runSendCycle(ENV, { client: crmClient(crm), provider, senders: SENDERS });
  assert.equal(second.fetched, 0);
  assert.equal(calls, 1);
});

test("EMAIL_SENT moves the enrolled send to sent and only then increases the sent count", async () => {
  const crm = memoryCrm();
  const provider = createSmartleadProvider({ apiKey: "k", campaignMap: { "crm-campaign-1": "900001" }, fetchImpl: acceptingFetch });
  await runSendCycle(ENV, { client: crmClient(crm), provider, senders: SENDERS });
  assert.equal(crm.sentCount(), 0);

  const result = await sendEvent(crm, { event_type: "EMAIL_SENT", campaign_id: 900001, to_email: LEAD });
  assert.equal(result.duplicate, false);
  assert.equal(crm.sends.get("send-1").status, "sent");
  assert.equal(crm.sentCount(), 1);
});

test("a replayed EMAIL_SENT does not count twice", async () => {
  const crm = memoryCrm();
  const provider = createSmartleadProvider({ apiKey: "k", campaignMap: { "crm-campaign-1": "900001" }, fetchImpl: acceptingFetch });
  await runSendCycle(ENV, { client: crmClient(crm), provider, senders: SENDERS });
  const body = { event_type: "EMAIL_SENT", campaign_id: 900001, to_email: LEAD };
  await sendEvent(crm, body);
  // A replay may arrive under a new key. The send can only move to sent once, so the count stays at 1.
  await sendEvent(crm, body);
  assert.equal(crm.sends.get("send-1").status, "sent");
  assert.equal(crm.sentCount(), 1);
});

test("a late enrolled report after EMAIL_SENT does not move the send backwards", async () => {
  const crm = memoryCrm();
  const ref = await smartleadRef(900001, LEAD);
  crm.reportResult("send-1", { status: "enrolled", provider_message_id: ref });
  await sendEvent(crm, { event_type: "EMAIL_SENT", campaign_id: 900001, to_email: LEAD });
  crm.reportResult("send-1", { status: "enrolled", provider_message_id: ref });
  assert.equal(crm.sends.get("send-1").status, "sent");
  assert.equal(crm.sentCount(), 1);
});

test("a reply after enrollment (before EMAIL_SENT arrives) is still recorded", async () => {
  const crm = memoryCrm();
  const provider = createSmartleadProvider({ apiKey: "k", campaignMap: { "crm-campaign-1": "900001" }, fetchImpl: acceptingFetch });
  await runSendCycle(ENV, { client: crmClient(crm), provider, senders: SENDERS });
  await sendEvent(crm, { event_type: "EMAIL_REPLY", campaign_id: 900001, from_email: LEAD });
  assert.equal(crm.sends.get("send-1").status, "replied");
  assert.equal(crm.sentCount(), 0);
});
